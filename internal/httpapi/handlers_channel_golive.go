package httpapi

import (
	"context"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Kênh: mở gửi Page, trả về chỉ xem (MO06, Task M7-22 = 267). Mọi thay đổi chạy trong một transaction của yêu cầu
// (WriteTx qua conversationChange): lỗi nghiệp vụ (mode_mismatch, old_tool_not_confirmed, rule_not_configured) là câu
// trả lời không đổi gì, không lưu vào khóa chống trùng.

// GoLivePage (POST /api/v1/channels/{id}/go-live).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GoLivePage(ctx context.Context, req *gen.GoLivePageRequest, params gen.GoLivePageParams) (gen.GoLivePageRes, error) {
	kinds := make([]string, 0, len(req.RuleKinds))
	for _, k := range req.RuleKinds {
		kinds = append(kinds, string(k))
	}
	out, err := h.conversationChange(ctx, http.StatusOK, "mở gửi Page", func(tx pgx.Tx, w conversation.Writer, u identity.AuthUser) (any, error) {
		r, err := w.GoLivePage(ctx, tx, params.ID, kinds, req.OldToolAutomationsOff, u, time.Now().UTC())
		if err != nil {
			return nil, err //nolint:wrapcheck // conversation, channel đã bọc; lỗi nghiệp vụ đổi ở errors_*.go
		}
		enabled := make([]gen.AutomationRuleKind, 0, len(r.Enabled))
		for _, k := range r.Enabled {
			enabled = append(enabled, gen.AutomationRuleKind(k))
		}
		return &gen.GoLiveResult{LiveSince: r.LiveSince, Enabled: enabled, Account: *channelAccountOut(r.Account)}, nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.GoLiveResult), nil //nolint:forcetypeassert // fn trên trả *gen.GoLiveResult
}

// PageBackToReadOnly (POST /api/v1/channels/{id}/back-to-read-only).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PageBackToReadOnly(ctx context.Context, req *gen.PageBackToReadOnlyRequest, params gen.PageBackToReadOnlyParams) (gen.PageBackToReadOnlyRes, error) {
	return h.pageModeChange(ctx, "trả Page về chỉ xem", func(tx pgx.Tx, w conversation.Writer, u identity.AuthUser) (channel.ChannelAccount, error) {
		return w.BackToReadOnly(ctx, tx, params.ID, req.Reason, u, time.Now().UTC())
	})
}

// pageModeChange chạy op đổi chế độ gửi của một Page qua conversationChange, trả tài khoản sau khi đổi.
func (h *handler) pageModeChange(ctx context.Context, what string,
	op func(pgx.Tx, conversation.Writer, identity.AuthUser) (channel.ChannelAccount, error),
) (*gen.ChannelAccount, error) {
	out, err := h.conversationChange(ctx, http.StatusOK, what, func(tx pgx.Tx, w conversation.Writer, u identity.AuthUser) (any, error) {
		a, err := op(tx, w, u)
		if err != nil {
			return nil, err //nolint:wrapcheck // conversation, channel đã bọc; lỗi nghiệp vụ đổi ở errors_*.go
		}
		return channelAccountOut(a), nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.ChannelAccount), nil //nolint:forcetypeassert // fn trên trả *gen.ChannelAccount
}
