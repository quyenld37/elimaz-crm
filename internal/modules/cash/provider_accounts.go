package cash

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Tài khoản ngân hàng nhận tiền nối qua nhà cung cấp (plan thanh-toan-truc-tuyen-may-chu, PR TT-3). Đợt này mỗi shop một
// tài khoản mỗi nhà cung cấp. Khóa API, khóa webhook niêm bằng fieldcrypt (AAD gắn tenant, bảng, cột, mã dòng), không bao
// giờ trả ra; khóa và số tài khoản không vào log, audit. Thứ tự khóa: ADR-46 nhóm 1 (tuyến) rồi nhóm 9.

// ProviderSePay là nhà cung cấp duy nhất của đợt này.
const ProviderSePay = "sepay"

// Trạng thái tài khoản nhà cung cấp (CHECK của migration 0899).
const (
	ProviderAccountActive = "active"
	ProviderAccountPaused = "paused"
)

// RouteKindPaymentAccount là loại tuyến của /hooks/<nhà cung cấp>/<route_key> trong platform.tenant_routes.
const RouteKindPaymentAccount = "payment_account"

const (
	providerAccountsTable = "cash.payment_provider_accounts"
	columnAPI             = "api_key_enc"
	columnWebhook         = "webhook_key_enc"
	maxBankText           = 120
	maxProviderKey        = 4096
	routeKeyLen           = 32
)

// Lỗi của tài khoản nhà cung cấp và cài đặt thanh toán; đổi sang HTTP ở internal/httpapi/errors_cash.go.
var (
	// ErrProviderAccountNotFound: không có tài khoản (hay của tenant khác).
	ErrProviderAccountNotFound = errors.New("cash: không có tài khoản nhà cung cấp")
	// ErrProviderAccountExists: shop đã có tài khoản của nhà cung cấp này.
	ErrProviderAccountExists = errors.New("cash: đã có tài khoản của nhà cung cấp này")
	// ErrPaymentConfigInvalid: ô của tài khoản hay cài đặt thanh toán sai luật. Nội dung lỗi chỉ có tên ô.
	ErrPaymentConfigInvalid = errors.New("cash: cấu hình thanh toán không hợp lệ")
	// ErrPaymentConfigConflict: version gửi lên không khớp bản đang lưu.
	ErrPaymentConfigConflict = errors.New("cash: version cấu hình thanh toán không khớp")
	// ErrPaymentAccountNotReady: bật công tắc khi chưa có tài khoản đang dùng, đủ hai khóa.
	ErrPaymentAccountNotReady = errors.New("cash: chưa có tài khoản nhận tiền dùng được")
	// ErrKeysMissing: tiến trình không có FIELD_ENC_KEYS (Deps.Keys nil) mà cần niêm, mở khóa.
	ErrKeysMissing = errors.New("cash: chưa cấu hình khóa mã hóa trường")
)

var (
	bankBinRe       = regexp.MustCompile(`^[0-9]{6}$`)
	accountNumberRe = regexp.MustCompile(`^[0-9]{6,19}$`)
)

// ProviderAccountInput là tài khoản gửi lên để thêm hoặc sửa. AccountNumber mang kiểu Secret để log luôn che.
type ProviderAccountInput struct {
	Provider, BankBin, BankName string
	AccountNumber               logging.Secret
	AccountName, Status         string
}

// ProviderAccount là tài khoản cho màn hình: không bao giờ có khóa, chỉ HasAPIKey, HasWebhookKey.
type ProviderAccount struct {
	ID                          uuid.UUID
	Provider, BankBin, BankName string
	AccountNumber               logging.Secret
	AccountName, Status         string
	HasAPIKey, HasWebhookKey    bool
	WebhookURL                  string // <gốc công khai của /hooks>/hooks/<nhà cung cấp>/<route_key>
	LastCheckAt                 *time.Time
	LastCheckResult             string
	LastWebhookAt               *time.Time
	Version                     int64
}

// ProviderKeys là hai khóa của tài khoản; rỗng khi ghi: giữ khóa đang lưu, khi đọc: chưa có.
type ProviderKeys struct {
	API, Webhook logging.Secret
}

