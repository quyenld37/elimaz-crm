package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Che SĐT khách (PR PQ-6), một điểm cho mọi route của nhân viên:
//
//   - phoneGate che trong câu trả lời JSON mọi trường SĐT (isPhoneField, theo tên trường) khi người gọi không có
//     customer.phone.read. Mặc định là che: route mới có trường SĐT được che ngay; route trả SĐT không phải của khách khai ở
//     phoneExempt kèm lý do.
//   - Cổng nằm ngoài idempotent: thân lưu theo Idempotency-Key luôn đủ số, mỗi lần trả (kể cả phát lại) che theo quyền lúc đó.
//   - Trong handler và module số vẫn đủ, nên khớp khách, khớp đơn trùng, gửi hãng không đổi.
//   - Tệp, CSV cổng không đọc được: che lúc dựng (birthdayCSV, reporting: danh sách khách).
//   - Lệnh ghi có SĐT mang dấu "*" → 422 phone_masked, với mọi người.
//   - Ô tìm theo SĐT (phoneSearch): người bị che chỉ tìm được bằng đủ số hay đúng 4 số cuối.
//
// Chữ khách tự gõ (tin nhắn, bình luận, góp ý, ghi chú) không che, trừ ô liên hệ của góp ý.

// permPhoneRead: xem đủ SĐT khách; thiếu thì chỉ thấy 4 số cuối.
const permPhoneRead = identity.Permission("customer.phone.read")

// errPhoneMasked: số gửi lên là số đang che, không phải số thật → 422 phone_masked.
var errPhoneMasked = errors.New("httpapi: SĐT gửi lên đang che")

// maskPhone là SĐT p theo quyền của u: đủ số khi có customer.phone.read, không thì "******" và 4 số cuối.
func maskPhone(u identity.AuthUser, p logging.Phone) string {
	if identity.Can(u, permPhoneRead, nil) {
		return string(p)
	}
	return p.Masked()
}

// canReadPhone: người gọi trong ctx có customer.phone.read.
func canReadPhone(ctx context.Context) bool {
	u, ok := authUser(ctx)
	return ok && identity.Can(u, permPhoneRead, nil)
}

// phoneExempt: route của nhân viên có SĐT hay trả tệp mà cổng không áp, theo operationId, kèm lý do.
func phoneExempt() map[string]string {
	const (
		shop      = "SĐT của shop"
		supplier  = "SĐT của nhà cung cấp"
		pickup    = "SĐT nơi lấy hàng của kho"
		affiliate = "SĐT của cộng tác viên"
		template  = "tệp mẫu, không có dữ liệu khách"
	)
	return map[string]string{
		"getShopProfile": shop, "putShopProfile": shop,
		"listSuppliers": supplier, "createSupplier": supplier, "updateSupplier": supplier, "restoreSupplier": supplier,
		"getWarehousePickup": pickup, "setWarehousePickup": pickup,
		"listAffiliates": affiliate, "createAffiliate": affiliate, "getAffiliate": affiliate, "updateAffiliate": affiliate,
		"verifyAffiliateIdentity": affiliate, "approveAffiliate": affiliate, "setAffiliateStatus": affiliate,
		"changeAffiliateCode": affiliate, "eraseAffiliatePersonalData": affiliate,
		"exportAffiliateCommissions": "tệp hoa hồng, không có SĐT khách",
		"exportAffiliatePayoutRun":   "tệp chi trả của cộng tác viên, không có khách",
		"getCatalogImportTemplate":   template,
		"getCustomerImportTemplate":  template,
		"getFallbackTemplate":        template,
		"stream":                     "báo hiệu chỉ có chủ đề và mã đối tượng; nội dung đọc lại qua API có che",
	}
}

// phoneSearch: route có ô tìm q khớp cả SĐT khách.
func phoneSearch() map[string]bool {
	return map[string]bool{
		"listOrders": true, "countOrders": true, "listReturns": true, "listOrderRequests": true, "listCustomers": true,
		"listConversations": true,
	}
}

