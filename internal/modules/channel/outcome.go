package channel

import "time"

// Allow là chính sách cho gửi theo cách mode tới mốc until (adapter dùng trong SendPolicy).
func Allow(mode SendMode, until time.Time) SendPolicy {
	return SendPolicy{Allowed: true, Mode: mode, Until: &until}
}

// RefuseBlocked là phần chung đầu SendPolicy của mọi adapter: Page chỉ xem → read_only, khách chặn → blocked_by_user;
// ok = false khi không vướng hai điều này.
func RefuseBlocked(c ConversationState) (SendPolicy, bool) {
	if c.ReadOnly {
		return Deny(DenyReadOnly), true
	}
	if c.BlockedByUser {
		return Deny(DenyBlockedByUser), true
	}
	return SendPolicy{}, false
}

// Deny là chính sách không cho gửi vì r.
func Deny(r DenyReason) SendPolicy { return SendPolicy{Reason: r} }

// OutcomeOf đổi lớp lỗi của một lần gửi sang kết quả (chung mọi adapter): chính sách → rejected kèm reason; token hỏng
// → rejected no_permission (bên gọi trả kèm lỗi gốc để báo kênh hỏng); vĩnh viễn → rejected; kênh giới hạn → not_sent
// chờ wait; chắc chưa gửi → not_sent; không rõ → unknown. Detail là câu tiếng Việt cho nhân viên.
func OutcomeOf(class ErrorClass, reason DenyReason, detail string, wait time.Duration) SendOutcome {
	o := SendOutcome{Detail: detail}
	switch class {
	case ErrorPolicy:
		o.Status, o.Reason = OutcomeRejected, reason
	case ErrorAuth:
		o.Status, o.Reason = OutcomeRejected, DenyNoPermission
	case ErrorPermanent:
		o.Status = OutcomeRejected
	case ErrorRateLimited:
		o.Status, o.RetryAfter = OutcomeNotSent, wait
	case ErrorNotSentRetry:
		o.Status = OutcomeNotSent
	case ErrorUnknown:
		o.Status = OutcomeUnknown
	}
	return o
}
