package conversation

import "elimaz.com.vn/crm/internal/modules/conversation/internal/t2"

// Đối chiếu tin nhắn mỗi giờ khi Page chạy chỉ xem (Task 266, MO03; hiện thực ở internal/t2).
const (
	// DeliveryAuditSchedule là lịch (3.600 s, theo tenant) ghi khung đối chiếu một giờ của mỗi Page active.
	DeliveryAuditSchedule = t2.AuditSchedule
	// DeliveryAuditKind là lệnh chỉ đọc đối chiếu một khung với Meta; thiếu tin thì hỏi bù và cảnh báo.
	DeliveryAuditKind = t2.AuditKind
	// MetricBlockedSends là counter gửi tin bị chặn vì Page chỉ xem (nhãn: mã tài khoản kênh).
	MetricBlockedSends = t2.MetricBlockedSends
)