// phoneGate là middleware che SĐT khách, đặt sau guard, ngoài orderGate và idempotent.
func phoneGate(d Deps, rt Route, next http.Handler) http.Handler {
	if rt.Auth != authAccess || rt.Stream || phoneExempt()[rt.OperationID] != "" {
		return next
	}
	searches := phoneSearch()[rt.OperationID]
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := checkMaskedInput(r); err != nil {
			writeHandlerError(d, w, r, err)
			return
		}
		if canReadPhone(r.Context()) {
			next.ServeHTTP(w, r)
			return
		}
		if searches && !phoneSearchAllowed(r.URL.Query()) {
			writeHandlerError(d, w, r, customer.ErrQueryTooShort)
			return
		}
		pw := &phoneWriter{ResponseWriter: w}
		next.ServeHTTP(pw, r)
		if err := pw.finish(); err != nil {
			writeHandlerError(d, w, r, err)
		}
	})
}

// phoneSearchAllowed: không ô q nào là một phần của SĐT dài hơn hay ngắn hơn 4 số cuối.
func phoneSearchAllowed(query url.Values) bool {
	for _, q := range query["q"] {
		if customer.ProbesPhone(q) {
			return false
		}
	}
	return true
}

// phoneWriter giữ lại thân JSON để che trước khi gửi; thân kiểu khác đi thẳng.
type phoneWriter struct {
	http.ResponseWriter

	code int
	json bool
	body bytes.Buffer
}

func (w *phoneWriter) WriteHeader(code int) {
	if w.code != 0 {
		return
	}
	w.code = code
	kind, _, err := mime.ParseMediaType(w.Header().Get("Content-Type"))
	if w.json = err == nil && kind == "application/json"; !w.json {
		w.ResponseWriter.WriteHeader(code)
	}
}

func (w *phoneWriter) Write(b []byte) (int, error) {
	if w.code == 0 {
		w.WriteHeader(http.StatusOK)
	}
	if w.json {
		return w.body.Write(b) //nolint:wrapcheck // bytes.Buffer không trả lỗi
	}
	return w.ResponseWriter.Write(b) //nolint:wrapcheck // ResponseWriter của net/http, trả nguyên
}

