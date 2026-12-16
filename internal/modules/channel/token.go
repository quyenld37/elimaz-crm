package channel

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/channel/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Token có làm mới của OA Zalo (Task 673): access token (25 giờ) nằm ở credential_enc như token Page, refresh token
// (3 tháng, dùng MỘT lần) ở refresh_enc, cả hai mã hóa AES-GCM với AAD theo dòng và cột. Làm mới chỉ qua lệnh
// command.zalo.refresh_token: lịch channel.token_refresh (30 phút, theo tenant) ghi mỗi tài khoản sắp hết hạn một lệnh,
// khóa chống trùng theo (tài khoản, mốc hết hạn hiện tại) nên mỗi thế hệ token chỉ có một lệnh, và bộ chạy lệnh chỉ
// giao một lệnh cho một tiến trình — CRM là nơi duy nhất giữ và làm mới mã. Kết quả (cặp token mới) đi từ Execute sang
// OnDone dưới dạng bản mã (AAD theo việc), không bao giờ là chữ thường trong platform.jobs.

// TokenZaloOA là loại token của OA Zalo (cột token_kind).
const TokenZaloOA = "zalo_oa"

// TokenPancakePage là page_access_token của Pancake (cột token_kind; không hết hạn tới khi tạo lại trên Pancake).
const TokenPancakePage = "pancake_page"

// Lịch và lệnh làm mới token.
const (
	TokenRefreshSchedule = "channel.token_refresh"
	TokenRefreshKind     = "command.zalo.refresh_token" //nolint:gosec // tên loại lệnh, không phải bí mật
	tokenRefreshEvery    = 30 * time.Minute
	// tokenRefreshBefore: làm mới khi access token còn dưới chừng này (25 giờ sống, lịch 30 phút: còn nhiều lượt).
	tokenRefreshBefore = 6 * time.Hour
	aadRefreshColumn   = "refresh_enc"
	aadJobTable        = "platform.jobs"
	aadJobColumn       = "result"
	reasonRefreshAuth  = "refresh_rejected"
)

// OATokens là một cặp token OA (một lần đổi mã hay làm mới).
type OATokens struct {
	Access, Refresh                   logging.Secret
	AccessExpiresAt, RefreshExpiresAt time.Time
}

// OAConnector (tùy chọn) là kết nối của kênh dạng OA (Zalo): địa chỉ xin quyền, đổi mã, làm mới, đọc OA của token.
type OAConnector interface {
	AuthorizeURL(state string) (string, error)
	ExchangeCode(ctx context.Context, code, state string) (OATokens, error)
	RefreshToken(ctx context.Context, refresh logging.Secret) (OATokens, error)
	OAInfo(ctx context.Context, access logging.Secret) (PageInfo, error)
}

// ErrNoRefreshToken báo tài khoản không có refresh token (không phải OA, chưa nối, đã ngắt).
var ErrNoRefreshToken = errors.New("channel: tài khoản kênh không có refresh token")

func refreshAAD(tenantID, id uuid.UUID) fieldcrypt.AAD {
	return fieldcrypt.AAD{TenantID: tenantID, Table: aadTable, Column: aadRefreshColumn, RowID: id}
}

// StoreOATokens mã hóa và ghi cặp token t vào tài khoản id (token_kind zalo_oa, hai mốc hết hạn) trong tx của bên gọi.
func StoreOATokens(ctx context.Context, tx pgx.Tx, kr *fieldcrypt.Keyring, id uuid.UUID, t OATokens) error {
	switch {
	case kr == nil:
		return ErrNoKeyring
	case t.Access == "" || t.Refresh == "":
		return ErrInvalidCredentials
	}
	if err := StoreCredentials(ctx, tx, kr, id, t.Access, TokenZaloOA); err != nil {
		return err
	}
	q := store.New(tx)
	cur, err := q.GetCredentials(ctx, id)
	if err != nil {
		return notFound(err, "đọc tài khoản kênh")
	}
	plain := []byte(t.Refresh)
	ct, kid, err := kr.Seal(plain, refreshAAD(cur.TenantID, id))
	clear(plain)
	if err != nil {
		return fmt.Errorf("mã hóa refresh token: %w", err)
	}
	if _, err := q.SetRefreshToken(ctx, store.SetRefreshTokenParams{
		RefreshEnc: ct, RefreshKid: pgtype.Text{String: kid, Valid: true},
		AccessExpiresAt: &t.AccessExpiresAt, RefreshExpiresAt: &t.RefreshExpiresAt, ID: id,
	}); err != nil {
		return fmt.Errorf("ghi refresh token: %w", err)
	}
	return nil
}