func (in ProviderAccountInput) normalized() ProviderAccountInput {
	in.BankName, in.AccountName = strings.TrimSpace(in.BankName), strings.TrimSpace(in.AccountName)
	return in
}

func (in ProviderAccountInput) validate() error {
	filled := func(s string) bool { n := utf8.RuneCountInString(s); return n >= 1 && n <= maxBankText }
	for _, c := range []struct {
		field string
		ok    bool
	}{
		{"provider", in.Provider == ProviderSePay},
		{"bankBin", bankBinRe.MatchString(in.BankBin)},
		{"bankName", filled(in.BankName)},
		{"accountNumber", accountNumberRe.MatchString(string(in.AccountNumber))},
		{"accountName", filled(in.AccountName)},
		{"status", slices.Contains([]string{ProviderAccountActive, ProviderAccountPaused}, in.Status)},
	} {
		if !c.ok {
			return fmt.Errorf("%w: ô %s", ErrPaymentConfigInvalid, c.field)
		}
	}
	return nil
}

// ChangedFields là tên các ô khác old (cho audit: không ghi giá trị).
func (a ProviderAccount) ChangedFields(old ProviderAccount) []string {
	out := []string{}
	for _, c := range []struct {
		field   string
		changed bool
	}{
		{"provider", a.Provider != old.Provider},
		{"bankBin", a.BankBin != old.BankBin},
		{"bankName", a.BankName != old.BankName},
		{"accountNumber", a.AccountNumber != old.AccountNumber},
		{"accountName", a.AccountName != old.AccountName},
		{"status", a.Status != old.Status},
	} {
		if c.changed {
			out = append(out, c.field)
		}
	}
	return out
}

// ListProviderAccounts trả mọi tài khoản nhà cung cấp của tenant trong tx.
func (s *Service) ListProviderAccounts(ctx context.Context, tx pgx.Tx) ([]ProviderAccount, error) {
	rows, err := store.New(tx).ListProviderAccounts(ctx)
	if err != nil {
		return nil, fmt.Errorf("đọc tài khoản nhà cung cấp: %w", err)
	}
	out := make([]ProviderAccount, 0, len(rows))
	for _, r := range rows {
		out = append(out, s.providerAccountOf(store.GetProviderAccountRow(r)))
	}
	return out, nil
}

