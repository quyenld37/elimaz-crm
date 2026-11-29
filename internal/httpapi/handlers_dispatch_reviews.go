package httpapi

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Danh sách "Cần duyệt trước khi gửi" (đề xuất tự gửi 29/11/2026, Task 583): chỉ đọc. Phạm vi như đơn kẹt và Cần xem:
// người bán mặc định, các kho người gọi có fulfillment.read. Gửi hãng, sửa đơn, hủy đơn đi qua createShipment, cập nhật
// đơn, cancelOrder (quyền và khóa chống trùng của từng đường).

// ListDispatchReviews (GET /api/v1/fulfillment-dispatch-reviews, fulfillment.read theo kho).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListDispatchReviews(ctx context.Context, params gen.ListDispatchReviewsParams) (gen.ListDispatchReviewsRes, error) {
	f := fulfillment.DispatchReviewFilter{
		Group: string(params.Group.Or("")), StaleOnly: params.Changed.Or(false), CodePrefix: params.Code.Or(""),
		Cursor: params.Cursor.Or(""), Limit: int(params.Limit.Or(0)),
	}
	var page fulfillment.DispatchReviewPage
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) (err error) {
		if f.SellerID, f.AllWarehouses, f.WarehouseIDs, err = listScope(ctx, tx, u); err != nil {
			return err
		}
		page, err = fulfillment.ListDispatchReviews(ctx, tx, f)
		return err //nolint:wrapcheck // sentinel của fulfillment
	}); err != nil {
		return nil, fmt.Errorf("đọc đơn cần duyệt: %w", err)
	}
	c := page.Counts
	out := &gen.DispatchReviewPage{
		Items: make([]gen.DispatchReviewItem, 0, len(page.Items)),
		Counts: gen.DispatchReviewCounts{
			Total: int32n(c.Total), Customer: int32n(c.Customer), Order: int32n(c.Order), Address: int32n(c.Address),
			Stock: int32n(c.Stock), Changed: int32n(c.Changed),
		},
	}
	for _, it := range page.Items {
		out.Items = append(out.Items, dispatchReviewOut(it))
	}
	if page.Next != "" {
		out.NextCursor = gen.NewOptString(page.Next)
	}
	return out, nil
}

func dispatchReviewOut(it fulfillment.DispatchReview) gen.DispatchReviewItem {
	out := gen.DispatchReviewItem{
		OrderId: it.OrderID, OrderCode: it.OrderCode, OrderVersion: it.OrderVersion, Channel: it.Channel, CodAmount: gen.Money(it.CODAmount),
		CarrierKey: it.CarrierKey, Groups: make([]gen.DispatchReviewItemGroupsItem, 0, len(it.Groups)),
		Reasons: make([]gen.DispatchReviewReason, 0, len(it.Reasons)), DecidedAt: it.DecidedAt, Changed: it.Changed,
	}
	if it.WarehouseID != uuid.Nil {
		out.WarehouseId = gen.NewOptUUID(it.WarehouseID)
	}
	for _, g := range it.Groups {
		out.Groups = append(out.Groups, gen.DispatchReviewItemGroupsItem(g))
	}
	for _, r := range it.Reasons {
		item := gen.DispatchReviewReason{Code: r.Code, Status: gen.DispatchReviewReasonStatus(r.Status), Reason: r.Reason}
		if r.Value != "" {
			item.Value = gen.NewOptString(r.Value)
		}
		out.Reasons = append(out.Reasons, item)
	}
	return out
}
