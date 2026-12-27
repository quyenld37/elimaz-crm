package httpapi

import (
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
)

const emptySettings = `"hotline":"","email":"","supportHours":"","zaloUrl":"","facebookUrl":"","instagramUrl":"","tiktokUrl":"",` +
	`"household":false,"businessName":"","taxCode":"","registeredOn":"","registeredAt":"","address":"","representative":"","moitUrl":""`

// Đọc, lưu cài đặt website qua HTTP: chưa lưu → version 0; lưu → version 1, một sự kiện, một audit chỉ có tên ô; ô sai →
// 422 invalid_input kèm websiteField; version cũ → 409; thiếu website.manage → 403; website lạ → 404.
func TestWebsiteSettingsAPI(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	e.staff.Grant(t, e.tenant, e.ids[staffA], []string{"website.manage"}, "all", "")
	site := e.staff.Site(t, e.tenant)
	path := "/api/v1/websites/" + site.String() + "/settings"
	put := func(body string) (int, string) {
		rec := e.do(http.MethodPut, path, staffA, uuid.NewString(), body)
		return rec.Code, rec.Body.String()
	}
	body := func(version, from, to string) string {
		return `{` + strings.Replace(emptySettings, from, to, 1) + `,"version":` + version + `}`
	}
	if rec := e.do(http.MethodGet, path, staffA, "", ""); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"version":0`) {
		t.Fatalf("chưa lưu: %d %s", rec.Code, rec.Body)
	}
	if code, raw := put(body("0", `"hotline":""`, `"hotline":" 1900 1234 "`)); code != http.StatusOK ||
		!strings.Contains(raw, `"hotline":"1900 1234"`) || !strings.Contains(raw, `"version":1`) {
		t.Fatalf("lưu: %d %s", code, raw)
	}
	if code, raw := put(body("1", `"moitUrl":""`, `"moitUrl":"https://elimaz.test"`)); code != http.StatusUnprocessableEntity ||
		!strings.Contains(raw, `"invalid_input"`) || !strings.Contains(raw, `"websiteField":"moitUrl"`) {
		t.Fatalf("link Bộ Công Thương sai: %d %s", code, raw)
	}
	if code, raw := put(body("0", "", "")); code != http.StatusConflict || !strings.Contains(raw, codeVersionConflict) {
		t.Fatalf("version cũ: %d %s", code, raw)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM platform.domain_events WHERE seq = 1
		AND topic = 'platform.website_settings.changed' AND aggregate_id = $1`, site.String()); n != 1 {
		t.Errorf("sự kiện: %d, mong 1", n)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'website.settings.save'
		AND after->'changed' = '["hotline"]' AND concat(before::text, after::text) NOT LIKE '%1900%'`); n != 1 {
		t.Errorf("audit: %d, mong 1 dòng chỉ có tên ô", n)
	}

	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, "noidung@elimaz.test", "active"), []string{"content.manage", "content.read"}, "all", "")
	foreign := e.staff.Site(t, e.staff.Tenant(t, "B")).String()
	for _, m := range []string{http.MethodGet, http.MethodPut} {
		expect(t, m+" thiếu quyền", e.do(m, path, "noidung@elimaz.test", uuid.NewString(), body("1", "", "")), http.StatusForbidden, codeForbidden)
		expect(t, m+" website lạ", e.do(m, "/api/v1/websites/"+foreign+"/settings", staffA, uuid.NewString(), body("0", "", "")),
			http.StatusNotFound, codeNotFound)
	}
}
