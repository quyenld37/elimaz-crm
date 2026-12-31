// Package sepay là lớp nối nhà cung cấp báo có SePay (TT-5): kiểm chữ ký và đọc webhook giao dịch ngân hàng. Kết quả gọi
// thật và phần chưa kiểm: docs/carriers/sepay.md.
package sepay

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

const (
	headerSignature = "X-SePay-Signature" // sha256=<hex>
	headerTimestamp = "X-SePay-Timestamp" // giây Unix
	signaturePrefix = "sha256="
	// maxSkew: gói có giờ ký lệch quá chừng này bị từ chối (chống phát lại gói cũ). SePay gửi lại thì ký giờ mới.
	maxSkew = 300 * time.Second
)

// errNoRoute: webhook SePay chỉ nhận ở đường có khóa tuyến của tài khoản.
var errNoRoute = errors.New("sepay: thiếu khóa tuyến")

// Source là nguồn webhook /hooks/sepay/<khóa tuyến>. Worker chỉ tách gói nên không cần Verify.
type Source struct {
	// Verify tìm khóa webhook của tài khoản nhận ở khóa tuyến rồi giao cho check (cash.Service.VerifyProviderWebhook).
	Verify func(ctx context.Context, routeKey string, check func(key logging.Secret) bool) (bool, error)
	// Now là đồng hồ (nil: time.Now).
	Now func() time.Time
}

// Key là tên nguồn trong đường dẫn và cột source.
func (Source) Key() string { return cash.ProviderSePay }

// Challenge luôn trả sai: SePay không có bước GET xác minh.
func (Source) Challenge(url.Values) (string, bool) { return "", false }

// VerifySignature luôn sai: đường không có khóa tuyến không biết khóa của tài khoản nào.
func (Source) VerifySignature([]byte, http.Header) bool { return false }

// Split từ chối gói nhận ở đường không có khóa tuyến.
func (Source) Split([]byte) (webhooks.SplitResult, error) { return webhooks.SplitResult{}, errNoRoute }

// AckBody là thân SePay đòi; thiếu thì SePay tính là gửi thất bại dù mã là 200.
func (Source) AckBody() []byte { return []byte(`{"success": true}`) }

// VerifyRouted kiểm giờ ký rồi kiểm chữ ký bằng khóa webhook của tài khoản ở routeKey. Lỗi: không đọc được khóa.
func (s Source) VerifyRouted(ctx context.Context, raw []byte, h http.Header, routeKey string) (bool, error) {
	now := time.Now
	if s.Now != nil {
		now = s.Now
	}
	timestamp := h.Get(headerTimestamp)
	sec, err := strconv.ParseInt(timestamp, 10, 64)
	if err != nil || now().Sub(time.Unix(sec, 0)).Abs() > maxSkew {
		return false, nil //nolint:nilerr // giờ ký sai là chữ ký sai, không phải lỗi hệ thống
	}
	hexSig, ok := strings.CutPrefix(h.Get(headerSignature), signaturePrefix)
	got, err := hex.DecodeString(hexSig)
	if !ok || err != nil || len(got) == 0 || s.Verify == nil {
		return false, nil //nolint:nilerr // như trên
	}
	return s.Verify(ctx, routeKey, func(key logging.Secret) bool {
		return key != "" && hmac.Equal(got, signature(key, timestamp, raw))
	})
}

// signature là công thức chữ ký của SePay: HMAC-SHA256(khóa, "<timestamp>.<thân thô>"). Mới theo tài liệu, chưa đối chiếu
// được với chữ ký thật; công thức khác thì chỉ sửa hàm này.
func signature(key logging.Secret, timestamp string, raw []byte) []byte {
	m := hmac.New(sha256.New, []byte(key))
	m.Write([]byte(timestamp + "."))
	m.Write(raw)
	return m.Sum(nil)
}
