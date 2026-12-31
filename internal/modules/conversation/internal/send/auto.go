package send

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/access"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/deps"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// KindAutoSend là lệnh gửi một tin do quy tắc tự động ghi (tin chào Task 167, nhắn lại Task 168; tên theo kế hoạch M4).
const KindAutoSend = "command.fb.auto_send"

// Hạn của lệnh gửi tự động (04 mục 5.3): còn chờ quá 5 phút thì bỏ; mỗi lần Execute tối đa 30 giây.
const autoExpiresAfter = 5 * time.Minute

// AutoCommandKind là Kind của lệnh gửi tự động.
func AutoCommandKind() queue.Kind {
	return commands.CommandKind(KindAutoSend, autoExpiresAfter, sendTimeout)
}

// AutoInput là tin tự động cần gửi: ảnh Images (tệp chat_outgoing, mỗi ảnh một tin, đi trước), rồi chữ (bên gọi đã kiểm độ
// dài theo cấu hình quy tắc) và nút trả lời nhanh (có thể rỗng).
type AutoInput struct {
	Text         string
	QuickReplies []channel.QuickReply
	Images       []uuid.UUID
}

// quickReply là dạng lưu của một nút trong cột messages.quick_replies.
type quickReply struct {
	Title   string `json:"title"`
	Payload string `json:"payload"`
}

// EnqueueAuto chèn các tin tự động của in (origin automation, queued, không người gửi) vào hội thoại hộp thư convID của Page
// acc lúc now, cập nhật mốc tin cuối của hội thoại (không đổi mốc tin nhân viên), ghi lệnh command.fb.auto_send của tin đầu,
// báo hiệu; trong tx của bên gọi, sau khi hội thoại đã được khóa (đường vào: upsert hội thoại; ADR-46 nhóm 6). Tin sau chỉ có
// lệnh khi tin trước đã gửi (AutoCommand.OnDone): khách nhận đúng thứ tự, một tin hỏng thì phần sau bỏ. Ảnh không dùng
// được → access.ErrNotFound, ErrAttachmentRejected, ErrAttachmentNotReady. Trả mã lệnh đầu.
func EnqueueAuto(ctx context.Context, tx pgx.Tx, d deps.Deps, acc channel.ChannelAccount, convID uuid.UUID, in AutoInput,
	now time.Time,
) (uuid.UUID, error) {
	now = now.UTC()
	qrs, err := encodeQuickReplies(in.QuickReplies)
	if err != nil {
		return uuid.Nil, err
	}
	// Kiểm đủ mọi ảnh trước khi ghi tin nào: bên gọi đổi lỗi ảnh thành bỏ lượt mà không lùi transaction, tin đã ghi sẽ kẹt queued.
	images := make([][]Attachment, 0, len(in.Images))
	for _, img := range in.Images {
		atts, err := outgoingAttachments(ctx, tx, &img)
		if err != nil {
			return uuid.Nil, err
		}
		images = append(images, atts)
	}
	ids := make([]uuid.UUID, 0, len(images)+1)
	for _, atts := range images {
		id, err := insertAuto(ctx, tx, acc.ID, convID, "", atts, nil, now)
		if err != nil {
			return uuid.Nil, err
		}
		ids = append(ids, id)
	}
	id, err := insertAuto(ctx, tx, acc.ID, convID, in.Text, []Attachment{}, qrs, now)
	if err != nil {
		return uuid.Nil, err
	}
	ids = append(ids, id)
	snip := deps.Snippet(in.Text, false)
	if err := store.New(tx).BumpConversationAutomated(ctx, store.BumpConversationAutomatedParams{
		At: now, Snippet: pgtype.Text{String: snip, Valid: snip != ""}, ID: convID,
	}); err != nil {
		return uuid.Nil, fmt.Errorf("cập nhật hội thoại sau tin tự động: %w", err)
	}
	jobID, err := queueAutoSend(ctx, tx, d.Queue, acc.TenantID, payload{MessageID: ids[0], Next: ids[1:]})
	if err != nil {
		return uuid.Nil, err
	}
	if err := publish(ctx, tx, d.Bus, acc.TenantID, acc.ID, convID); err != nil {
		return uuid.Nil, err
	}
	return jobID, nil
}

