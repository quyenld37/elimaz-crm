package zalo

// NewAPIErrorForTest dựng lỗi Zalo có HTTP status và mã (test của gói ngoài).
func NewAPIErrorForTest(status, code int) error { return newAPIError(status, code, "lỗi thử", 0) }

// NewTransportErrorForTest dựng lỗi mạng đã ghi (wrote) hay chưa ghi yêu cầu.
func NewTransportErrorForTest(wrote bool) error {
	sent := NotSent
	if wrote {
		sent = MaybeSent
	}
	return &APIError{Sent: sent, Message: "mạng"}
}
