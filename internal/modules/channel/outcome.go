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

// privateReplyWindow là hạn nhắn riêng của Meta, tính từ lúc comment (Pancake ghi cùng hạn).
const privateReplyWindow = 7 * 24 * time.Hour

// PrivateReplyPolicy là chính sách nhắn riêng theo luật Meta, chung cho Facebook nối thẳng và Pancake: mỗi comment một
// tin, trong 7 ngày từ lúc comment.
func PrivateReplyPolicy(c ConversationState, now time.Time) SendPolicy {
	if c.PrivateReplyUsed {
		return Deny(DenyPrivateReplyUsed)
	}
	if c.CommentCreatedAt == nil {
		return Deny(DenyPrivateReplyExpired)
	}
	until, left := c.CommentCreatedAt.Add(privateReplyWindow), 1
	if !now.Before(until) {
		return Deny(DenyPrivateReplyExpired)
	}
	return SendPolicy{Allowed: true, Mode: SendPrivateReply, Until: &until, Remaining: &left}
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
