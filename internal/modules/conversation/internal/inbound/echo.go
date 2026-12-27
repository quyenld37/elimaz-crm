package inbound

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/deps"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// Echo muộn cho tin nhân viên đã bỏ (Task 157): trạng thái cũ và tên chỉ số (nhãn là khóa kênh).
const (
	statusDiscarded            = "discarded"
	metricLateEchoAfterDiscard = "late_echo_after_discard"
)

// echo ghi tin Page gửi (Meta báo lại). EchoAppID là app của CRM và Metadata là client_ref của tin chưa sent (queued,
// checking, in_doubt; cả failed, expired, discarded: sự thật thắng, Task 157) → đúng tin đó thành sent có mã ngoài,
// không thêm dòng; tin đã bị nhân viên bỏ thì đếm chỉ số late_echo_after_discard. Còn lại: app của CRM → tin
// own_echo_unmatched (Task 156 gộp); app khác hay không có (Business Suite, ứng dụng Meta) → tin page_external (CH14).
// Hai loại chèn cập nhật mốc tin cuối (page_external cả mốc tin nhân viên, bumpOutbound); không tăng chưa đọc. Mã
// ngoài đã có → chỉ chép link của tệp tải thẳng (keepMediaLink).
func (h *handler) echo(ctx context.Context, tx pgx.Tx, e webhooks.Inbound, p channel.MessagePayload) error {
	acc, ok, err := h.account(ctx, tx, e, p.PageID)
	if err != nil || !ok {
		return err
	}
	at := p.SentAt.UTC()
	q := store.New(tx)
	origin := originPageExternal
	if h.ownAppID != "" && p.EchoAppID == h.ownAppID {
		origin = originOwnEchoUnmatched
		if done, err := h.confirmOwn(ctx, tx, e, acc, p, at); done || err != nil {
			return err
		}
	}
	if p.MID == "" {
		h.ignore("echo_without_mid")
		return nil
	}
	convID, _, err := h.thread(ctx, tx, acc, p.UserID, at)
	if err != nil {
		return err
	}
	refs := p.Attachments
	if origin == originOwnEchoUnmatched {
		refs = deps.WithoutURLs(refs) // ảnh CRM vừa gửi: đã có tệp, Task 156 gộp rồi xóa dòng này (tệp task-155, Quyết định 5)
	}
	atts, err := deps.PendingAttachments(refs)
	if err != nil {
		return err //nolint:wrapcheck // deps đã bọc việc đang làm
	}
	msgID, err := q.InsertInboundMessage(ctx, store.InsertInboundMessageParams{
		ConversationID: convID, ChannelAccountID: acc.ID, ExternalID: text(p.MID), Direction: dirOut, Kind: kindMessage,
		Origin: origin, Body: text(p.Text), Attachments: atts, SentAt: at,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return h.keepMediaLink(ctx, tx, e, acc, p)
	}
	if err != nil {
		return fmt.Errorf("ghi tin Page gửi: %w", err)
	}
	if err := bumpOutbound(ctx, q, origin, convID, at, text(deps.Snippet(p.Text, len(p.Attachments) > 0))); err != nil {
		return err
	}
	if len(p.Attachments) > 0 {
		if err := deps.EnqueueAttachmentFetches(ctx, tx, h.d.Queue, acc.TenantID, msgID, refs); err != nil {
			return err //nolint:wrapcheck // deps đã bọc việc đang làm
		}
	}
	return h.publish(ctx, tx, e, acc, convID)
}

// keepMediaLink chép link của kênh từ bản sao p (tới sau khi tin của CRM đã sent) vào tệp nhân viên tải thẳng còn thiếu
// link (HC-5): CRM không giữ tệp nên đây là cách duy nhất xem lại. Tin khác → không làm gì.
func (h *handler) keepMediaLink(ctx context.Context, tx pgx.Tx, e webhooks.Inbound, acc channel.ChannelAccount, p channel.MessagePayload) error {
	i := slices.IndexFunc(p.Attachments, func(r channel.AttachmentRef) bool { return r.URL != "" })
	if i < 0 {
		return nil
	}
	conv, err := store.New(tx).KeepSentMediaLink(ctx, store.KeepSentMediaLinkParams{
		Url: p.Attachments[i].URL, ChannelAccountID: acc.ID, ExternalID: text(p.MID),
	})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return nil
	case err != nil:
		return fmt.Errorf("chép link tệp từ bản sao tin: %w", err)
	}
	return h.publish(ctx, tx, e, acc, conv)
}

// confirmOwn khớp echo của CRM có metadata = client_ref với tin chưa sent (ConfirmOwnEcho) và báo hiệu; tin cũ đã bị
// nhân viên bỏ → chỉ số late_echo_after_discard. done = false: không khớp (thiếu mid, metadata không phải mã tin, không
// có tin chờ), bên gọi chèn dòng own_echo_unmatched.
func (h *handler) confirmOwn(ctx context.Context, tx pgx.Tx, e webhooks.Inbound, acc channel.ChannelAccount,
	p channel.MessagePayload, at time.Time,
) (bool, error) {
	ref, perr := uuid.Parse(p.Metadata)
	if perr != nil || p.MID == "" {
		return false, nil
	}
	row, err := store.New(tx).ConfirmOwnEcho(ctx, store.ConfirmOwnEchoParams{
		ExternalID: text(p.MID), SentAt: at, ClientRef: pgtype.UUID{Bytes: ref, Valid: true}, ChannelAccountID: acc.ID,
	})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return false, nil
	case err != nil:
		return false, fmt.Errorf("khớp echo với tin của CRM: %w", err)
	}
	if row.PrevStatus == statusDiscarded && h.d.Metrics != nil {
		h.d.Metrics.Inc(metricLateEchoAfterDiscard, h.source, 1)
	}
	return true, h.publish(ctx, tx, e, acc, row.ConversationID)
}

// bumpOutbound cập nhật hội thoại conv sau tin Page gửi lúc at: page_external (người của Page gửi ngoài CRM) đẩy mốc tin
// cuối và mốc tin nhân viên; own_echo_unmatched (echo của chính CRM chưa ghép được: tin nhân viên hay tin tự động, chưa
// biết) chỉ đẩy mốc tin cuối — tin của CRM đã tự đặt mốc nhân viên lúc chèn nếu là tin của người (Task 497).
func bumpOutbound(ctx context.Context, q *store.Queries, origin string, conv uuid.UUID, at time.Time, snip pgtype.Text) error {
	var err error
	if origin == originOwnEchoUnmatched {
		err = q.BumpConversationAutomated(ctx, store.BumpConversationAutomatedParams{At: at, Snippet: snip, ID: conv})
	} else {
		err = q.BumpConversationOutbound(ctx, store.BumpConversationOutboundParams{At: at, Snippet: snip, ID: conv})
	}
	if err != nil {
		return fmt.Errorf("cập nhật hội thoại sau tin Page gửi: %w", err)
	}
	return nil
}
