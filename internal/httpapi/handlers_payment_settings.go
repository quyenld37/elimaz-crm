package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Cài đặt thanh toán trực tuyến và tài khoản nhà cung cấp (docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md, PR TT-3).
// Mọi route cần payment.settings.manage. Khóa chỉ đi vào, không bao giờ đi ra; audit chỉ ghi tên ô đổi, không ghi khóa,
// số tài khoản.

const (
	entityPaymentAccount = "cash.payment_account"
	// opPutPaymentAccountKeys: thân có khóa, mã băm thân lưu cùng khóa chống trùng được bọc HMAC (requestHash).
	opPutPaymentAccountKeys = "putPaymentAccountCredentials"
)

// GetPaymentSettings (GET /api/v1/settings/payment): chưa lưu → mặc định, version 0.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetPaymentSettings(ctx context.Context) (gen.GetPaymentSettingsRes, error) {
	var out *gen.PaymentSettings
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		p, version, err := cash.GetPaySettings(ctx, tx)
		out = paymentSettingsOut(p, version)
		return err //nolint:wrapcheck // cash đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc cài đặt thanh toán: %w", err)
	}
	return out, nil
}

// PutPaymentSettings (PUT /api/v1/settings/payment): bật công tắc khi chưa có tài khoản dùng được → 409
// payment_account_not_ready.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutPaymentSettings(ctx context.Context, req *gen.PutPaymentSettingsRequest, _ gen.PutPaymentSettingsParams) (gen.PutPaymentSettingsRes, error) {
	next := cash.PaySettings{
		WebCheckoutEnabled: req.WebCheckoutEnabled, OrderLinkEnabled: req.OrderLinkEnabled, ExpiresMinutes: req.ExpiresMinutes,
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isCashRefusal, "ghi cài đặt thanh toán",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			before, err := cash.PutPaySettings(ctx, tx, req.Version, next, u.UserID)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của cash
			}
			return paymentSettingsOut(next, req.Version+1),
				h.audit(ctx, tx, u, "cash.payment_settings.update", "cash.payment_settings", u.TenantID,
					map[string]any{"version": req.Version},
					map[string]any{"version": req.Version + 1, "changed": next.ChangedFields(before)})
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.PaymentSettings), nil //nolint:forcetypeassert // fn trên trả *gen.PaymentSettings
}

// ListPaymentAccounts (GET /api/v1/payment-accounts): tài khoản nhận tiền, không có khóa.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListPaymentAccounts(ctx context.Context) (gen.ListPaymentAccountsRes, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	out := &gen.PaymentAccountList{}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		accounts, err := h.d.Cash.ListProviderAccounts(ctx, tx)
		out.Items = make([]gen.PaymentAccount, 0, len(accounts))
		for _, a := range accounts {
			out.Items = append(out.Items, *paymentAccountOut(a))
		}
		return err //nolint:wrapcheck // cash đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc tài khoản nhận tiền: %w", err)
	}
	return out, nil
}

// CreatePaymentAccount (POST /api/v1/payment-accounts): shop đã có tài khoản của nhà cung cấp → 409 already_exists.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreatePaymentAccount(ctx context.Context, req *gen.CreatePaymentAccountRequest, _ gen.CreatePaymentAccountParams) (gen.CreatePaymentAccountRes, error) {
	in := paymentAccountIn(string(req.Provider), req.BankBin, req.BankName, req.AccountNumber, req.AccountName, string(req.Status))
	return h.writePaymentAccount(ctx, http.StatusCreated, "create",
		func(tx pgx.Tx, u identity.AuthUser) (cash.ProviderAccount, []string, error) {
			a, err := h.d.Cash.CreateProviderAccount(ctx, tx, u.TenantID, in)
			return a, a.ChangedFields(cash.ProviderAccount{}), err //nolint:wrapcheck // sentinel của cash
		})
}

