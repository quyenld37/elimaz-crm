package invoice

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order"
)

// deliveredItems trả các dòng đơn theo phần khách đã nhận: undelivered là số lượng khách không nhận của từng dòng đơn
// (theo mã dòng đơn; đơn giao một phần). Dòng không còn chiếc nào thì bỏ. Tiền dòng còn lại = tiền dòng trừ phần của số
// không nhận (chia theo tỷ lệ số lượng, làm tròn xuống), nên phần giữ lại cộng phần không nhận luôn bằng đúng tiền dòng.
// Số không nhận âm coi như 0, lớn hơn số mua coi như cả dòng. Không sửa items.
func deliveredItems(items []orderItem, undelivered map[uuid.UUID]int32) []orderItem {
	out := make([]orderItem, 0, len(items))
	for _, it := range items {
		miss := min(max(undelivered[it.ID], 0), it.Qty)
		if miss >= it.Qty {
			continue
		}
		it.NetAmount -= mulDiv(it.NetAmount, int64(miss), int64(it.Qty))
		it.Qty -= miss
		out = append(out, it)
	}
	return out
}

// undeliveredOf đọc số lượng khách không nhận của từng dòng đơn o: tổng các phiếu partial_delivery chưa hủy của đơn
// (đơn giao một phần sang Thành công ngay và tạo phiếu này trong cùng transaction). Đọc qua order.ListReturns.
func undeliveredOf(ctx context.Context, tx pgx.Tx, o order.Order) (map[uuid.UUID]int32, error) {
	out := map[uuid.UUID]int32{}
	f := order.ReturnFilter{Kind: order.ReturnPartialDelivery, OrderID: &o.ID, Limit: 100}
	for {
		page, next, err := order.ListReturns(ctx, tx, o.SellerID, f)
		if err != nil {
			return nil, fmt.Errorf("đọc phiếu giao một phần của đơn: %w", err)
		}
		for _, r := range page {
			if r.Status == order.ReturnCancelled || r.OrderID != o.ID {
				continue
			}
			for _, it := range r.Items {
				out[it.OrderItemID] += int32(it.Quantity) //nolint:gosec // G115: số lượng một dòng phiếu ≤ 10.000
			}
		}
		if next == nil {
			return out, nil
		}
		f.After = next
	}
}
