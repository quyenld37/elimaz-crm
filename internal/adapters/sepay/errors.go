package sepay

import (
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/modules/cash"
)

// Loại lỗi của một lời gọi API SePay, chia như lệnh ra ngoài (commands.Handler): chắc chắn chưa gửi, SePay từ chối, không rõ.
const (
	// KindNotSent: yêu cầu chắc chắn chưa được SePay xử lý (không nối được, bị giới hạn tần suất 429).
	KindNotSent = "not_sent"
	// KindRejected: SePay trả lời từ chối (4xx trừ 429): khóa sai, IP không được phép, tham số sai.
	KindRejected = "rejected"
	// KindUnknown: không rõ (quá hạn sau khi gửi, 5xx, thân không đọc được hay quá lớn).
	KindUnknown = "unknown"
)

// Mã của lớp nối khi SePay không trả error_code dùng được.
const (
	codeBodyTooLarge = "body_too_large"
	codeBadBody      = "bad_body"
	codeTooManyPages = "too_many_pages"
	codeProvider     = "provider_error"
)

// safeCode: error_code của SePay chỉ được giữ khi là chữ thường, số, gạch dưới (không mang nội dung tự do vào log).
var safeCode = regexp.MustCompile(`^[a-z0-9_]{1,64}$`)

// Error là lỗi gọi API SePay. Câu lỗi chỉ có loại, mã HTTP và mã lỗi: không có token, số tài khoản, thân trả về.
// errors.Is khớp cash.ErrProviderRejected khi SePay không nhận token (401, 403), còn lại khớp cash.ErrProviderUnavailable.
type Error struct {
	Kind       string
	Status     int           // mã HTTP; 0: chưa có câu trả lời
	Code       string        // error_code của SePay hoặc mã của lớp nối
	RetryAfter time.Duration // SePay báo chờ (429)
	err        error         // lỗi mạng đã bỏ URL; có thể nil
}

// Error là câu lỗi: loại, mã HTTP, mã lỗi; không có token, số tài khoản, thân trả về.
func (e *Error) Error() string {
	parts := []string{"sepay: gọi API " + e.Kind}
	if e.Status != 0 {
		parts = append(parts, "http "+strconv.Itoa(e.Status))
	}
	if e.Code != "" {
		parts = append(parts, e.Code)
	}
	return strings.Join(parts, " ")
}

// Unwrap trả lỗi mạng bên dưới (context.DeadlineExceeded còn khớp).
func (e *Error) Unwrap() error { return e.err }

// Is cho errors.Is khớp hai lỗi của cash.
func (e *Error) Is(target error) bool {
	rejected := e.Kind == KindRejected && (e.Status == 401 || e.Status == 403)
	return (target == cash.ErrProviderRejected && rejected) || (target == cash.ErrProviderUnavailable && !rejected)
}

func unknown(status int, code string) *Error {
	return &Error{Kind: KindUnknown, Status: status, Code: code}
}

// cleanCode giữ error_code khi an toàn, không thì trả mã chung (hoặc rỗng khi SePay không gửi mã).
func cleanCode(code string) string {
	switch {
	case code == "":
		return ""
	case safeCode.MatchString(code):
		return code
	}
	return codeProvider
}

// asError là *Error trong chuỗi lỗi của err.
func asError(err error) (*Error, bool) { return errors.AsType[*Error](err) }
