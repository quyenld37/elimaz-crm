package conversation

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/assign"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/automation"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// permGoLive là quyền mở gửi Page, trả Page về chỉ xem (theo Page, PQ04).
const permGoLive identity.Permission = "channel.golive"

var (
	// ErrPageReadOnly báo bật quy tắc tự động khi Page còn read_only (409 page_read_only); tắt vẫn được.
	ErrPageReadOnly = errors.New("conversation: Page đang chỉ xem, chưa bật được tự động")
	// ErrOldToolNotConfirmed báo mở gửi khi chưa xác nhận đã tắt tự động ở công cụ cũ (422 old_tool_not_confirmed).
	ErrOldToolNotConfirmed = errors.New("conversation: chưa xác nhận đã tắt tự động ở công cụ cũ")
	// ErrRuleNotConfigured báo loại quy tắc trong yêu cầu mở gửi chưa cấu hình cho Page (422 rule_not_configured).
	ErrRuleNotConfigured = automation.ErrRuleNotConfigured
)

// GoLiveResult là kết quả mở gửi: mốc live_since (= now của yêu cầu), các loại quy tắc đã bật theo thứ tự cố định, tài
// khoản sau khi mở.
type GoLiveResult struct {
	LiveSince time.Time
	Enabled   []string
	Account   channel.ChannelAccount
}

// GoLivePage mở gửi Page accID và bật các quy tắc ruleKinds trong MỘT transaction của bên gọi (Task 267; MO03, MO06):
// quy tắc còn bật từ trước mà không có trong ruleKinds thì tắt. Chỉ khi oldToolOff (đã tắt tự động ở công cụ cũ; không → ErrOldToolNotConfirmed). Thứ tự khóa ADR-46: tài khoản kênh
// (nhóm 3, channel.Writer.SwitchSendMode read_only → enabled, đặt live_since = now) rồi quy tắc của Page (nhóm 6, id tăng
// dần). Lỗi: ErrNotFound (không có channel.golive trên Page), channel.ErrAccountNotFound, ErrOldToolNotConfirmed,
// channel.ErrModeMismatch (Page đã được mở bởi yêu cầu khác: không bật thêm gì), ErrRuleNotConfigured, ErrInvalidInput
// (loại lạ). Mọi lỗi: bên gọi lùi transaction. Audit channel.go_live {oldToolAutomationsOff, ruleKinds,
// disabledRuleKinds}.
func (w Writer) GoLivePage(ctx context.Context, tx pgx.Tx, accID uuid.UUID, ruleKinds []string, oldToolOff bool,
	actor identity.AuthUser, now time.Time,
) (GoLiveResult, error) {
	if err := requirePage(ctx, tx, actor, permGoLive, accID); err != nil {
		return GoLiveResult{}, err
	}
	if !oldToolOff {
		return GoLiveResult{}, ErrOldToolNotConfirmed
	}
	// Quy tắc còn bật từ lần mở trước (Page bị ngắt rồi nối lại): chỉ những loại người mở chọn lần này được chạy.
	acc, off, err := w.switchMode(ctx, tx, accID, channel.SendModeReadOnly, channel.SendModeEnabled, actor, now)
	if err != nil {
		return GoLiveResult{}, err
	}
	enabled, err := automation.EnableConfigured(ctx, tx, accID, ruleKinds, actor.UserID, now)
	switch {
	case errors.Is(err, automation.ErrInvalidRule):
		return GoLiveResult{}, ErrInvalidInput
	case err != nil:
		return GoLiveResult{}, err //nolint:wrapcheck // automation đã bọc
	}
	off = slices.DeleteFunc(off, func(k string) bool { return slices.Contains(enabled, k) })
	if err := w.staffAudit(ctx, tx, actor, identity.AuditEntry{
		Action: "channel.go_live", EntityType: channel.EntityAccount, EntityID: accID.String(),
		Before: map[string]any{"send_mode": channel.SendModeReadOnly},
		After:  map[string]any{"send_mode": channel.SendModeEnabled, "oldToolAutomationsOff": true, "ruleKinds": enabled, "disabledRuleKinds": off},
	}); err != nil {
		return GoLiveResult{}, err
	}
	if len(enabled)+len(off) > 0 {
		if err := assign.Signal(ctx, tx, w.Realtime, actor.TenantID, accID, EntityAutomationRule, accID); err != nil {
			return GoLiveResult{}, err //nolint:wrapcheck // assign đã bọc
		}
	}
	return GoLiveResult{LiveSince: now.UTC(), Enabled: enabled, Account: acc}, nil
}