// insertAuto chèn một tin tự động queued (chữ text hay ảnh atts), chưa có lệnh gửi.
func insertAuto(ctx context.Context, tx pgx.Tx, accID, convID uuid.UUID, text string, atts []Attachment, qrs []byte,
	now time.Time,
) (uuid.UUID, error) {
	raw, err := json.Marshal(atts)
	if err != nil {
		return uuid.Nil, fmt.Errorf("mã hóa ảnh của tin tự động: %w", err)
	}
	ref, err := uuid.NewV7()
	if err != nil {
		return uuid.Nil, fmt.Errorf("tạo client_ref: %w", err)
	}
	id, err := store.New(tx).InsertAutomatedMessage(ctx, store.InsertAutomatedMessageParams{
		ConversationID: convID, ChannelAccountID: accID, ClientRef: pgtype.UUID{Bytes: ref, Valid: true},
		Body: pgtype.Text{String: text, Valid: text != ""}, Attachments: raw, QuickReplies: qrs, SentAt: now,
	})
	if err != nil {
		return uuid.Nil, fmt.Errorf("ghi tin tự động: %w", err)
	}
	return id, nil
}

// queueAutoSend ghi lệnh gửi tin tự động p.MessageID (DedupeKey = mã tin) và gắn lệnh vào tin.
func queueAutoSend(ctx context.Context, tx pgx.Tx, q queue.JobQueue, tenant uuid.UUID, p payload) (uuid.UUID, error) {
	jobID, _, err := q.Enqueue(ctx, tx, AutoCommandKind(), queue.NewJob{
		TenantID: &tenant, Payload: p, DedupeKey: p.MessageID.String(),
	})
	if err != nil {
		return uuid.Nil, fmt.Errorf("ghi lệnh gửi tin tự động: %w", err)
	}
	if err := store.New(tx).SetMessageCommandJob(ctx, store.SetMessageCommandJobParams{
		CommandJobID: pgtype.UUID{Bytes: jobID, Valid: true}, ID: p.MessageID,
	}); err != nil {
		return uuid.Nil, fmt.Errorf("gắn lệnh gửi vào tin tự động: %w", err)
	}
	return jobID, nil
}

// encodeQuickReplies đổi nút trả lời nhanh sang cột messages.quick_replies (không có nút → nil, NULL).
func encodeQuickReplies(in []channel.QuickReply) ([]byte, error) {
	if len(in) == 0 {
		return nil, nil
	}
	out := make([]quickReply, 0, len(in))
	for _, r := range in {
		out = append(out, quickReply(r))
	}
	raw, err := json.Marshal(out)
	if err != nil {
		return nil, fmt.Errorf("mã hóa nút trả lời nhanh: %w", err)
	}
	return raw, nil
}

// quickReplies đọc cột messages.quick_replies (NULL → không có nút).
func quickReplies(raw []byte) ([]channel.QuickReply, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	var in []quickReply
	if err := json.Unmarshal(raw, &in); err != nil {
		return nil, fmt.Errorf("đọc nút trả lời nhanh của tin: %w", err)
	}
	out := make([]channel.QuickReply, 0, len(in))
	for _, r := range in {
		out = append(out, channel.QuickReply(r))
	}
	return out, nil
}

// Settled là hàm bên gọi nhận kết quả cuối của lệnh gửi tự động jobID (commands.StatusDone, queue.StatusDead, StatusExpired,
// StatusInDoubt), trong cùng tx của Runner, sau khi tin đã đổi trạng thái (automation ghi kết quả lượt chạy).
type Settled func(ctx context.Context, tx pgx.Tx, jobID uuid.UUID, status string) error

// AutoCommand là lệnh command.fb.auto_send: gửi như lệnh của nhân viên (prepare hỏi SendPolicy với Automated, lượt
// gửi của Page, OnDone gộp echo) nhưng không có Looker; không rõ hay quá hạn → tin discarded (không hỏi nhân viên, không
// tự gửi lại; 04 mục 5.3). Mọi kết quả cuối báo cho settled.
type AutoCommand struct {
	base    sendCommand
	settled Settled
}

// NewAutoCommand dựng lệnh gửi tự động; settled nhận kết quả cuối (nil: không báo).
func NewAutoCommand(d deps.Deps, settled Settled) AutoCommand {
	return AutoCommand{base: newSendCommand(d), settled: settled}
}

// Kind là Kind của lệnh gửi tự động.
func (AutoCommand) Kind() queue.Kind { return AutoCommandKind() }

// AutoRetryNotSent cho biết tin chắc chắn chưa tới kênh thì được tự gửi lại trong hạn 5 phút.
func (AutoCommand) AutoRetryNotSent() bool { return true }

// Execute gửi tin như lệnh gửi của nhân viên (ngoài transaction).
func (c AutoCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	return c.base.Execute(ctx, j)
}

