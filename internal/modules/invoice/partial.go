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

// returnedLine là phần của một dòng đơn đã về kho theo một phiếu (khách trả, đổi; phần khách không nhận khi giao một
// phần): Qty là số chiếc đã về (không tính món thiếu), Amount là tiền hàng của số đó, tính như cash hoàn tiền.
type returnedLine struct {
	OrderItemID uuid.UUID
	Qty         int32
	Amount      int64
}

// afterReturns trả các dòng đơn sau khi bỏ hàng khách đã trả mà kho đã nhận (back): số lượng trừ số đã về, tiền dòng trừ
// đúng tiền hàng của các phiếu trả (không âm). Dòng không còn chiếc nào thì bỏ. Không sửa items.
func afterReturns(items []orderItem, back []returnedLine) []orderItem {
	out := make([]orderItem, 0, len(items))
	for _, it := range items {
		for _, b := range back {
			if b.OrderItemID == it.ID {
				it.Qty -= max(b.Qty, 0)
				it.NetAmount = max(it.NetAmount-max(b.Amount, 0), 0)
			}
		}
		if it.Qty > 0 {
			out = append(out, it)
		}
	}
	return out
}

// returnedOf trả phần đã về của phiếu r thuộc đơn o, theo từng dòng phiếu. Phiếu khách trả, đổi: số tốt cộng số hỏng
// kho đã nhận và tiền hàng của dòng phiếu (order đã tính bằng cách chia của cash, món thiếu không hoàn). Phiếu giao một
// phần: cả số của dòng phiếu, tiền = tiền dòng đơn × số không nhận ÷ số mua, làm tròn xuống (như cash và deliveredItems).
func returnedOf(r order.Return, o order.Order) []returnedLine {
	out := make([]returnedLine, 0, len(r.Items))
	for _, it := range r.Items {
		b := returnedLine{
			OrderItemID: it.OrderItemID, Amount: it.RefundAmount,
			Qty: int32(it.Sellable + it.Damaged), //nolint:gosec // G115: số lượng một dòng phiếu ≤ 10.000
		}
		if r.Kind == order.ReturnPartialDelivery {
			b.Qty, b.Amount = int32(it.Quantity), 0 //nolint:gosec // G115: số lượng một dòng phiếu ≤ 10.000
			for _, oi := range o.Items {
				if oi.ID == it.OrderItemID {
					b.Amount = mulDiv(oi.NetAmount, int64(b.Qty), int64(oi.Qty))
				}
			}
		}
		out = append(out, b)
	}
	return out
}

// goneOf đọc mọi phiếu chưa hủy của đơn o (order.ListReturns) và trả phần hàng không còn ở khách: undelivered là số
// khách không nhận của từng dòng đơn (phiếu partial_delivery; đơn giao một phần sang Thành công ngay và tạo phiếu này
// trong cùng transaction); back là hàng khách trả, đổi mà kho đã nhận (phiếu restocked, closed).
func goneOf(ctx context.Context, tx pgx.Tx, o order.Order) (undelivered map[uuid.UUID]int32, back []returnedLine, err error) {
	undelivered = map[uuid.UUID]int32{}
	f := order.ReturnFilter{OrderID: &o.ID, Limit: 100}
	for {
		page, next, err := order.ListReturns(ctx, tx, o.SellerID, f)
		if err != nil {
			return nil, nil, fmt.Errorf("đọc phiếu trả của đơn: %w", err)
		}
		for _, r := range page {
			received := r.Status == order.ReturnRestocked || r.Status == order.ReturnClosed
			switch {
			case r.Status == order.ReturnCancelled || r.OrderID != o.ID:
			case r.Kind == order.ReturnPartialDelivery:
				for _, it := range r.Items {
					undelivered[it.OrderItemID] += int32(it.Quantity) //nolint:gosec // G115: số lượng một dòng phiếu ≤ 10.000
				}
			case received && (r.Kind == order.ReturnCustomer || r.Kind == order.ReturnExchange):
				back = append(back, returnedOf(r, o)...)
			}
		}
		if next == nil {
			return undelivered, back, nil
		}
		f.After = next
	}
}

// heldOf trả số chiếc khách còn giữ của từng dòng đơn items: số mua trừ số không nhận, trừ số đã trả về kho.
func heldOf(items []order.Item, undelivered map[uuid.UUID]int32, back []returnedLine) map[uuid.UUID]int32 {
	held := make(map[uuid.UUID]int32, len(items))
	for _, it := range items {
		held[it.ID] = it.Qty - max(undelivered[it.ID], 0)
	}
	for _, b := range back {
		held[b.OrderItemID] -= max(b.Qty, 0)
	}
	return held
}
