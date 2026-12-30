package cash_test

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

const (
	payAPIKey     = "khoa-api-cua-sepay"
	payWebhookKey = "khoa-webhook-cua-sepay"
	payAccountNo  = "0123456789012"
)

// payConfEnv: database thử, hai tenant, cash.Service có khóa mã hóa k1.
type payConfEnv struct {
	t     *testing.T
	staff *testkit.Staff
	a, b  uuid.UUID
	svc   *cash.Service
}

func newPayConfEnv(t *testing.T) *payConfEnv {
	t.Helper()
	keys, err := fieldcrypt.ParseKeyring("k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
	if err != nil {
		t.Fatal(err)
	}
	s := testkit.OpenStaff(t)
	return &payConfEnv{t: t, staff: s, a: s.Tenant(t, "A"), b: s.Tenant(t, "B"), svc: cash.New(cash.Deps{DB: s.App, Keys: keys}).Service}
}

// as chạy fn bằng crm_app trong tenant (RLS thật).
func (e *payConfEnv) as(tenant uuid.UUID, fn func(tx pgx.Tx) error) error {
	return tenancy.WithTenant(e.t.Context(), e.staff.App, tenant, fn) //nolint:wrapcheck // test
}

func (e *payConfEnv) mustAs(tenant uuid.UUID, fn func(tx pgx.Tx) error) {
	e.t.Helper()
	if err := e.as(tenant, fn); err != nil {
		e.t.Fatal(err)
	}
}

func payInput() cash.ProviderAccountInput {
	return cash.ProviderAccountInput{
		Provider: cash.ProviderSePay, BankBin: "970422", BankName: "MB", AccountNumber: payAccountNo,
		AccountName: "HKD ELIMAZ", Status: cash.ProviderAccountActive,
	}
}

func (e *payConfEnv) create(tenant uuid.UUID) cash.ProviderAccount {
	e.t.Helper()
	var out cash.ProviderAccount
	e.mustAs(tenant, func(tx pgx.Tx) (err error) {
		out, err = e.svc.CreateProviderAccount(e.t.Context(), tx, tenant, payInput())
		return err //nolint:wrapcheck // test
	})
	return out
}

func (e *payConfEnv) putKeys(id uuid.UUID, version int64, keys cash.ProviderKeys) cash.ProviderAccount {
	e.t.Helper()
	var out cash.ProviderAccount
	e.mustAs(e.a, func(tx pgx.Tx) (err error) {
		out, err = e.svc.PutProviderKeys(e.t.Context(), tx, id, version, keys)
		return err //nolint:wrapcheck // test
	})
	return out
}

// update sửa tài khoản id của tenant A, trả bản trước và sau.
func (e *payConfEnv) update(id uuid.UUID, version int64, in cash.ProviderAccountInput) (before, after cash.ProviderAccount, err error) {
	err = e.as(e.a, func(tx pgx.Tx) (err error) {
		before, after, err = e.svc.UpdateProviderAccount(e.t.Context(), tx, id, version, in)
		return err //nolint:wrapcheck // test
	})
	return before, after, err
}

func (e *payConfEnv) resolve(tenant, id uuid.UUID) (out cash.ProviderKeys, err error) {
	err = e.as(tenant, func(tx pgx.Tx) (err error) {
		out, err = e.svc.ResolveProviderKeys(e.t.Context(), tx, id)
		return err //nolint:wrapcheck // test
	})
	return out, err
}

func (e *payConfEnv) list(tenant uuid.UUID) []cash.ProviderAccount {
	e.t.Helper()
	var out []cash.ProviderAccount
	e.mustAs(tenant, func(tx pgx.Tx) (err error) {
		out, err = e.svc.ListProviderAccounts(e.t.Context(), tx)
		return err //nolint:wrapcheck // test
	})
	return out
}

// Đọc lại chỉ có dấu đã có khóa; giá trị trả ra không chứa khóa, và ghi log cả bản ghi thì khóa, số tài khoản đều bị che.
func TestProviderAccount_NeverReturnsSecret(t *testing.T) {
	t.Parallel()
	e := newPayConfEnv(t)
	created := e.create(e.a)
	if created.HasAPIKey || created.HasWebhookKey || created.Version != 1 {
		t.Fatalf("vừa thêm: %+v", created)
	}
	keys := cash.ProviderKeys{API: payAPIKey, Webhook: payWebhookKey}
	saved := e.putKeys(created.ID, 1, keys)
	list := e.list(e.a)
	if !saved.HasAPIKey || !saved.HasWebhookKey || saved.Version != 2 || len(list) != 1 || list[0].ID != saved.ID {
		t.Fatalf("sau khi ghi khóa: %+v, danh sách %d dòng", saved, len(list))
	}
	if text := fmt.Sprintf("%+v %+v", saved, list); strings.Contains(text, payAPIKey) || strings.Contains(text, payWebhookKey) {
		t.Error("tài khoản trả ra có khóa")
	}
	log, buf := testkit.CaptureLog(t)
	log.Info("thu", "account", saved, "input", payInput(), "keys", keys)
	for _, secret := range []string{payAPIKey, payWebhookKey, payAccountNo} {
		if strings.Contains(buf.String(), secret) {
			t.Errorf("log có khóa hoặc số tài khoản: %s", buf)
		}
	}
	var stored int
	e.mustAs(e.a, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT count(*) FROM cash.payment_provider_accounts
			WHERE position(convert_to($1, 'UTF8') IN api_key_enc) > 0 OR position(convert_to($2, 'UTF8') IN webhook_key_enc) > 0`,
			payAPIKey, payWebhookKey).Scan(&stored)
	})
	if stored != 0 {
		t.Error("khóa lưu dạng chữ thường")
	}
}

// Niêm rồi mở ra đúng khóa; ghi một khóa giữ khóa kia; bản mã đổi chỗ sang cột khác thì không mở được (AAD gắn cột).
func TestProviderAccount_SealRoundTrip(t *testing.T) {
	t.Parallel()
	e := newPayConfEnv(t)
	acc := e.create(e.a)
	if got, err := e.resolve(e.a, acc.ID); err != nil || got != (cash.ProviderKeys{}) {
		t.Fatalf("chưa có khóa: %v", err)
	}
	e.putKeys(acc.ID, 1, cash.ProviderKeys{API: " " + payAPIKey + "\n", Webhook: payWebhookKey})
	if got, err := e.resolve(e.a, acc.ID); err != nil || got.API != payAPIKey || got.Webhook != payWebhookKey {
		t.Fatalf("mở lại sai: %v", err)
	}
	e.putKeys(acc.ID, 2, cash.ProviderKeys{API: "khoa-api-moi"})
	if got, err := e.resolve(e.a, acc.ID); err != nil || got.API != "khoa-api-moi" || got.Webhook != payWebhookKey {
		t.Fatalf("đổi một khóa: %v", err)
	}
	for name, keys := range map[string]cash.ProviderKeys{
		"rỗng cả hai": {}, "quá dài": {API: logging.Secret(strings.Repeat("a", 4097))},
	} {
		if err := e.as(e.a, func(tx pgx.Tx) error {
			_, err := e.svc.PutProviderKeys(t.Context(), tx, acc.ID, 3, keys)
			return err //nolint:wrapcheck // test
		}); !errors.Is(err, cash.ErrPaymentConfigInvalid) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if err := e.as(e.a, func(tx pgx.Tx) error {
		_, err := cash.New(cash.Deps{}).Service.PutProviderKeys(t.Context(), tx, acc.ID, 3, cash.ProviderKeys{API: "x"})
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, cash.ErrKeysMissing) {
		t.Errorf("thiếu khóa mã hóa: %v", err)
	}
	e.mustAs(e.a, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE cash.payment_provider_accounts
			SET api_key_enc = webhook_key_enc, api_key_kid = webhook_key_kid`)
		return err //nolint:wrapcheck // test
	})
	if _, err := e.resolve(e.a, acc.ID); err == nil {
		t.Error("bản mã của cột khác vẫn mở được")
	}
}

