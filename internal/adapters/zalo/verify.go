package zalo

import (
	"html"
	"net/http"
)

// RegisterSiteVerification đăng ký GET /zalo_verifier<code>.html vào mux của ingest: trang HTML có thẻ meta
// zalo-platform-site-verification mang code, đủ cho cả hai cách xác thực tiền tố URL của Zalo (tệp, thẻ meta). code
// rỗng (chưa đặt ZALO_SITE_VERIFICATION) thì không đăng ký gì. code đã được config kiểm chỉ gồm chữ, số, "_", "-".
func RegisterSiteVerification(mux *http.ServeMux, code string) {
	if code == "" {
		return
	}
	page := []byte(`<!doctype html><html><head><meta name="zalo-platform-site-verification" content="` +
		html.EscapeString(code) + `" /></head><body></body></html>`)
	mux.HandleFunc("GET /zalo_verifier"+code+".html", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(page)
	})
}
