package httpapi

import (
	"context"
	"fmt"
	"net/url"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Kết nối Zalo OA (Task 673): start (state hạn 15 phút, PKCE suy từ state) → trình duyệt mở trang xin quyền của Zalo →
// Zalo quay về Callback Url trên ingest (/hooks/zalo/oauth) → ingest chuyển trình duyệt về màn Kênh kèm code, oa_id,
// state → màn hình gọi connect. Gọi Zalo (đổi mã, đọc OA) ngoài transaction; lỗi tạm → 503 retry_later, chưa lưu gì.

// zaloKey là khóa adapter của kênh Zalo OA trong channel.Registry.
const zaloKey = "zalo"

// StartZaloOAuth (POST /api/v1/channels/zalo/oauth/start): tạo phiên đăng nhập gắn người gọi, trả địa chỉ xin quyền OA.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) StartZaloOAuth(ctx context.Context, _ gen.StartZaloOAuthParams) (gen.StartZaloOAuthRes, error) {
	if h.d.ChannelKeys == nil {
		return nil, channel.ErrNoKeyring
	}
	if _, err := channel.OAAuthorizeURL(h.d.Channels, zaloKey, "x"); err != nil {
		return nil, err //nolint:wrapcheck // sentinel của channel
	}
	out, err := h.startOAuth(ctx, "bắt đầu kết nối Zalo OA", func(state string) (string, error) {
		return channel.OAAuthorizeURL(h.d.Channels, zaloKey, state)
	}, func(u url.URL) any { return &gen.ZaloOAuthStart{AuthorizeUrl: u} })
	if err != nil {
		return nil, err
	}
	return out.(*gen.ZaloOAuthStart), nil //nolint:forcetypeassert // body trên trả *gen.ZaloOAuthStart
}

// ConnectZaloOA (POST /api/v1/channels/zalo/oauth/connect): kiểm state (cùng người gọi, còn hạn, chưa dùng), đổi mã
// lấy cặp token và đọc OA ngoài transaction (OA khác oaId Zalo báo → 422 page_not_accessible), rồi trong một WriteTx:
// đánh dấu state đã dùng (một lần thắng), nối OA (tuyến zalo_oa, token mã hóa, audit). OA mới ở chế độ chỉ xem.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ConnectZaloOA(ctx context.Context, req *gen.ConnectZaloOARequest, _ gen.ConnectZaloOAParams) (gen.ConnectZaloOARes, error) {
	if h.d.ChannelKeys == nil {
		return nil, channel.ErrNoKeyring
	}
	now := h.now()
	startID, err := h.oauthStartID(ctx, req.State, now, "kiểm phiên kết nối Zalo")
	if err != nil {
		return nil, err
	}
	login, err := channel.ExchangeOACode(ctx, h.d.Channels, zaloKey, req.Code, req.State)
	if err != nil {
		return nil, fmt.Errorf("đổi mã Zalo: %w", err)
	}
	if req.OaId.Set && req.OaId.Value != login.OA.PageID {
		return nil, channel.ErrPageNotAccessible
	}
	return h.channelChange(ctx, "nối Zalo OA", func(tx pgx.Tx, w channel.Writer, u identity.AuthUser) (channel.ChannelAccount, error) {
		if err := channel.UseOAuthStart(ctx, tx, startID, u.UserID, now); err != nil {
			return channel.ChannelAccount{}, err //nolint:wrapcheck // channel đã bọc
		}
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return channel.ChannelAccount{}, fmt.Errorf("đọc người bán của shop: %w", err)
		}
		return w.ConnectOA(ctx, tx, h.d.ChannelKeys, channel.ConnectOAInput{
			Channel: zaloKey, OAID: login.OA.PageID, Name: login.OA.Name, PictureURL: login.OA.PictureURL,
			SellerID: seller, Tokens: login.Tokens,
		}, u)
	})
}