// Tài khoản thứ hai của cùng nhà cung cấp bị từ chối; tuyến webhook 32 ký tự đăng ký đúng tenant; sửa theo version, bỏ kết quả
// kiểm cũ và giữ khóa; ô sai luật bị từ chối.
func TestProviderAccount_OneProviderPerTenant(t *testing.T) {
	t.Parallel()
	e := newPayConfEnv(t)
	ctx := t.Context()
	acc := e.create(e.a)
	if err := e.as(e.a, func(tx pgx.Tx) error {
		_, err := e.svc.CreateProviderAccount(ctx, tx, e.a, payInput())
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, cash.ErrProviderAccountExists) {
		t.Fatalf("thêm lần hai: %v", err)
	}
	routeKey, ok := strings.CutPrefix(acc.WebhookURL, "/hooks/sepay/")
	if tenant, found, err := tenancy.Resolve(ctx, e.staff.App, cash.RouteKindPaymentAccount, routeKey); !ok || len(routeKey) != 32 ||
		err != nil || !found || tenant != e.a {
		t.Errorf("tuyến %q: %v %v %v", acc.WebhookURL, tenant, found, err)
	}

	e.putKeys(acc.ID, 1, cash.ProviderKeys{API: payAPIKey, Webhook: payWebhookKey})
	e.mustAs(e.a, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `UPDATE cash.payment_provider_accounts SET last_check_at = now(), last_check_result = 'ok'`)
		return err //nolint:wrapcheck // test
	})
	next := payInput()
	next.AccountNumber, next.Status = "999988887777", cash.ProviderAccountPaused
	before, after, err := e.update(acc.ID, 2, next)
	if err != nil || after.AccountNumber != next.AccountNumber || after.Status != cash.ProviderAccountPaused || after.Version != 3 ||
		!after.HasAPIKey || !after.HasWebhookKey || after.LastCheckAt != nil || after.LastCheckResult != "" ||
		before.LastCheckResult != "ok" || after.WebhookURL != acc.WebhookURL {
		t.Fatalf("sửa: %v, version %d", err, after.Version)
	}
	if got := after.ChangedFields(before); !slices.Equal(got, []string{"accountNumber", "status"}) {
		t.Errorf("ô đã đổi: %v", got)
	}
	if _, _, err := e.update(acc.ID, 2, payInput()); !errors.Is(err, cash.ErrPaymentConfigConflict) {
		t.Errorf("version cũ: %v", err)
	}
	for field, edit := range map[string]func(*cash.ProviderAccountInput){
		"provider":      func(in *cash.ProviderAccountInput) { in.Provider = "casso" },
		"bankBin":       func(in *cash.ProviderAccountInput) { in.BankBin = "97042" },
		"bankName":      func(in *cash.ProviderAccountInput) { in.BankName = " " },
		"accountNumber": func(in *cash.ProviderAccountInput) { in.AccountNumber = "12345A7" },
		"accountName":   func(in *cash.ProviderAccountInput) { in.AccountName = "" },
		"status":        func(in *cash.ProviderAccountInput) { in.Status = "revoked" },
	} {
		bad := payInput()
		edit(&bad)
		if _, _, err := e.update(acc.ID, 3, bad); !errors.Is(err, cash.ErrPaymentConfigInvalid) || !strings.HasSuffix(err.Error(), "ô "+field) {
			t.Errorf("ô %s sai: %v", field, err)
		}
	}
}