// OnDone đặt tin sent (như lệnh của nhân viên); còn tin chờ sau nó → ghi lệnh của tin kế tiếp, hết → báo kết quả done.
func (c AutoCommand) OnDone(ctx context.Context, j queue.Job, raw json.RawMessage, tx pgx.Tx) error {
	if err := c.base.OnDone(ctx, j, raw, tx); err != nil {
		return err
	}
	p, root := chain(j)
	if len(p.Next) > 0 && j.TenantID != nil {
		m, err := store.New(tx).GetOutgoingMessage(ctx, p.Next[0])
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("đọc tin tự động kế tiếp: %w", err)
		}
		if err == nil && m.SendStatus.String == statusQueued { // đã bỏ (lệnh này từng kết thúc không thành) thì dừng
			_, err = queueAutoSend(ctx, tx, c.base.d.Queue, *j.TenantID, payload{MessageID: p.Next[0], Next: p.Next[1:], Root: root})
			return err
		}
	}
	return c.report(ctx, tx, root, commands.StatusDone)
}

// OnTerminal đổi tin khi lệnh kết thúc không thành: dead → failed; expired, in_doubt → tin discarded; các tin còn chờ sau
// nó → discarded; rồi báo kết quả.
func (c AutoCommand) OnTerminal(ctx context.Context, j queue.Job, status string, tx pgx.Tx) error {
	if err := c.base.settle(ctx, j, status, tx, true); err != nil {
		return err
	}
	p, root := chain(j)
	for _, id := range p.Next {
		if err := dropQueued(ctx, tx, id); err != nil {
			return err
		}
	}
	return c.report(ctx, tx, root, status)
}

// chain đọc payload của lệnh j và mã lệnh đầu của chuỗi (lượt chạy của quy tắc gắn với lệnh đầu).
func chain(j queue.Job) (payload, uuid.UUID) {
	var p payload
	if json.Unmarshal(j.Payload, &p) != nil || p.Root == uuid.Nil {
		return p, j.ID
	}
	return p, p.Root
}

// dropQueued bỏ tin tự động id còn chờ vì tin trước nó không gửi được (chưa từng gửi cho khách).
func dropQueued(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	q := store.New(tx)
	m, err := q.GetOutgoingMessage(ctx, id)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return nil
	case err != nil:
		return fmt.Errorf("đọc tin tự động còn chờ: %w", err)
	}
	if _, err := lock(ctx, tx, m); err != nil {
		return err
	}
	if _, err := q.SettleOutgoingMessage(ctx, store.SettleOutgoingMessageParams{
		SendStatus: pgtype.Text{String: statusDiscarded, Valid: true},
		FailReason: pgtype.Text{String: reasonAutoSkipped, Valid: true}, ID: id,
	}); err != nil {
		return fmt.Errorf("bỏ tin tự động còn chờ: %w", err)
	}
	return nil
}

func (c AutoCommand) report(ctx context.Context, tx pgx.Tx, jobID uuid.UUID, status string) error {
	if c.settled == nil {
		return nil
	}
	return c.settled(ctx, tx, jobID, status)
}

// Automated ghi tin nhắn lại tự động in (chữ, ảnh của mẫu; Task 168) vào hội thoại hộp thư conversationID lúc now qua EnqueueAuto,
// trong tx tenant của bên gọi; trả mã lệnh command.fb.auto_send. Khóa hội thoại (ADR-46 nhóm 6; bên gọi đã khóa thì
// khóa lại không đổi gì); hội thoại không có → access.ErrNotFound; không phải hộp thư, chữ rỗng hay quá dài →
// ErrInvalidInput; Page chỉ xem → ErrReadOnly; SendPolicy không cho tin tự động (hết cửa sổ, khách chặn, chỉ còn thẻ
// nhân viên) → *NotAllowedError. Không kiểm quyền người: bên gọi là quy tắc tự động.
func Automated(ctx context.Context, tx pgx.Tx, d deps.Deps, conversationID uuid.UUID, in AutoInput, now time.Time,
) (uuid.UUID, error) {
	if err := (Input{Text: in.Text}).validate(); err != nil {
		return uuid.Nil, err
	}
	now = now.UTC()
	c, err := store.New(tx).LockConversationForSend(ctx, conversationID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return uuid.Nil, access.ErrNotFound
	case err != nil:
		return uuid.Nil, fmt.Errorf("khóa hội thoại để gửi tin tự động: %w", err)
	case c.Kind != kindInbox:
		return uuid.Nil, ErrInvalidInput
	}
	acc, err := channel.Account(ctx, tx, c.ChannelAccountID)
	if err != nil {
		return uuid.Nil, err //nolint:wrapcheck // channel đã bọc việc đang làm
	}
	pol, err := policyFor(d.Registry, acc, state(conversationRow(c), acc, true), now)
	if err != nil {
		return uuid.Nil, err
	}
	if pol.Mode == channel.SendHumanAgent {
		return uuid.Nil, &NotAllowedError{Reason: channel.DenyWindowClosed, Until: pol.Until}
	}
	return EnqueueAuto(ctx, tx, d, acc, c.ID, in, now)
}