// UpdatePaymentAccount (PUT /api/v1/payment-accounts/{id}): sửa khi version khớp; khóa giữ nguyên.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdatePaymentAccount(ctx context.Context, req *gen.UpdatePaymentAccountRequest, params gen.UpdatePaymentAccountParams) (gen.UpdatePaymentAccountRes, error) {
	in := paymentAccountIn(string(req.Provider), req.BankBin, req.BankName, req.AccountNumber, req.AccountName, string(req.Status))
	return h.writePaymentAccount(ctx, http.StatusOK, "update",
		func(tx pgx.Tx, _ identity.AuthUser) (cash.ProviderAccount, []string, error) {
			before, after, err := h.d.Cash.UpdateProviderAccount(ctx, tx, params.ID, req.Version, in)
			return after, after.ChangedFields(before), err //nolint:wrapcheck // sentinel của cash
		})
}

// PutPaymentAccountCredentials (PUT /api/v1/payment-accounts/{id}/credentials): khóa vắng hoặc rỗng thì giữ khóa cũ.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutPaymentAccountCredentials(ctx context.Context, req *gen.PutPaymentAccountCredentialsRequest, params gen.PutPaymentAccountCredentialsParams) (gen.PutPaymentAccountCredentialsRes, error) {
	keys := cash.ProviderKeys{API: logging.Secret(req.ApiKey.Or("")), Webhook: logging.Secret(req.WebhookKey.Or(""))}
	changed := []string{}
	if keys.API != "" {
		changed = append(changed, "apiKey")
	}
	if keys.Webhook != "" {
		changed = append(changed, "webhookKey")
	}
	return h.writePaymentAccount(ctx, http.StatusOK, "credentials",
		func(tx pgx.Tx, _ identity.AuthUser) (cash.ProviderAccount, []string, error) {
			a, err := h.d.Cash.PutProviderKeys(ctx, tx, params.ID, req.Version, keys)
			return a, changed, err //nolint:wrapcheck // sentinel của cash
		})
}

// writePaymentAccount chạy change trong transaction của người gọi, ghi audit cash.payment_account.<action> với tên các ô
// change báo đã đổi, trả tài khoản sau khi ghi.
func (h *handler) writePaymentAccount(ctx context.Context, status int, action string,
	change func(tx pgx.Tx, u identity.AuthUser) (cash.ProviderAccount, []string, error),
) (*gen.PaymentAccount, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	out, err := h.refusableWrite(ctx, status, isCashRefusal, "lưu tài khoản nhận tiền",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			a, changed, err := change(tx, u)
			if err != nil {
				return nil, err
			}
			return paymentAccountOut(a), h.audit(ctx, tx, u, "cash.payment_account."+action, entityPaymentAccount, a.ID, nil,
				map[string]any{"version": a.Version, "changed": changed})
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.PaymentAccount), nil //nolint:forcetypeassert // fn trên trả *gen.PaymentAccount
}

func paymentAccountIn(provider, bankBin, bankName, number, name, status string) cash.ProviderAccountInput {
	return cash.ProviderAccountInput{
		Provider: provider, BankBin: bankBin, BankName: bankName, AccountNumber: logging.Secret(number), AccountName: name,
		Status: status,
	}
}

func paymentSettingsOut(p cash.PaySettings, version int64) *gen.PaymentSettings {
	return &gen.PaymentSettings{
		WebCheckoutEnabled: p.WebCheckoutEnabled, OrderLinkEnabled: p.OrderLinkEnabled, ExpiresMinutes: p.ExpiresMinutes,
		Version: version,
	}
}

func paymentAccountOut(a cash.ProviderAccount) *gen.PaymentAccount {
	at := func(t *time.Time) gen.OptDateTime {
		if t == nil {
			return gen.OptDateTime{}
		}
		return gen.NewOptDateTime(*t)
	}
	return &gen.PaymentAccount{
		ID: a.ID, Provider: gen.PaymentAccountProvider(a.Provider), BankBin: a.BankBin, BankName: a.BankName,
		AccountNumber: string(a.AccountNumber), AccountName: a.AccountName, Status: gen.PaymentAccountStatus(a.Status),
		HasApiKey: a.HasAPIKey, HasWebhookKey: a.HasWebhookKey, WebhookUrl: a.WebhookURL,
		LastCheckAt: at(a.LastCheckAt), LastCheckResult: gen.OptString{Value: a.LastCheckResult, Set: a.LastCheckResult != ""},
		LastWebhookAt: at(a.LastWebhookAt), Version: a.Version,
	}
}
