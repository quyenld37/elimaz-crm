package httpapi

import (
	"mime"
	"net/http"
	"slices"
	"strings"
)

// writeContentType là kiểu thân duy nhất route ghi rt nhận: JSON, riêng uploadConversationMedia nhận nguyên byte tệp
// (ADR-54). Cả hai đều buộc trình duyệt hỏi trước (preflight) khi gọi chéo nguồn. Không thêm kiểu trình duyệt gửi thẳng
// được: text/plain, multipart/form-data, application/x-www-form-urlencoded.
func writeContentType(rt Route) string {
	if rt.OperationID == opUploadMedia {
		return "application/octet-stream"
	}
	return "application/json"
}

// origin chặn yêu cầu ghi giả từ trang khác (CSRF): method ghi phải có content-type đúng ctype (writeContentType) và
// header Origin đúng nguyên văn một mục của CONSOLE_ORIGINS; sai → 403 {"error":"bad_origin"}. Chỉ gắn cho route Write.
func origin(allowed []string, ctype string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		o := r.Header.Get("Origin")
		mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if o == "" || !slices.Contains(allowed, o) || err != nil || !strings.EqualFold(mt, ctype) {
			writeError(w, r, http.StatusForbidden, codeBadOrigin)
			return
		}
		next.ServeHTTP(w, r)
	})
}