// Tenant khác không thấy, không sửa, không mở được khóa; và có tài khoản SePay riêng của mình.
func TestProviderAccount_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newPayConfEnv(t)
	acc := e.create(e.a)
	e.putKeys(acc.ID, 1, cash.ProviderKeys{API: payAPIKey, Webhook: payWebhookKey})
	if got := e.list(e.b); len(got) != 0 {
		t.Errorf("tenant B thấy %d tài khoản của A", len(got))
	}
	if _, err := e.resolve(e.b, acc.ID); !errors.Is(err, cash.ErrProviderAccountNotFound) {
		t.Errorf("tenant B mở khóa của A: %v", err)
	}
	for name, change := range map[string]func(tx pgx.Tx) error{
		"sửa": func(tx pgx.Tx) error {
			_, _, err := e.svc.UpdateProviderAccount(t.Context(), tx, acc.ID, 2, payInput())
			return err //nolint:wrapcheck // test
		},
		"ghi khóa": func(tx pgx.Tx) error {
			_, err := e.svc.PutProviderKeys(t.Context(), tx, acc.ID, 2, cash.ProviderKeys{API: "x"})
			return err //nolint:wrapcheck // test
		},
	} {
		if err := e.as(e.b, change); !errors.Is(err, cash.ErrProviderAccountNotFound) {
			t.Errorf("tenant B %s tài khoản của A: %v", name, err)
		}
	}
	if err := e.putSettings(e.b, 0, cash.PaySettings{WebCheckoutEnabled: true, ExpiresMinutes: 30}); !errors.Is(err, cash.ErrPaymentAccountNotReady) {
		t.Errorf("tenant B bật bằng tài khoản của A: %v", err)
	}
	if own := e.create(e.b); own.ID == acc.ID || own.WebhookURL == acc.WebhookURL {
		t.Error("tài khoản của B trùng của A")
	}
}