// CreateProviderAccount thêm tài khoản (chưa có khóa) của tenantID trong tx của bên gọi, đăng ký tuyến webhook trước tiên
// (ADR-46 nhóm 1). Lỗi: ErrPaymentConfigInvalid, ErrProviderAccountExists. Audit do bên gọi ghi.
func (s *Service) CreateProviderAccount(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, in ProviderAccountInput) (ProviderAccount, error) {
	in = in.normalized()
	if err := in.validate(); err != nil {
		return ProviderAccount{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return ProviderAccount{}, fmt.Errorf("sinh mã tài khoản nhà cung cấp: %w", err)
	}
	routeKey := (rand.Text() + rand.Text())[:routeKeyLen] // mỗi rand.Text 26 ký tự A–Z, 2–7
	if err := tenancy.PutRoute(ctx, tx, RouteKindPaymentAccount, routeKey); err != nil {
		return ProviderAccount{}, fmt.Errorf("ghi tuyến webhook của tài khoản nhà cung cấp: %w", err)
	}
	q := store.New(tx)
	_, err = q.InsertProviderAccount(ctx, store.InsertProviderAccountParams{
		ID: id, TenantID: tenantID, Provider: in.Provider, BankBin: in.BankBin, BankName: in.BankName,
		AccountNumber: string(in.AccountNumber), AccountName: in.AccountName, RouteKey: routeKey, Status: in.Status,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return ProviderAccount{}, ErrProviderAccountExists
	}
	if err != nil {
		return ProviderAccount{}, fmt.Errorf("thêm tài khoản nhà cung cấp: %w", err)
	}
	return s.getProviderAccount(ctx, q, id)
}

// UpdateProviderAccount sửa tài khoản id khi version còn khớp, giữ nguyên hai khóa, bỏ kết quả kiểm cũ; trả bản trước và
// sau. Nhà cung cấp không đổi được. Lỗi: ErrPaymentConfigInvalid, ErrProviderAccountNotFound, ErrPaymentConfigConflict.
func (s *Service) UpdateProviderAccount(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, in ProviderAccountInput,
) (before, after ProviderAccount, err error) {
	in = in.normalized()
	if err := in.validate(); err != nil {
		return ProviderAccount{}, ProviderAccount{}, err
	}
	q := store.New(tx)
	r, err := lockProviderAccount(ctx, q, id, version)
	if err != nil {
		return ProviderAccount{}, ProviderAccount{}, err
	}
	if in.Provider != r.Provider {
		return ProviderAccount{}, ProviderAccount{}, fmt.Errorf("%w: ô provider", ErrPaymentConfigInvalid)
	}
	if err := q.UpdateProviderAccount(ctx, store.UpdateProviderAccountParams{
		BankBin: in.BankBin, BankName: in.BankName, AccountNumber: string(in.AccountNumber), AccountName: in.AccountName,
		Status: in.Status, ID: id,
	}); err != nil {
		return ProviderAccount{}, ProviderAccount{}, fmt.Errorf("sửa tài khoản nhà cung cấp: %w", err)
	}
	after, err = s.getProviderAccount(ctx, q, id)
	return s.providerAccountOf(r), after, err
}

// PutProviderKeys niêm và ghi khóa của tài khoản id khi version còn khớp; khóa rỗng thì giữ khóa đang lưu, bỏ kết quả kiểm
// cũ. Lỗi: ErrPaymentConfigInvalid (rỗng cả hai, quá dài), ErrProviderAccountNotFound, ErrPaymentConfigConflict,
// ErrKeysMissing.
func (s *Service) PutProviderKeys(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, keys ProviderKeys) (ProviderAccount, error) {
	keys.API, keys.Webhook = trimSecret(keys.API), trimSecret(keys.Webhook)
	if keys == (ProviderKeys{}) || len(keys.API) > maxProviderKey || len(keys.Webhook) > maxProviderKey {
		return ProviderAccount{}, fmt.Errorf("%w: khóa", ErrPaymentConfigInvalid)
	}
	q := store.New(tx)
	r, err := lockProviderAccount(ctx, q, id, version)
	if err != nil {
		return ProviderAccount{}, err
	}
	p := store.SetProviderAccountKeysParams{
		ApiKeyEnc: r.ApiKeyEnc, ApiKeyKid: r.ApiKeyKid, WebhookKeyEnc: r.WebhookKeyEnc, WebhookKeyKid: r.WebhookKeyKid, ID: id,
	}
	if keys.API != "" {
		if p.ApiKeyEnc, p.ApiKeyKid, err = s.sealProviderKey(keys.API, r.TenantID, id, columnAPI); err != nil {
			return ProviderAccount{}, err
		}
	}
	if keys.Webhook != "" {
		if p.WebhookKeyEnc, p.WebhookKeyKid, err = s.sealProviderKey(keys.Webhook, r.TenantID, id, columnWebhook); err != nil {
			return ProviderAccount{}, err
		}
	}
	if err := q.SetProviderAccountKeys(ctx, p); err != nil {
		return ProviderAccount{}, fmt.Errorf("ghi khóa của tài khoản nhà cung cấp: %w", err)
	}
	return s.getProviderAccount(ctx, q, id)
}

// ResolveProviderKeys mở hai khóa của tài khoản id, chỉ dùng trong tiến trình (kiểm webhook, gọi nhà cung cấp), không trả
// ra API; khóa chưa có thì rỗng. Lỗi: ErrProviderAccountNotFound, ErrKeysMissing.
func (s *Service) ResolveProviderKeys(ctx context.Context, tx pgx.Tx, id uuid.UUID) (ProviderKeys, error) {
	r, err := providerAccountRow(store.New(tx).GetProviderAccount(ctx, id))
	if err != nil {
		return ProviderKeys{}, err
	}
	api, err := s.openProviderKey(r.ApiKeyEnc, r.ApiKeyKid, r.TenantID, id, columnAPI)
	if err != nil {
		return ProviderKeys{}, err
	}
	hook, err := s.openProviderKey(r.WebhookKeyEnc, r.WebhookKeyKid, r.TenantID, id, columnWebhook)
	if err != nil {
		return ProviderKeys{}, err
	}
	return ProviderKeys{API: api, Webhook: hook}, nil
}

func trimSecret(s logging.Secret) logging.Secret { return logging.Secret(strings.TrimSpace(string(s))) }

func providerKeyAAD(tenantID, rowID uuid.UUID, column string) fieldcrypt.AAD {
	return fieldcrypt.AAD{TenantID: tenantID, Table: providerAccountsTable, Column: column, RowID: rowID}
}

func (s *Service) sealProviderKey(key logging.Secret, tenantID, rowID uuid.UUID, column string) ([]byte, pgtype.Text, error) {
	if s.d.Keys == nil {
		return nil, pgtype.Text{}, ErrKeysMissing
	}
	plain := []byte(key)
	enc, kid, err := s.d.Keys.Seal(plain, providerKeyAAD(tenantID, rowID, column))
	clear(plain)
	if err != nil {
		return nil, pgtype.Text{}, fmt.Errorf("niêm khóa nhà cung cấp: %w", err)
	}
	return enc, pgtype.Text{String: kid, Valid: true}, nil
}

func (s *Service) openProviderKey(enc []byte, kid pgtype.Text, tenantID, rowID uuid.UUID, column string) (logging.Secret, error) {
	if len(enc) == 0 {
		return "", nil
	}
	if s.d.Keys == nil {
		return "", ErrKeysMissing
	}
	plain, err := s.d.Keys.Open(enc, kid.String, providerKeyAAD(tenantID, rowID, column))
	if err != nil {
		return "", fmt.Errorf("mở khóa nhà cung cấp: %w", err)
	}
	defer clear(plain)
	return logging.Secret(plain), nil
}

// providerAccountRow đổi lỗi đọc một dòng: không có dòng → ErrProviderAccountNotFound.
func providerAccountRow(r store.GetProviderAccountRow, err error) (store.GetProviderAccountRow, error) {
	if errors.Is(err, pgx.ErrNoRows) {
		return r, ErrProviderAccountNotFound
	}
	if err != nil {
		return r, fmt.Errorf("đọc tài khoản nhà cung cấp: %w", err)
	}
	return r, nil
}

func (s *Service) getProviderAccount(ctx context.Context, q *store.Queries, id uuid.UUID) (ProviderAccount, error) {
	r, err := providerAccountRow(q.GetProviderAccount(ctx, id))
	if err != nil {
		return ProviderAccount{}, err
	}
	return s.providerAccountOf(r), nil
}

// lockProviderAccount khóa dòng id rồi so version.
func lockProviderAccount(ctx context.Context, q *store.Queries, id uuid.UUID, version int64) (store.GetProviderAccountRow, error) {
	locked, err := q.LockProviderAccount(ctx, id)
	r, err := providerAccountRow(store.GetProviderAccountRow(locked), err)
	if err == nil && r.Version != version {
		err = ErrPaymentConfigConflict
	}
	return r, err
}

// providerAccountOf đổi dòng r sang bản cho màn hình. WebhookURL là địa chỉ tuyệt đối khi có Deps.HooksBaseURL: webhook vào
// qua tên miền riêng của /hooks, khác tên miền của màn hình.
func (s *Service) providerAccountOf(r store.GetProviderAccountRow) ProviderAccount {
	at := func(t pgtype.Timestamptz) *time.Time {
		if !t.Valid {
			return nil
		}
		u := t.Time.UTC()
		return &u
	}
	return ProviderAccount{
		ID: r.ID, Provider: r.Provider, BankBin: r.BankBin, BankName: r.BankName,
		AccountNumber: logging.Secret(r.AccountNumber), AccountName: r.AccountName, Status: r.Status,
		HasAPIKey: len(r.ApiKeyEnc) > 0, HasWebhookKey: len(r.WebhookKeyEnc) > 0,
		WebhookURL:  s.d.HooksBaseURL + "/hooks/" + r.Provider + "/" + r.RouteKey,
		LastCheckAt: at(r.LastCheckAt), LastCheckResult: r.LastCheckResult.String, LastWebhookAt: at(r.LastWebhookAt),
		Version: r.Version,
	}
}
