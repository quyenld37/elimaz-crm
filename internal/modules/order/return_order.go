package order

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/order/internal/pricing"
	"elimaz.com.vn/crm/internal/modules/order/internal/state"
	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/platform/db"
)

// Đơn trả hàng (ADR-52): mỗi phiếu khách trả sinh một đơn order_type customer_return. Đơn chỉ đi theo phiếu: confirmed
// khi tạo (nhãn "Đang chuyển"), delivered khi kho nhận, cancelled khi hủy phiếu. Không giữ hàng, không phát sự kiện: tồn,
// khoản phải hoàn, thống kê chạy theo đơn gốc.

// OrderRef là mã và số đơn của một đơn liên quan.
type OrderRef struct {
	ID   uuid.UUID
	Code string
}

// ReturnLinks là liên kết giữa đơn gốc và đơn trả hàng. Đơn trả: Source là đơn gốc, CollectAmount ≤ 0 là tiền thu người
// nhận (trừ số phải trả khách của phiếu; phiếu đã hủy: 0). Đơn gốc: Returns là các đơn trả chưa hủy, cũ trước.
type ReturnLinks struct {
	Source        *OrderRef
	CollectAmount int64
	Returns       []OrderRef
}

// rejectReturnOrder từ chối lệnh trên đơn trả hàng: đơn chỉ đổi qua phiếu trả của nó → ErrInvalidTransition.
func rejectReturnOrder(o store.LockOrderRow) error {
	if o.OrderType == OrderTypeCustomerReturn {
		return fmt.Errorf("%w: đơn trả hàng chỉ đổi qua phiếu trả", ErrInvalidTransition)
	}
	return nil
}

// refundOf là số phải trả khách của phiếu in có tiền hàng trả goods: phiếu đổi hàng đúng bằng tiền hàng; phiếu khách
// trả là số nhân viên nhập, không nhập thì tiền hàng trừ phí. Phí, số trả ngoài khoảng 0 tới tiền hàng, hay có ở phiếu
// đổi → ErrInvalidInput.
func refundOf(in CreateReturnInput, goods int64) (int64, error) {
	if in.Kind != ReturnCustomer {
		if in.ReturnFee != 0 || in.RefundAmount != nil {
			return 0, fmt.Errorf("%w: phí trả hàng, số trả khách chỉ có ở phiếu khách trả", ErrInvalidInput)
		}
		return goods, nil
	}
	if in.ReturnFee < 0 || in.ReturnFee > goods {
		return 0, fmt.Errorf("%w: phí trả hàng %d, tiền hàng trả %d", ErrInvalidInput, in.ReturnFee, goods)
	}
	if in.RefundAmount == nil {
		return goods - in.ReturnFee, nil
	}
	if *in.RefundAmount < 0 || *in.RefundAmount > goods {
		return 0, fmt.Errorf("%w: số trả khách %d, tiền hàng trả %d", ErrInvalidInput, *in.RefundAmount, goods)
	}
	return *in.RefundAmount, nil
}

// returnOrderLine là một dòng của đơn trả: dòng đơn gốc, số trả, giảm dòng, phần giảm cả đơn, tiền hàng.
type returnOrderLine struct {
	item                     Item
	qty                      int32
	discount, allocated, net int64
}

// returnOrderLines dựng dòng của đơn trả từ dòng phiếu: đơn giá lúc mua, tiền hàng là tiền của dòng phiếu; phần chênh là
// giảm giá, chia theo tỉ lệ giảm dòng của dòng gốc, còn lại là phần giảm cả đơn. Tiền hàng không vượt đơn giá × số trả.
func returnOrderLines(src Order, lines []pricedLine) ([]returnOrderLine, error) {
	byID := make(map[uuid.UUID]Item, len(src.Items))
	for _, it := range src.Items {
		byID[it.ID] = it
	}
	out := make([]returnOrderLine, 0, len(lines))
	for _, l := range lines {
		it, ok := byID[l.item]
		if !ok {
			return nil, fmt.Errorf("%w: dòng %s không thuộc đơn", ErrInvalidInput, l.item)
		}
		gross := it.UnitPrice * int64(l.qty)
		ln := returnOrderLine{item: it, qty: l.qty, net: min(l.refund, gross)}
		off := gross - ln.net
		ln.discount = off
		if it.AllocatedOrderDiscount > 0 {
			ln.discount = min(pricing.RefundFor(it.LineDiscount, int64(it.Qty), 0, int64(l.qty), 0), off)
		}
		ln.allocated = off - ln.discount
		out = append(out, ln)
	}
	return out, nil
}

