package web_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/cache"
	"elimaz.com.vn/crm/internal/platform/websites"
)

const sitePath = "/api/v1/web/site"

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
	e.siteBody(e.key, `{"household":false}`)
	e.saveSite(e.staff.Site(t, e.tenant), websites.Settings{Hotline: "1900 1234", RegisteredOn: "2017-04-19", Household: true})
	e.siteBody(e.key, `{"hotline":"1900 1234","registeredOn":"2017-04-19","household":true}`)
	if rec := e.get(e.otherKey, sitePath); rec.Code != http.StatusForbidden {
		t.Fatalf("khóa thiếu web.catalog.read: %d", rec.Code)
	}
}

func TestWebSite_ETag(t *testing.T) {
	t.Parallel()
	e := newEnv(t, nil)
	tag := e.siteBody(e.key, `{"household":false}`).Get("ETag")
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
		e.siteBody(e.key, `{"hotline":"1","household":false}`)
		e.siteBody(otherKey, `{"hotline":"2","household":false}`)
	}
}

// Bộ đệm thật: lưu xong còn bản cũ tới khi vùng site được làm mới (việc webcache làm khi có sự kiện, xem
// TestConsumer_Payloads, TestInvalidator_Mapping), rồi thấy bản mới ngay.
func TestWebSite_RefreshedAfterSave(t *testing.T) {
	t.Parallel()
	_, conn := valkeyCache(t)
	e := newEnv(t, conn)
	e.siteBody(e.key, `{"household":false}`)
	e.saveSite(e.staff.Site(t, e.tenant), websites.Settings{Hotline: "1900 1234"})
	e.siteBody(e.key, `{"household":false}`)
	if err := e.rc.BumpSpace(t.Context(), e.tenant, cache.SpaceSite); err != nil {
		t.Fatal(err)
	}
	e.siteBody(e.key, `{"hotline":"1900 1234","household":false}`)
}