// BackToReadOnly trả Page accID về chỉ xem (Task 267): channel.Writer.SwitchSendMode enabled → read_only (live_since
// NULL), rồi tắt mọi quy tắc đang bật của Page (id tăng dần). reason (không rỗng) vào audit channel.back_to_read_only.
// Lỗi: ErrNotFound (không có channel.golive trên Page), channel.ErrAccountNotFound, ErrInvalidInput (thiếu lý do),
// channel.ErrModeMismatch (Page không ở enabled). Sự kiện đã bị bỏ qua trước đó không bao giờ chạy lại (lượt đã ghi).
func (w Writer) BackToReadOnly(ctx context.Context, tx pgx.Tx, accID uuid.UUID, reason string, actor identity.AuthUser,
	now time.Time,
) (channel.ChannelAccount, error) {
	if err := requirePage(ctx, tx, actor, permGoLive, accID); err != nil {
		return channel.ChannelAccount{}, err
	}
	if reason == "" {
		return channel.ChannelAccount{}, ErrInvalidInput
	}
	acc, off, err := w.switchMode(ctx, tx, accID, channel.SendModeEnabled, channel.SendModeReadOnly, actor, now)
	if err != nil {
		return channel.ChannelAccount{}, err
	}
	if err := w.staffAudit(ctx, tx, actor, identity.AuditEntry{
		Action: "channel.back_to_read_only", EntityType: channel.EntityAccount, EntityID: accID.String(),
		Before: map[string]any{"send_mode": channel.SendModeEnabled},
		After:  map[string]any{"send_mode": channel.SendModeReadOnly, "reason": reason, "disabledRuleKinds": off},
	}); err != nil {
		return channel.ChannelAccount{}, err
	}
	if len(off) > 0 {
		if err := assign.Signal(ctx, tx, w.Realtime, actor.TenantID, accID, EntityAutomationRule, accID); err != nil {
			return channel.ChannelAccount{}, err //nolint:wrapcheck // assign đã bọc
		}
	}
	return acc, nil
}

// switchMode đổi chế độ gửi của Page accID từ from sang to (channel.Writer.SwitchSendMode) rồi tắt mọi quy tắc đang bật của
// Page; off là các loại vừa tắt.
func (w Writer) switchMode(ctx context.Context, tx pgx.Tx, accID uuid.UUID, from, to string, actor identity.AuthUser,
	now time.Time,
) (acc channel.ChannelAccount, off []string, err error) {
	acc, err = channel.Writer{Realtime: w.Realtime, RequestID: w.RequestID}.SwitchSendMode(ctx, tx, accID, from, to, actor, now)
	if err != nil {
		return acc, nil, err //nolint:wrapcheck // channel đã bọc
	}
	off, err = automation.DisableAll(ctx, tx, accID, actor.UserID, now)
	return acc, off, err //nolint:wrapcheck // automation đã bọc
}

// SetSendMode là channel.Writer.SetSendMode (quyền channel.manage do route kiểm, so version) kèm tắt mọi quy tắc đang
// bật của Page trong cùng transaction: tắt gửi thật rồi bật lại không được tự chạy tiếp quy tắc cũ. Thứ tự khóa như
// BackToReadOnly. Có quy tắc bị tắt → audit automation.rules_disabled {disabledRuleKinds}. Lỗi của channel giữ nguyên.
func (w Writer) SetSendMode(ctx context.Context, tx pgx.Tx, accID uuid.UUID, mode string, expectedVersion int32,
	actor identity.AuthUser, now time.Time,
) (channel.ChannelAccount, error) {
	acc, err := channel.Writer{Realtime: w.Realtime, RequestID: w.RequestID}.SetSendMode(ctx, tx, accID, mode, expectedVersion, actor)
	if err != nil {
		return channel.ChannelAccount{}, err //nolint:wrapcheck // channel đã bọc
	}
	off, err := automation.DisableAll(ctx, tx, accID, actor.UserID, now)
	if err != nil {
		return channel.ChannelAccount{}, err //nolint:wrapcheck // automation đã bọc
	}
	if len(off) == 0 {
		return acc, nil
	}
	if err := w.staffAudit(ctx, tx, actor, identity.AuditEntry{
		Action: "automation.rules_disabled", EntityType: channel.EntityAccount, EntityID: accID.String(),
		After: map[string]any{"disabledRuleKinds": off},
	}); err != nil {
		return channel.ChannelAccount{}, err
	}
	if err := assign.Signal(ctx, tx, w.Realtime, actor.TenantID, accID, EntityAutomationRule, accID); err != nil {
		return channel.ChannelAccount{}, err //nolint:wrapcheck // assign đã bọc
	}
	return acc, nil
}
