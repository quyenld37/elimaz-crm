package zalo_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/adapters/zalo"
)

const siteCode = "UuQk0Bkc0I1hexG9lxu6K7wCWcII-L0wCZ4r"

// Ingest phục vụ GET /zalo_verifier<mã>.html (Task 670): trang HTML có thẻ meta zalo-platform-site-verification đúng
// mã; đường khác, mã khác, phương thức khác không có.
func TestRegisterSiteVerification(t *testing.T) {
	mux := http.NewServeMux()
	zalo.RegisterSiteVerification(mux, siteCode)

	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/zalo_verifier"+siteCode+".html", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET tệp xác thực: %d", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Errorf("Content-Type %q, mong text/html", ct)
	}
	want := `<meta name="zalo-platform-site-verification" content="` + siteCode + `" />`
	if !strings.Contains(rec.Body.String(), want) {
		t.Errorf("thân thiếu thẻ meta %s: %s", want, rec.Body.String())
	}

	for _, c := range []struct{ method, path string }{
		{http.MethodGet, "/zalo_verifierKHAC1234.html"},
		{http.MethodGet, "/zalo_verifier" + siteCode},
		{http.MethodPost, "/zalo_verifier" + siteCode + ".html"},
	} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), c.method, c.path, nil))
		if rec.Code == http.StatusOK {
			t.Errorf("%s %s: 200, mong không phục vụ", c.method, c.path)
		}
	}
}

// Mã rỗng (chưa đặt ZALO_SITE_VERIFICATION): không đăng ký đường nào.
func TestRegisterSiteVerification_Empty(t *testing.T) {
	mux := http.NewServeMux()
	zalo.RegisterSiteVerification(mux, "")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/zalo_verifier.html", nil))
	if rec.Code != http.StatusNotFound {
		t.Errorf("mã rỗng: %d, mong 404", rec.Code)
	}
}