// createReturnOrder chèn đơn trả hàng của phiếu returnID từ đơn gốc src (đã khóa) và các dòng phiếu, trả mã đơn. Khách,
// kho, kênh, Page, nguồn, người phụ trách, địa chỉ là của đơn gốc; mã ngoài, mã giới thiệu, hội thoại để trống.
func (w Writer) createReturnOrder(ctx context.Context, tx pgx.Tx, src Order, returnID uuid.UUID, lines []pricedLine,
	a Actor, now time.Time,
) (uuid.UUID, error) {
	rows, err := returnOrderLines(src, lines)
	if err != nil {
		return uuid.Nil, err
	}
	code, err := nextCode(ctx, tx)
	if err != nil {
		return uuid.Nil, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return uuid.Nil, fmt.Errorf("sinh mã đơn trả: %w", err)
	}
	addr, err := json.Marshal(src.ShipAddress)
	if err != nil {
		return uuid.Nil, fmt.Errorf("ghi địa chỉ đơn trả: %w", err)
	}
	phone, reversed := normalizedShipPhone(src.ShipAddress.Phone)
	p := store.InsertOrderParams{
		ID: id, SellerID: src.SellerID, Code: code, CustomerID: src.CustomerID, Channel: src.Channel,
		IdempotencyKey: returnID, Status: StatusConfirmed, ShipAddress: addr, ShipPhone: string(phone),
		ShipPhoneReversed: reversed, AddressComplete: src.AddressComplete, CreatedBy: a.id(), Version: 1,
		WarehouseID: src.WarehouseID, TrafficSourceID: db.NullUUID(src.TrafficSourceID), CareBy: db.NullUUID(src.CareBy),
		ChannelAccountID: db.NullUUID(src.ChannelAccountID), OrderType: OrderTypeCustomerReturn,
		ConfirmedAt: pgtype.Timestamptz{Time: now, Valid: true}, ConfirmedBy: a.id(), Now: now,
	}
	for _, l := range rows {
		p.Subtotal += l.item.UnitPrice * int64(l.qty)
		p.LineDiscountTotal += l.discount
		p.OrderDiscount += l.allocated
		p.GrandTotal += l.net
	}
	p.DiscountTotal = p.LineDiscountTotal + p.OrderDiscount
	q := store.New(tx)
	if err := q.InsertOrder(ctx, p); err != nil {
		return uuid.Nil, fmt.Errorf("ghi đơn trả: %w", err)
	}
	for i, l := range rows {
		item, err := uuid.NewV7()
		if err != nil {
			return uuid.Nil, fmt.Errorf("sinh mã dòng đơn trả: %w", err)
		}
		if err := q.InsertOrderItem(ctx, store.InsertOrderItemParams{
			ID: item, SellerID: src.SellerID, OrderID: id, Position: int32(i + 1), //nolint:gosec // ≤ maxReturnLines
			VariantID: l.item.VariantID, SkuSnapshot: l.item.SKU, NameSnapshot: l.item.Name, Quantity: l.qty,
			UnitPrice: l.item.UnitPrice, LineDiscount: l.discount, AllocatedOrderDiscount: l.allocated, NetAmount: l.net,
		}); err != nil {
			return uuid.Nil, fmt.Errorf("ghi dòng đơn trả: %w", err)
		}
	}
	if err := insertHistory(ctx, tx, id, "", "", StatusConfirmed, "", "", a, now); err != nil {
		return uuid.Nil, err
	}
	return id, w.signal(ctx, tx, a.TenantID, Order{ID: id, Code: code})
}

// moveReturnOrder đưa đơn trả hàng của phiếu đã khóa l sang to (delivered khi kho nhận, cancelled khi hủy phiếu), không
// phát sự kiện. Phiếu không có đơn trả (phiếu cũ, đổi hàng, hoàn của hãng) thì không làm gì.
func (w Writer) moveReturnOrder(ctx context.Context, tx pgx.Tx, l lockedReturn, to state.Status, a Actor, now time.Time) error {
	if l.returnOrder == nil {
		return nil
	}
	a.TenantID = l.returnOrder.TenantID
	cur := lockedOrder(*l.returnOrder)
	if err := w.applyTransitionWith(ctx, tx, &cur, to, "", "", transitionOpt{silent: true}, a, now); err != nil {
		return fmt.Errorf("đơn trả sang %s: %w", to, err)
	}
	if to != state.Cancelled {
		return nil
	}
	return setCancelReason(ctx, l.q, &cur, cancelWhy{reason: CancelOther, note: "phiếu trả " + l.r.Code + " đã hủy"})
}

// readReturnLinks đọc liên kết đơn gốc, đơn trả của các đơn ids của người bán sellerID, một câu cho cả trang; đơn không
// có liên kết: không có khóa.
func readReturnLinks(ctx context.Context, q *store.Queries, sellerID uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]ReturnLinks, error) {
	rows, err := q.ReturnLinksOfOrders(ctx, store.ReturnLinksOfOrdersParams{SellerID: sellerID, Ids: ids})
	if err != nil {
		return nil, fmt.Errorf("đọc đơn trả liên quan: %w", err)
	}
	out := make(map[uuid.UUID]ReturnLinks, len(rows))
	for _, r := range rows {
		back := ReturnLinks{Source: &OrderRef{ID: r.OrderID, Code: r.OrderCode}}
		if r.Status != ReturnCancelled {
			back.CollectAmount = -r.RefundAmount
			src := out[r.OrderID]
			src.Returns = append(src.Returns, OrderRef{ID: r.ReturnOrderID, Code: r.ReturnOrderCode})
			out[r.OrderID] = src
		}
		out[r.ReturnOrderID] = back
	}
	return out, nil
}
