package httpapi

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
)

// scopedCall là một API nhân viên nhận websiteId; body rỗng: GET.
type scopedCall struct{ method, path, body string }

func scopedCalls() []scopedCall {
	return []scopedCall{
		{http.MethodGet, "/api/v1/content/banners", ""},
		{http.MethodPut, "/api/v1/content/banners", `{"revision":0,"banners":[]}`},
		{http.MethodPost, "/api/v1/content/banners/preview", `{"banners":[]}`},
		{http.MethodGet, "/api/v1/content/looks", ""},
		{http.MethodPut, "/api/v1/content/looks", `{"revision":0,"looks":[]}`},
		{http.MethodPost, "/api/v1/content/looks/preview", `{"looks":[]}`},
		{http.MethodGet, webIntakePath, ""},
		{http.MethodPut, webIntakePath, `{"paused":true,"reason":"Nghỉ","version":1}`},
	}
}

func newScopeEnv(t *testing.T) *staffAPIEnv {
	t.Helper()
	e := newStaffAPIEnv(t)
	e.staff.Grant(t, e.tenant, e.ids[staffA], []string{"content.read", "content.manage", "order.web_intake.manage"}, "all", "")
	return e
}

// Không nêu website → website mặc định; nêu website phụ → ghi vào website phụ, website mặc định không đổi; audit có mã
// website.
func TestStaffAPI_DefaultSite(t *testing.T) {
	t.Parallel()
	e := newScopeEnv(t)
	def, other := e.staff.Site(t, e.tenant), e.staff.AddSite(t, e.tenant, "phu")
	for _, c := range scopedCalls() {
		if rec := e.do(c.method, c.path, staffA, uuid.NewString(), c.body); rec.Code != http.StatusOK {
			t.Errorf("%s %s không nêu website: %d %s", c.method, c.path, rec.Code, rec.Body)
		}
	}
	count := func(site uuid.UUID) int {
		return e.staff.CountIn(t, e.tenant, `SELECT (SELECT count(*) FROM content.home_banner_sets WHERE website_id = $1)
			+ (SELECT count(*) FROM content.look_sets WHERE website_id = $1)
			+ (SELECT count(*) FROM ord.web_intake WHERE website_id = $1 AND paused)`, site)
	}
	if d, o := count(def), count(other); d != 3 || o != 0 {
		t.Fatalf("sau khi ghi không nêu website: mặc định %d, phụ %d; mong 3 và 0", d, o)
	}
	for _, c := range scopedCalls() { // revision 0, version 1: website phụ chưa ghi lần nào nên vẫn khớp
		if rec := e.do(c.method, c.path+"?websiteId="+other.String(), staffA, uuid.NewString(), c.body); rec.Code != http.StatusOK {
			t.Errorf("%s %s website phụ: %d %s", c.method, c.path, rec.Code, rec.Body)
		}
	}
	if o := count(other); o != 3 {
		t.Fatalf("website phụ có %d khối, mong 3", o)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE after->>'websiteId' = $1`,
		other.String()); n != 3 {
		t.Fatalf("audit có mã website phụ: %d, mong 3", n)
	}
}

// websiteId không có, hay của shop khác → 404, không ghi gì.
func TestStaffAPI_ForeignSite(t *testing.T) {
	t.Parallel()
	e := newScopeEnv(t)
	foreign := e.staff.Site(t, e.staff.Tenant(t, "B"))
	for _, site := range []uuid.UUID{foreign, uuid.New()} {
		for _, c := range scopedCalls() {
			expect(t, c.method+" "+c.path, e.do(c.method, c.path+"?websiteId="+site.String(), staffA, uuid.NewString(), c.body),
				http.StatusNotFound, codeNotFound)
		}
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT (SELECT count(*) FROM content.home_banner_sets)
		+ (SELECT count(*) FROM content.look_sets) + (SELECT count(*) FROM ord.web_intake)`); n != 0 {
		t.Fatalf("bị từ chối mà vẫn ghi %d dòng", n)
	}
}
