package cash_test

import (
	"errors"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
)

func (e *payConfEnv) putSettings(tenant uuid.UUID, version int64, next cash.PaySettings) error {
	return e.as(tenant, func(tx pgx.Tx) error {
		_, err := cash.PutPaySettings(e.t.Context(), tx, version, next, uuid.Nil)
		return err //nolint:wrapcheck // test
	})
}

// wantSettings đòi cài đặt đang lưu của tenant A và phần website thấy.
func (e *payConfEnv) wantSettings(version int64, want cash.PaySettings, webOn bool) {
	e.t.Helper()
	e.mustAs(e.a, func(tx pgx.Tx) error {
		got, v, err := cash.GetPaySettings(e.t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if got != want || v != version {
			e.t.Errorf("cài đặt: %+v version %d, muốn %+v version %d", got, v, want, version)
		}
		web, err := cash.GetWebPayment(e.t.Context(), tx)
		if web != (cash.WebPayment{BankQREnabled: webOn, ExpiresMinutes: want.ExpiresMinutes}) {
			e.t.Errorf("website thấy %+v, muốn bật = %v", web, webOn)
		}
		return err //nolint:wrapcheck // test
	})
}

func TestPaySettings_Defaults(t *testing.T) {
	t.Parallel()
	newPayConfEnv(t).wantSettings(0, cash.PaySettings{ExpiresMinutes: 30}, false)
}

// Bật công tắc nào cũng đòi tài khoản đang dùng, đủ hai khóa. Đang bật mà tài khoản tạm dừng: website thôi hiện QR, vẫn đổi
// được hạn, tắt được, nhưng tắt rồi thì không bật lại được.
func TestPaySettings_EnableNeedsAccount(t *testing.T) {
	t.Parallel()
	e := newPayConfEnv(t)
	web := cash.PaySettings{WebCheckoutEnabled: true, ExpiresMinutes: 30}
	link := cash.PaySettings{OrderLinkEnabled: true, ExpiresMinutes: 30}
	refused := func(when string, version int64, next cash.PaySettings) {
		t.Helper()
		if err := e.putSettings(e.a, version, next); !errors.Is(err, cash.ErrPaymentAccountNotReady) {
			t.Errorf("%s: %v", when, err)
		}
	}
	put := func(version int64, next cash.PaySettings) {
		t.Helper()
		if err := e.putSettings(e.a, version, next); err != nil {
			t.Fatalf("ghi %+v: %v", next, err)
		}
	}
	refused("chưa có tài khoản, web", 0, web)
	refused("chưa có tài khoản, link", 0, link)
	acc := e.create(e.a)
	refused("chưa có khóa", 0, web)
	e.putKeys(acc.ID, 1, cash.ProviderKeys{API: payAPIKey})
	refused("thiếu khóa webhook", 0, web)
	e.putKeys(acc.ID, 2, cash.ProviderKeys{Webhook: payWebhookKey})
	put(0, web)
	e.wantSettings(1, web, true)

	paused := payInput()
	paused.Status = cash.ProviderAccountPaused
	e.mustAs(e.a, func(tx pgx.Tx) error {
		_, _, err := e.svc.UpdateProviderAccount(t.Context(), tx, acc.ID, 3, paused)
		return err //nolint:wrapcheck // test
	})
	e.wantSettings(1, web, false)
	both := web
	both.OrderLinkEnabled = true
	refused("tài khoản tạm dừng, bật thêm link", 1, both)
	longer := web
	longer.ExpiresMinutes = 60
	put(1, longer)
	put(2, cash.PaySettings{ExpiresMinutes: 60})
	refused("tạm dừng, bật lại", 3, longer)
}

func TestPaySettings_ExpiryRange(t *testing.T) {
	t.Parallel()
	e := newPayConfEnv(t)
	for _, minutes := range []int{-1, 0, 9, 121} {
		if err := e.putSettings(e.a, 0, cash.PaySettings{ExpiresMinutes: minutes}); !errors.Is(err, cash.ErrPaymentConfigInvalid) {
			t.Errorf("hạn %d phút: %v", minutes, err)
		}
	}
	for version, minutes := range []int{10, 120} {
		if err := e.putSettings(e.a, int64(version), cash.PaySettings{ExpiresMinutes: minutes}); err != nil {
			t.Errorf("hạn %d phút: %v", minutes, err)
		}
	}
	e.wantSettings(2, cash.PaySettings{ExpiresMinutes: 120}, false)
}

func TestPaySettings_Conflict(t *testing.T) {
	t.Parallel()
	e := newPayConfEnv(t)
	first := cash.PaySettings{ExpiresMinutes: 45}
	if err := e.putSettings(e.a, 0, first); err != nil {
		t.Fatal(err)
	}
	for _, version := range []int64{0, 2} {
		if err := e.putSettings(e.a, version, cash.PaySettings{ExpiresMinutes: 60}); !errors.Is(err, cash.ErrPaymentConfigConflict) {
			t.Errorf("version %d: %v", version, err)
		}
	}
	e.wantSettings(1, first, false)
	all := cash.PaySettings{WebCheckoutEnabled: true, OrderLinkEnabled: true, ExpiresMinutes: 60}
	if got := all.ChangedFields(first); !slices.Equal(got, []string{"webCheckoutEnabled", "orderLinkEnabled", "expiresMinutes"}) ||
		len(first.ChangedFields(first)) != 0 {
		t.Errorf("ô đã đổi: %v", got)
	}
}
