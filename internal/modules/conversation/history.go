package conversation

import (
	"elimaz.com.vn/crm/internal/modules/conversation/internal/history"
)

// Lịch sử tin cũ (Task 164, Q33).
const (
	// FetchHistoryKind là lệnh chỉ đọc lấy 20 tin gần nhất của hội thoại hộp thư mới.
	FetchHistoryKind = history.FetchHistoryKind
)