// Unwrap cho http.ResponseController.
func (w *phoneWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

// finish che rồi gửi thân JSON đã giữ. Lỗi: thân không đọc được; chưa gửi gì, bên gọi trả lỗi thay vì để lộ số.
func (w *phoneWriter) finish() error {
	if !w.json {
		return nil
	}
	out := w.body.Bytes()
	if len(out) > 0 {
		v, err := parseJSON(out)
		if err != nil {
			return fmt.Errorf("che SĐT của câu trả lời: %w", err)
		}
		var b bytes.Buffer
		enc := json.NewEncoder(&b)
		enc.SetEscapeHTML(false)
		if err := enc.Encode(maskJSON(v)); err != nil {
			return fmt.Errorf("ghi câu trả lời đã che SĐT: %w", err)
		}
		out = b.Bytes()
	}
	w.Header().Del("Content-Length")
	w.ResponseWriter.WriteHeader(w.code)
	_, _ = w.ResponseWriter.Write(out)
	return nil
}

// parseJSON đọc JSON, số giữ nguyên chữ.
func parseJSON(raw []byte) (any, error) {
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	var v any
	if err := d.Decode(&v); err != nil {
		return nil, fmt.Errorf("đọc JSON: %w", err)
	}
	return v, nil
}

// contactField là ô liên hệ khách để lại khi góp ý: SĐT hay email, chữ tự do.
const contactField = "contact"

// typedPhone là đoạn giống SĐT trong ô liên hệ: từ 8 chữ số, có thể cách nhau bằng khoảng trắng, chấm, gạch.
var typedPhone = regexp.MustCompile(`\+?[0-9](?:[ .\-]?[0-9]){7,}`)

// isPhoneField: trường tên name mang SĐT trong API của nhân viên (phone, shipPhone, customerPhone, phones, matchedPhones,
// boundPhoneMasked, contact…).
func isPhoneField(name string) bool {
	return name == contactField || strings.Contains(strings.ToLower(name), "phone")
}

// maskJSON che SĐT trong v (sửa tại chỗ): chuỗi ở trường SĐT, và value của danh tính khách ({kind, value}).
func maskJSON(v any) any {
	switch v := v.(type) {
	case []any:
		for i := range v {
			v[i] = maskJSON(v[i])
		}
	case map[string]any:
		for name, x := range v {
			if isPhoneField(name) {
				v[name] = eachString(x, func(s string) string { return maskField(name, s) })
			} else {
				v[name] = maskJSON(x)
			}
		}
		if s, ok := v["value"].(string); ok && isPhoneIdentity(v, s) {
			v["value"] = logging.Phone(s).Masked()
		}
	}
	return v
}

func maskField(name, s string) string {
	if name != contactField {
		return logging.Phone(s).Masked()
	}
	return typedPhone.ReplaceAllStringFunc(s, func(p string) string { return logging.Phone(p).Masked() })
}

// isPhoneIdentity: m là danh tính khách mang SĐT s; mã Zalo cũng có thể chính là SĐT.
func isPhoneIdentity(m map[string]any, s string) bool {
	kind, _ := m["kind"].(string)
	if kind == string(customer.IdentityPhone) {
		return true
	}
	_, err := customer.NormalizePhone(s)
	return kind != "" && err == nil
}

// eachString đổi x bằng change khi x là chuỗi, hay từng chuỗi của danh sách, đối tượng x; kiểu khác giữ nguyên.
func eachString(x any, change func(string) string) any {
	switch x := x.(type) {
	case string:
		return change(x)
	case []any:
		for i := range x {
			x[i] = eachString(x[i], change)
		}
	case map[string]any:
		for k := range x {
			x[k] = eachString(x[k], change)
		}
	}
	return x
}

// checkMaskedInput trả errPhoneMasked khi tham số hay trường SĐT của yêu cầu có dấu "*"; thân được đọc rồi đặt lại. Thân
// không phải JSON hợp lệ thì để handler từ chối.
func checkMaskedInput(r *http.Request) error {
	for name, values := range r.URL.Query() {
		if isPhoneField(name) && strings.Contains(strings.Join(values, ""), "*") {
			return errPhoneMasked
		}
	}
	kind, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || kind != "application/json" || r.Body == nil {
		return nil //nolint:nilerr // không phải thân JSON: không có trường nào để kiểm
	}
	raw, err := io.ReadAll(r.Body)
	if err != nil {
		return fmt.Errorf("đọc thân yêu cầu: %w", err)
	}
	r.Body = io.NopCloser(bytes.NewReader(raw))
	if !bytes.Contains(raw, []byte("*")) && !bytes.Contains(bytes.ToLower(raw), []byte(`\u002a`)) {
		return nil
	}
	v, err := parseJSON(raw)
	if err == nil && hasMaskedPhone(v) {
		return errPhoneMasked
	}
	return nil
}

// hasMaskedPhone: v có trường SĐT, hay danh tính khách loại SĐT, chứa dấu "*".
func hasMaskedPhone(v any) bool {
	found := false
	look := func(s string) string {
		found = found || strings.Contains(s, "*")
		return s
	}
	switch v := v.(type) {
	case []any:
		for _, x := range v {
			found = found || hasMaskedPhone(x)
		}
	case map[string]any:
		for name, x := range v {
			if name != contactField && isPhoneField(name) {
				eachString(x, look)
			} else {
				found = found || hasMaskedPhone(x)
			}
		}
		if v["kind"] == string(customer.IdentityPhone) {
			eachString(v["value"], look)
		}
	}
	return found
}