// refreshTokenFor giải mã refresh token và đọc mốc hết hạn access token của tài khoản id.
func refreshTokenFor(ctx context.Context, tx pgx.Tx, kr *fieldcrypt.Keyring, id uuid.UUID) (logging.Secret, time.Time, error) {
	if kr == nil {
		return "", time.Time{}, ErrNoKeyring
	}
	r, err := store.New(tx).GetRefreshToken(ctx, id)
	if err != nil {
		return "", time.Time{}, notFound(err, "đọc refresh token")
	}
	if r.RefreshEnc == nil || r.AccessExpiresAt == nil {
		return "", time.Time{}, ErrNoRefreshToken
	}
	plain, err := kr.Open(r.RefreshEnc, r.RefreshKid.String, refreshAAD(r.TenantID, id))
	if err != nil {
		return "", time.Time{}, fmt.Errorf("giải mã refresh token: %w", err)
	}
	s := logging.Secret(plain)
	clear(plain)
	return s, r.AccessExpiresAt.UTC(), nil
}

// refreshPayload: tài khoản và mốc hết hạn access token lúc ghi lệnh (thế hệ token cần làm mới).
type refreshPayload struct {
	AccountID uuid.UUID `json:"accountId"`
	Expires   time.Time `json:"expires"`
}

// runTokenRefresh ghi mỗi tài khoản OA chưa ngắt có access token hết hạn trước now + 6 giờ một lệnh làm mới, khóa
// <id>:<mốc hết hạn> (một lệnh cho mỗi thế hệ token).
func runTokenRefresh(ctx context.Context, d Deps, tx pgx.Tx, now time.Time) (int, error) {
	rows, err := store.New(tx).ListTokenRefreshDue(ctx, new(now.Add(tokenRefreshBefore)))
	if err != nil {
		return 0, fmt.Errorf("đọc token sắp hết hạn: %w", err)
	}
	n := 0
	for _, r := range rows {
		if _, ok := d.Registry.Lookup(r.Channel); !ok {
			continue
		}
		a := ChannelAccount{ID: r.ID, TenantID: r.TenantID}
		exp := r.AccessExpiresAt.UTC()
		if err := enqueueKeyed(ctx, tx, a, TokenRefreshKind, r.ID.String()+":"+exp.Format(time.RFC3339Nano),
			refreshPayload{AccountID: r.ID, Expires: exp}); err != nil {
			return n, err
		}
		n++
	}
	return n, nil
}

// refreshCommand là lệnh command.zalo.refresh_token.
type refreshCommand struct{ d Deps }

func (refreshCommand) Kind() queue.Kind { return accountCommandKind(TokenRefreshKind) }

// AutoRetryNotSent: gửi lại an toàn — refresh token đã bị Zalo dùng thì lần sau bị từ chối và tài khoản thành
// degraded (cần kết nối lại), không có hậu quả kép.
func (refreshCommand) AutoRetryNotSent() bool { return true }

// refreshResult là Outcome.Result: bản mã của cặp token mới (AAD theo việc), hay cờ bỏ qua, từ chối.
type refreshResult struct {
	Sealed   string `json:"sealed,omitempty"`
	Kid      string `json:"kid,omitempty"`
	Skipped  bool   `json:"skipped,omitempty"`
	Rejected bool   `json:"rejected,omitempty"`
}

func jobAAD(tenant uuid.UUID, j queue.Job) fieldcrypt.AAD {
	return fieldcrypt.AAD{TenantID: tenant, Table: aadJobTable, Column: aadJobColumn, RowID: j.ID}
}

