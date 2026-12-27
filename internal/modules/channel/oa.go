package channel

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/channel/internal/store"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/schedules"
)

// Kết nối OA Zalo (Task 673): một lần xin quyền là một OA, không có bước chọn Page. Gọi kênh (đổi mã, đọc OA) ở
// ExchangeOACode, ngoài transaction; UseOAuthStart và Writer.ConnectOA ghi trong tx của bên gọi. Zalo không có API
// đăng ký webhook (đặt trong trang app), nên nối OA không ghi lệnh subscribe_page và ngắt OA xóa token ngay.

// OALogin là kết quả đổi mã của một OA: cặp token và thông tin OA của token.
type OALogin struct {
	Tokens OATokens
	OA     PageInfo
}

// oaConnector trả adapter khóa key có OAConnector; không có → ErrNoConnector.
func oaConnector(reg *Registry, key string) (MessagingAdapter, OAConnector, error) { //nolint:ireturn // adapter là interface của kênh
	return adapterWith[OAConnector](reg, key)
}

// OAAuthorizeURL trả địa chỉ xin quyền OA của kênh key cho state; kênh không có OAConnector hay thiếu cấu hình →
// ErrNoConnector.
func OAAuthorizeURL(reg *Registry, key, state string) (string, error) {
	_, c, err := oaConnector(reg, key)
	if err != nil {
		return "", err
	}
	u, err := c.AuthorizeURL(state)
	if err != nil {
		return "", fmt.Errorf("dựng địa chỉ xin quyền OA: %w", err)
	}
	return u, nil
}

// ExchangeOACode đổi mã code (của state) ra cặp token và đọc OA của token. Kênh từ chối (mã sai, hết hạn, đã dùng) →
// ErrOAuthStateInvalid; token không đọc được OA hay OA thiếu mã → ErrPageNotAccessible; lỗi tạm → ErrConnectUnavailable.
// Gọi mạng: không chạy trong transaction.
func ExchangeOACode(ctx context.Context, reg *Registry, key, code, state string) (OALogin, error) {
	a, c, err := oaConnector(reg, key)
	if err != nil {
		return OALogin{}, err
	}
	if code == "" {
		return OALogin{}, ErrOAuthStateInvalid
	}
	t, err := c.ExchangeCode(ctx, code, state)
	if err != nil {
		return OALogin{}, connectError(a, err, ErrOAuthStateInvalid, "đổi mã OA")
	}
	oa, err := c.OAInfo(ctx, t.Access)
	if err != nil {
		return OALogin{}, connectError(a, err, ErrPageNotAccessible, "đọc OA")
	}
	if oa.PageID == "" {
		return OALogin{}, ErrPageNotAccessible
	}
	return OALogin{Tokens: t, OA: oa}, nil
}

// UseOAuthStart đánh dấu dòng start startID đã dùng (đúng userID, còn hạn lúc now, chưa dùng; không thì
// ErrOAuthStateInvalid) trong tx của bên gọi: một state chỉ nối được một lần.
func UseOAuthStart(ctx context.Context, tx pgx.Tx, startID, userID uuid.UUID, now time.Time) error {
	now = now.UTC()
	_, err := store.New(tx).UseOAuthStart(ctx, store.UseOAuthStartParams{Now: &now, ID: startID, UserID: userID})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return ErrOAuthStateInvalid
	case err != nil:
		return fmt.Errorf("đánh dấu phiên đăng nhập đã dùng: %w", err)
	}
	return nil
}

// ConnectOAInput là một lần nối OA: kênh, mã OA, tên, ảnh, người bán own của shop, cặp token.
type ConnectOAInput struct {
	Channel, OAID, Name, PictureURL string
	SellerID                        uuid.UUID
	Tokens                          OATokens
}

// ConnectOA nối OA in trong tx của bên gọi (ADR-46: tuyến nhóm 1 → tài khoản nhóm 3): ghi tuyến webhook (OA của shop
// khác → ErrPageConnectedElsewhere), thêm hoặc cập nhật tài khoản (mới → read_only, active; đã có → giữ send_mode, trừ Page đã ngắt thì về read_only, về
// active), lưu cặp token mã hóa, audit channel.connected hay channel.reconnected (không token), báo hiệu. Không ghi lệnh
// đăng ký webhook (Zalo đặt webhook trong trang app).
func (w Writer) ConnectOA(ctx context.Context, tx pgx.Tx, kr *fieldcrypt.Keyring, in ConnectOAInput, actor identity.AuthUser) (ChannelAccount, error) {
	kind, err := connectKind(in.Channel, kr, in.Tokens.Access != "" && in.Tokens.Refresh != "" && in.OAID != "")
	if err != nil {
		return ChannelAccount{}, err
	}
	if err := putRoute(ctx, tx, kind, in.OAID); err != nil {
		return ChannelAccount{}, err
	}
	r, err := store.New(tx).UpsertAccount(ctx, store.UpsertAccountParams{
		TenantID: actor.TenantID, SellerID: in.SellerID, Channel: in.Channel, ExternalID: in.OAID, Name: in.Name,
		PictureUrl: pgtype.Text{String: in.PictureURL, Valid: in.PictureURL != "" && len(in.PictureURL) <= maxPictureURL},
	})
	if err != nil {
		return ChannelAccount{}, fmt.Errorf("ghi tài khoản kênh: %w", err)
	}
	if err := StoreOATokens(ctx, tx, kr, r.ID, in.Tokens); err != nil {
		return ChannelAccount{}, err
	}
	action := "channel.reconnected"
	if r.Inserted {
		action = "channel.connected"
	}
	return w.record(ctx, tx, actor, r.ID, action, "", func(a ChannelAccount) map[string]any {
		return map[string]any{"channel": a.Channel, "external_id": a.ExternalID, "token_kind": a.TokenKind, "status": a.Status}
	})
}

// tokenParts: lịch channel.token_refresh và lệnh command.zalo.refresh_token (Task 673).
func tokenParts(d Deps) parts {
	s := scheduleJob{d: d, name: TokenRefreshSchedule, every: tokenRefreshEvery, perTenant: true, run: runTokenRefresh}
	return parts{
		Commands:  []commands.Handler{refreshCommand{d: d}},
		Jobs:      []queue.Handler{s},
		Schedules: []schedules.Schedule{{Name: s.name, Every: s.every, PerTenant: true, Kind: s.Kind()}},
	}
}
