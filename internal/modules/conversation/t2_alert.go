package conversation

import "elimaz.com.vn/crm/internal/modules/conversation/internal/t2"

// T2AlertKind là việc cảnh báo của đối chiếu tin nhắn (thiếu tin t2-missing, khung quá 20.000 tin t2-truncated): gọi
// Alerter ngoài transaction, mức thường, văn bản chỉ có số đếm, tên Page, mã tài khoản, giờ khung (Task 266).
const T2AlertKind = t2.AlertKind