// Execute: tài khoản đã ngắt, không còn refresh token hay đã sang thế hệ token khác → done bỏ qua; kênh từ chối (refresh
// hết hạn, đã dùng, app bị gỡ) → done từ chối (OnDone đặt degraded); lỗi mạng, không rõ → not_sent (gọi lại vô hại);
// thành công → done với cặp token mới đã mã hóa.
func (c refreshCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	id, out := accountOf(j)
	if out != nil {
		return *out, nil
	}
	var p refreshPayload
	if err := json.Unmarshal(j.Payload, &p); err != nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	}
	p.AccountID = id
	tenant := *j.TenantID
	var (
		acc     ChannelAccount
		refresh logging.Secret
		exp     time.Time
		skip    bool
	)
	err := tenancy.WithTenant(ctx, c.d.DB, tenant, func(tx pgx.Tx) (err error) {
		skip, refresh = false, ""
		if acc, err = Account(ctx, tx, p.AccountID); err != nil {
			return err
		}
		if acc.Status == StatusDisconnected {
			skip = true
			return nil
		}
		refresh, exp, err = refreshTokenFor(ctx, tx, c.d.Keys, p.AccountID)
		if errors.Is(err, ErrNoRefreshToken) {
			skip = true
			return nil
		}
		return err
	})
	switch {
	case errors.Is(err, ErrAccountNotFound):
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonNoAccount}, nil
	case err != nil:
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonReadFailed}, nil
	case skip || !exp.Equal(p.Expires.UTC()):
		return commands.Outcome{Status: commands.StatusDone, Result: mustJSON(refreshResult{Skipped: true})}, nil
	}
	ad, ok := c.d.Registry.Lookup(acc.Channel)
	conn, isOA := ad.(OAConnector)
	if !ok || !isOA {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonNoConnector}, nil
	}
	t, err := conn.RefreshToken(ctx, refresh)
	refresh = ""
	if err != nil {
		switch ad.ClassifyError(err) {
		case ErrorAuth, ErrorPolicy, ErrorPermanent:
			return commands.Outcome{Status: commands.StatusDone, Result: mustJSON(refreshResult{Rejected: true})}, nil
		default:
			return commands.Outcome{Status: commands.StatusNotSent, Reason: string(ad.ClassifyError(err))}, nil
		}
	}
	plain, err := json.Marshal(sealedTokens{
		Access: string(t.Access), Refresh: string(t.Refresh), AccessExpiresAt: t.AccessExpiresAt, RefreshExpiresAt: t.RefreshExpiresAt,
	})
	if err != nil {
		return commands.Outcome{}, fmt.Errorf("mã hóa cặp token: %w", err)
	}
	ct, kid, err := c.d.Keys.Seal(plain, jobAAD(tenant, j))
	clear(plain)
	if err != nil {
		return commands.Outcome{}, fmt.Errorf("mã hóa cặp token: %w", err)
	}
	return commands.Outcome{Status: commands.StatusDone, Result: mustJSON(refreshResult{
		Sealed: base64.StdEncoding.EncodeToString(ct), Kid: kid,
	})}, nil
}

// sealedTokens là dạng JSON của cặp token trước khi mã hóa vào kết quả lệnh.
type sealedTokens struct {
	Access, Refresh                   string
	AccessExpiresAt, RefreshExpiresAt time.Time
}

// Lookup: lệnh không đổi được gì ngoài việc tiêu refresh token; gọi lại an toàn → not_sent.
func (refreshCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusNotSent, nil
}

// OnDone (tx đổi lệnh sang done): khóa tài khoản; đã ngắt hay bỏ qua → không làm gì; từ chối → degraded token_invalid
// kèm cảnh báo gấp (cần kết nối lại); thành công → giải mã cặp token, ghi vào tài khoản, gỡ degraded do token.
func (c refreshCommand) OnDone(ctx context.Context, j queue.Job, result json.RawMessage, tx pgx.Tx) error {
	var res refreshResult
	if len(result) > 0 {
		if err := json.Unmarshal(result, &res); err != nil {
			return fmt.Errorf("đọc kết quả làm mới token: %w", err)
		}
	}
	if res.Skipped || (res.Sealed == "" && !res.Rejected) {
		return nil
	}
	a, ok, err := lockFor(ctx, tx, j)
	if err != nil || !ok || a.Status == StatusDisconnected {
		return err
	}
	w := Writer{Realtime: c.d.Bus}
	if res.Rejected {
		return w.degradeAuth(ctx, tx, a, ReasonTokenInvalid)
	}
	ct, err := base64.StdEncoding.DecodeString(res.Sealed)
	if err != nil {
		return fmt.Errorf("đọc bản mã cặp token: %w", err)
	}
	plain, err := c.d.Keys.Open(ct, res.Kid, jobAAD(a.TenantID, j))
	if err != nil {
		return fmt.Errorf("giải mã cặp token: %w", err)
	}
	var st sealedTokens
	err = json.Unmarshal(plain, &st)
	clear(plain)
	if err != nil {
		return fmt.Errorf("đọc cặp token: %w", err)
	}
	if err := StoreOATokens(ctx, tx, c.d.Keys, a.ID, OATokens{
		Access: logging.Secret(st.Access), Refresh: logging.Secret(st.Refresh),
		AccessExpiresAt: st.AccessExpiresAt, RefreshExpiresAt: st.RefreshExpiresAt,
	}); err != nil {
		return err
	}
	if a.Status == StatusDegraded && healthOwned(a.StatusReason) {
		if _, err := MarkStatus(ctx, tx, a.ID, StatusActive, ""); err != nil {
			return err
		}
		return w.signal(ctx, tx, a)
	}
	return nil
}
