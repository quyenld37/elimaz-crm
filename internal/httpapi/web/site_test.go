package web_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/cache"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/websites"
)

const (
	sitePath = "/api/v1/web/site"
	// payOff là khối payment khi shop chưa lưu cài đặt thanh toán.
	payOff = `,"payment":{"bankQrEnabled":false,"expiresMinutes":30}`
)

func (e *env) saveSite(site uuid.UUID, in websites.Settings) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		_, _, err := websites.SaveSettings(e.t.Context(), tx, site, in, e.tenant, e.owner.UserID, time.Now())
		return err //nolint:wrapcheck // test
	})
}

// siteBody đọc cài đặt bằng khóa key, đòi 200 và đúng thân want.
func (e *env) siteBody(key, want string) http.Header {
	e.t.Helper()
	rec := e.get(key, sitePath)
	if got := strings.TrimSpace(rec.Body.String()); rec.Code != http.StatusOK || got != want {
		e.t.Fatalf("cài đặt website: %d %s, mong %s", rec.Code, got, want)
	}
	return rec.Header()
}

// Ô chưa nhập không có trong câu trả lời, cả khi chưa lưu lần nào; không lộ version. Khóa thiếu quyền → 403.
func TestWebSite_EmptyFieldsOmitted(t *testing.T) {
	t.Parallel()
	e := newEnv(t, nil)
	e.siteBody(e.key, `{"household":false`+payOff+`}`)
	e.saveSite(e.staff.Site(t, e.tenant), websites.Settings{Hotline: "1900 1234", RegisteredOn: "2017-04-19", Household: true})
	e.siteBody(e.key, `{"hotline":"1900 1234","registeredOn":"2017-04-19","household":true`+payOff+`}`)
	if rec := e.get(e.otherKey, sitePath); rec.Code != http.StatusForbidden {
		t.Fatalf("khóa thiếu web.catalog.read: %d", rec.Code)
	}
}

func TestWebSite_ETag(t *testing.T) {
	t.Parallel()
	e := newEnv(t, nil)
	tag := e.siteBody(e.key, `{"household":false`+payOff+`}`).Get("ETag")
	if rec := e.get(e.key, sitePath, "If-None-Match", tag); tag == "" || rec.Code != http.StatusNotModified || rec.Body.Len() != 0 {
		t.Fatalf("If-None-Match khớp: ETag %q, %d %q", tag, rec.Code, rec.Body)
	}
	e.saveSite(e.staff.Site(t, e.tenant), websites.Settings{Hotline: "1900 1234"})
	if rec := e.get(e.key, sitePath, "If-None-Match", tag); rec.Code != http.StatusOK || rec.Header().Get("ETag") == tag {
		t.Fatalf("đã đổi mà vẫn khớp ETag cũ: %d", rec.Code)
	}
}

// Bộ đệm thật: mỗi khóa đọc đúng website của mình, không lấy bản đệm của website kia.
func TestWebSite_OwnSiteOnly(t *testing.T) {
	t.Parallel()
	_, conn := valkeyCache(t)
	e := newEnv(t, conn)
	other := e.staff.AddSite(t, e.tenant, "phu")
	e.saveSite(e.staff.Site(t, e.tenant), websites.Settings{Hotline: "1"})
	e.saveSite(other, websites.Settings{Hotline: "2"})
	otherKey := e.serviceKeyAt(other, "web.catalog.read")
	for range 2 {
		e.siteBody(e.key, `{"hotline":"1","household":false`+payOff+`}`)
		e.siteBody(otherKey, `{"hotline":"2","household":false`+payOff+`}`)
	}
}

// Bộ đệm thật: lưu xong còn bản cũ tới khi vùng site được làm mới (việc webcache làm khi có sự kiện, xem
// TestConsumer_Payloads, TestInvalidator_Mapping), rồi thấy bản mới ngay.
func TestWebSite_RefreshedAfterSave(t *testing.T) {
	t.Parallel()
	_, conn := valkeyCache(t)
	e := newEnv(t, conn)
	e.siteBody(e.key, `{"household":false`+payOff+`}`)
	e.saveSite(e.staff.Site(t, e.tenant), websites.Settings{Hotline: "1900 1234"})
	e.siteBody(e.key, `{"household":false`+payOff+`}`)
	if err := e.rc.BumpSpace(t.Context(), e.tenant, cache.SpaceSite); err != nil {
		t.Fatal(err)
	}
	e.siteBody(e.key, `{"hotline":"1900 1234","household":false`+payOff+`}`)
}

// Khối payment: tắt khi chưa lưu; bật công tắc mà tài khoản dùng được thì bật kèm hạn; tạm dừng tài khoản thì tắt.
func TestWebSite_PaymentBlock(t *testing.T) {
	t.Parallel()
	e := newEnv(t, nil)
	e.siteBody(e.key, `{"household":false`+payOff+`}`)
	ring, err := fieldcrypt.ParseKeyring("k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
	if err != nil {
		t.Fatal(err)
	}
	svc := cash.New(cash.Deps{Keys: ring}).Service
	in := cash.ProviderAccountInput{
		Provider: cash.ProviderSePay, BankBin: "970422", BankName: "MB", AccountNumber: "0123456789", AccountName: "HKD ELIMAZ",
		Status: cash.ProviderAccountActive,
	}
	var acc cash.ProviderAccount
	e.app(func(tx pgx.Tx) (err error) {
		if acc, err = svc.CreateProviderAccount(t.Context(), tx, e.tenant, in); err != nil {
			return err //nolint:wrapcheck // test
		}
		if acc, err = svc.PutProviderKeys(t.Context(), tx, acc.ID, acc.Version, cash.ProviderKeys{API: "a", Webhook: "w"}); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = cash.PutPaySettings(t.Context(), tx, 0, cash.PaySettings{WebCheckoutEnabled: true, ExpiresMinutes: 45}, uuid.Nil)
		return err //nolint:wrapcheck // test
	})
	e.siteBody(e.key, `{"household":false,"payment":{"bankQrEnabled":true,"expiresMinutes":45}}`)
	in.Status = cash.ProviderAccountPaused
	e.app(func(tx pgx.Tx) error {
		_, _, err := svc.UpdateProviderAccount(t.Context(), tx, acc.ID, acc.Version, in)
		return err //nolint:wrapcheck // test
	})
	e.siteBody(e.key, `{"household":false,"payment":{"bankQrEnabled":false,"expiresMinutes":45}}`)
}
