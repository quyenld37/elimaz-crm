package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Vùng channel (kế hoạch M4, Task 145): danh sách tài khoản kênh (Page) theo phạm vi conversation.read, đổi chế độ
// gửi và thẻ nhân viên (channel.manage, toàn shop; guard kiểm trước handler). Không bao giờ có token trong câu trả lời.

const permConversationRead = identity.Permission("conversation.read")

// ListChannelAccounts (GET /api/v1/channels): Page người gọi có conversation.read (grant all → mọi Page; grant theo
// page:<id> → đúng các Page đó).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListChannelAccounts(ctx context.Context) (gen.ListChannelAccountsRes, error) {
	var items []channel.ChannelAccount
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) (err error) {
		all, ids := readableWarehouses(u, permConversationRead)
		if all {
			ids = nil
		} else if ids == nil {
			ids = []uuid.UUID{}
		}
		items, err = channel.ListAccounts(ctx, tx, ids)
		return err //nolint:wrapcheck // channel đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc tài khoản kênh: %w", err)
	}
	out := &gen.ChannelAccountList{Items: make([]gen.ChannelAccount, 0, len(items))}
	for _, a := range items {
		o := channelAccountOut(a)
		if ad, ok := h.d.Channels.Lookup(a.Channel); ok {
			f := ad.Features()
			o.Features = gen.NewOptChannelFeatures(gen.ChannelFeatures{
				Messages: true, Comments: f.Comments, LiveComments: f.LiveComments, PrivateReply: f.PrivateReply,
				HideComment: f.HideComment, QuickReplies: f.QuickReplies, HumanAgent: f.HumanAgent,
				MediaUpload: gen.NewOptBool(f.MediaUpload),
			})
		}
		out.Items = append(out.Items, *o)
	}
	return out, nil
}

// RunChannelHealthCheck (POST /api/v1/channels/{id}/health-check, Task 150): ghi ngay một lệnh kiểm sức khỏe Page; kết
// quả về qua báo hiệu channel.status khi lệnh chạy xong.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RunChannelHealthCheck(ctx context.Context, params gen.RunChannelHealthCheckParams) (gen.RunChannelHealthCheckRes, error) {
	w := channel.Writer{Realtime: h.d.Realtime, RequestID: RequestID(ctx)}
	out, err := h.refusableWrite(ctx, http.StatusAccepted, isChannelRefusal, "ghi lệnh kiểm sức khỏe Page",
		func(tx pgx.Tx, _ identity.AuthUser) (any, error) {
			a, err := w.RequestHealthCheck(ctx, tx, params.ID)
			if err != nil {
				return nil, err //nolint:wrapcheck // channel đã bọc; lỗi nghiệp vụ đổi ở errors_channel.go
			}
			return channelAccountOut(a), nil
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.ChannelAccount), nil //nolint:forcetypeassert // fn trên trả *gen.ChannelAccount
}

// SetChannelSendMode (PUT /api/v1/channels/{id}/send-mode): về chỉ xem thì tắt luôn quy tắc tự động của Page.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) SetChannelSendMode(ctx context.Context, req *gen.SetChannelSendModeRequest, params gen.SetChannelSendModeParams) (gen.SetChannelSendModeRes, error) {
	return h.pageModeChange(ctx, "đổi chế độ gửi", func(tx pgx.Tx, w conversation.Writer, u identity.AuthUser) (channel.ChannelAccount, error) {
		return w.SetSendMode(ctx, tx, params.ID, string(req.Mode), req.ExpectedVersion, u, time.Now().UTC())
	})
}

// SetChannelHumanAgent (PUT /api/v1/channels/{id}/human-agent).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) SetChannelHumanAgent(ctx context.Context, req *gen.SetChannelHumanAgentRequest, params gen.SetChannelHumanAgentParams) (gen.SetChannelHumanAgentRes, error) {
	return h.channelChange(ctx, "đổi thẻ nhân viên", func(tx pgx.Tx, w channel.Writer, u identity.AuthUser) (channel.ChannelAccount, error) {
		return w.SetHumanAgent(ctx, tx, params.ID, req.Enabled, req.ExpectedVersion, u)
	})
}

// channelChange chạy op trong refusableWrite với channel.Writer của yêu cầu (báo hiệu, RequestID của audit); lỗi
// nghiệp vụ của channel là câu trả lời không đổi gì.
func (h *handler) channelChange(ctx context.Context, what string,
	op func(tx pgx.Tx, w channel.Writer, u identity.AuthUser) (channel.ChannelAccount, error),
) (*gen.ChannelAccount, error) {
	w := channel.Writer{Realtime: h.d.Realtime, RequestID: RequestID(ctx)}
	return h.channelAccountWrite(ctx, isChannelRefusal, what, func(tx pgx.Tx, u identity.AuthUser) (channel.ChannelAccount, error) {
		return op(tx, w, u)
	})
}

// channelAccountWrite chạy op trong refusableWrite rồi trả tài khoản kênh sau khi đổi.
func (h *handler) channelAccountWrite(ctx context.Context, refusal func(error) bool, what string,
	op func(tx pgx.Tx, u identity.AuthUser) (channel.ChannelAccount, error),
) (*gen.ChannelAccount, error) {
	out, err := h.refusableWrite(ctx, http.StatusOK, refusal, what, func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		a, err := op(tx, u)
		if err != nil {
			return nil, err
		}
		return channelAccountOut(a), nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.ChannelAccount), nil //nolint:forcetypeassert // fn trên trả *gen.ChannelAccount
}

func isChannelRefusal(err error) bool {
	_, _, ok := channelError(err)
	return ok
}

func channelAccountOut(a channel.ChannelAccount) *gen.ChannelAccount {
	o := &gen.ChannelAccount{
		ID: a.ID, Channel: a.Channel, ExternalId: a.ExternalID, Name: a.Name, Status: gen.ChannelAccountStatus(a.Status),
		SendMode: gen.ChannelSendMode(a.SendMode), HumanAgentEnabled: a.HumanAgentEnabled,
		SubscribedFields: append([]string{}, a.SubscribedFields...), Version: a.Version,
		Platform: gen.NewOptChannelPlatform(gen.ChannelPlatform(channel.PlatformOf(a.Channel, a.ExternalID))),
	}
	if a.StatusReason != "" {
		o.StatusReason = gen.NewOptString(a.StatusReason)
	}
	if a.TokenCheckedAt != nil {
		o.TokenCheckedAt = gen.NewOptDateTime(*a.TokenCheckedAt)
	}
	if pic, ok := pictureURL(a.PictureURL); ok {
		o.PictureUrl = gen.NewOptURI(pic)
	}
	return o
}
