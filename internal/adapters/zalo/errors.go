package zalo

import (
	"errors"
	"fmt"
	"net/http"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/observability"
	"elimaz.com.vn/crm/internal/platform/outcall"
)

// SentState cho biết một yêu cầu lỗi đã có thể tới Zalo hay chắc chắn chưa.
type SentState string

// Trạng thái gửi của yêu cầu lỗi.
const (
	NotSent   SentState = "not_sent"
	MaybeSent SentState = "maybe_sent"
)

// minRateLimitWait: Zalo báo vượt giới hạn (-32) mà không có Retry-After thì chờ ít nhất chừng này.
const minRateLimitWait = time.Minute

// APIError là lỗi của một lời gọi Zalo: HTTPStatus, Code (trường error của vỏ trả lời, số âm; bảng mã lỗi
// docs.zaloplatforms.com/docs/OA/phu-luc/ma-loi), Message đã bỏ token, Sent (chắc chắn chưa gửi hay có thể đã gửi).
type APIError struct {
	HTTPStatus, Code int
	Message          string
	Sent             SentState
	RetryAfter       time.Duration
	build            bool
	err              error
}

func (e *APIError) Error() string {
	if e.HTTPStatus == 0 && e.Code == 0 {
		return fmt.Sprintf("zalo: lỗi mạng (%s): %s", e.Sent, e.Message)
	}
	return fmt.Sprintf("zalo: HTTP %d, mã %d: %s", e.HTTPStatus, e.Code, e.Message)
}

func (e *APIError) Unwrap() error { return e.err }

func newAPIError(status, code int, msg string, wait time.Duration) *APIError {
	return &APIError{HTTPStatus: status, Code: code, Message: scrub(msg), Sent: MaybeSent, RetryAfter: wait}
}

func scrub(s string) string { return observability.ScrubMessage(s) }

func redactToken(s string, token logging.Secret) string { return outcall.Redact(s, string(token)) }

func asAPIError(err error) (*APIError, bool) { return errors.AsType[*APIError](err) }

// Mã lỗi Zalo (bảng mã lỗi chính thức) theo lớp.
const (
	codeRateLimit       = -32
	codeSendFailed      = -200
	codeTokenInvalid    = -216
	codeAppRemoved      = -219
	codeTokenExpired    = -220
	codeNoInteraction7d = -230
	codeNoInteraction   = -232
	codeNotFollower     = -213
	codeBlockedInvite   = -217
	codeUserQuota       = -218
	codeUserInactive    = -227
	codeUserRestricted  = -244
	codeAppInactive     = -209
	codeNoAPIRegistered = -212
	codeOAUnverified    = -221
	codeNoAPIPermission = -223
	codeNeedUpgrade     = -224
	codeQuotaExhausted  = -211
)

// policyReason: lỗi Zalo là từ chối theo chính sách → lý do chuẩn của channel và câu cho nhân viên.
func policyReason(ae *APIError) (channel.DenyReason, string, bool) {
	switch ae.Code {
	case codeNoInteraction7d, codeNoInteraction:
		return channel.DenyWindowClosed, "Khách chưa tương tác với OA trong 7 ngày: trả lời trong OA Manager", true
	case codeNotFollower, codeBlockedInvite, codeUserQuota, codeUserInactive, codeUserRestricted:
		return channel.DenyBlockedByUser, "Khách không nhận tin từ OA lúc này", true
	case codeAppInactive, codeNoAPIRegistered, codeOAUnverified, codeNoAPIPermission, codeNeedUpgrade, codeQuotaExhausted:
		return channel.DenyNoPermission, "OA chưa được cấp quyền gửi tin này", true
	}
	return "", "", false
}

// Classify xếp lỗi của adapter: dựng yêu cầu lỗi → permanent; lỗi mạng chưa gửi → not_sent_retry, có thể đã gửi →
// unknown; -32 hay HTTP 429 → rate_limited; token hỏng, hết hạn, app bị gỡ → auth; lỗi chính sách (policyReason) →
// policy; -200 (Zalo chỉ báo "gửi thất bại") và HTTP 5xx không mã → unknown (không tự gửi lại); còn lại → permanent.
func Classify(err error) channel.ErrorClass {
	if err == nil {
		return ""
	}
	ae, ok := asAPIError(err)
	if !ok {
		return channel.ErrorUnknown
	}
	if ae.build {
		return channel.ErrorPermanent
	}
	if ae.HTTPStatus == 0 && ae.Code == 0 {
		if ae.Sent == NotSent {
			return channel.ErrorNotSentRetry
		}
		return channel.ErrorUnknown
	}
	if _, _, policy := policyReason(ae); policy {
		return channel.ErrorPolicy
	}
	switch {
	case ae.Code == codeRateLimit || ae.HTTPStatus == http.StatusTooManyRequests:
		return channel.ErrorRateLimited
	case ae.Code == codeTokenInvalid || ae.Code == codeTokenExpired || ae.Code == codeAppRemoved:
		return channel.ErrorAuth
	case ae.Code == codeSendFailed:
		return channel.ErrorUnknown
	case ae.Code == 0 && (ae.HTTPStatus >= http.StatusInternalServerError || ae.HTTPStatus == http.StatusRequestTimeout):
		return channel.ErrorUnknown
	}
	return channel.ErrorPermanent
}

// waitFor là thời gian chờ trước lần gửi sau khi Zalo giới hạn: Retry-After nếu có, không thì minRateLimitWait.
func waitFor(ae *APIError) time.Duration {
	return max(ae.RetryAfter, minRateLimitWait)
}
