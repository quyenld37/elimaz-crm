package order

import (
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/order/internal/pricing"
)

// PendingDiscountApproval là lý do chờ khi giảm tay vượt ngưỡng duyệt (Q3): đơn ở new (hoặc draft) cho tới khi người
// có quyền order.discount.approve duyệt (Task M2-19).
const PendingDiscountApproval = "discount_approval"

// reasonDiscountOverThreshold là lý do ghi ở dòng lịch sử tạo đơn chờ duyệt giảm giá (CHECK ^[a-z][a-z0-9_]*$).
const reasonDiscountOverThreshold = "manual_discount_over_threshold"

// NeedsApproval từng báo đơn phải chờ duyệt khi giảm tay vượt ngưỡng mà người gọi không có quyền duyệt (Q3). Chủ shop
// 23/12/2026 bỏ duyệt giảm giá: luôn trả false, không đơn mới nào vào PendingDiscountApproval. Chữ ký, cột ngưỡng và
// lý do chờ giữ lại cho đơn cũ còn đang chờ; thu hẹp sau khi màn đã chuyển xong (docs/plan/ky-thuat/don-hang-may-chu.md).
func NeedsApproval(_ pricing.Totals, _ Settings, _ bool) bool {
	return false
}

func overThreshold(t pricing.Totals, s Settings) bool {
	return pricing.ManualDiscountBP(t) > int64(s.DiscountApprovalThresholdBP)
}

// approval là trạng thái lúc tạo sau khi xét ngưỡng duyệt giảm giá.
type approval struct {
	status, pending string
	approvedBy      pgtype.UUID
	approvedAt      pgtype.Timestamptz
}

// decideApproval xét ngưỡng cho ý định status (draft, new, confirmed). NeedsApproval luôn false nên không đơn nào phải
// chờ: vượt ngưỡng → giữ status, ghi người gọi vào cột người duyệt (cùng giờ tạo) để biết ai cho giảm; không vượt → giữ
// status, không ghi.
func decideApproval(status string, t pricing.Totals, s Settings, a Actor, now time.Time) approval {
	out := approval{status: status}
	switch {
	case !overThreshold(t, s):
	case NeedsApproval(t, s, a.CanApproveDiscount):
		out.pending = PendingDiscountApproval
		if status != StatusDraft {
			out.status = StatusNew
		}
	case a.UserID != uuid.Nil:
		out.approvedBy = a.id()
		out.approvedAt = pgtype.Timestamptz{Time: now, Valid: true}
	}
	return out
}
