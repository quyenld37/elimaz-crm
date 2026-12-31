package order

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order/internal/state"
	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/modules/promotion"
)

// reasonReopened là lý do của dòng lịch sử khi mở lại đơn đã hủy.
const reasonReopened = "reopened"

// ReopenInput là một lần mở lại đơn: Version người bấm đã đọc; DropCoupon: bỏ mã giảm giá của đơn (mã không dùng lại
// được nữa); DropPoints: bỏ tiêu điểm (khách không còn đủ điểm, luật đã đổi). Bỏ thì tính lại tổng tiền. KeepCoupon: mã đã
// trả lượt lúc hủy thì giữ nguyên tiền giảm đã ghi trên đơn, không kiểm lại mã, không trừ thêm lượt (khôi phục đơn khi tiền
// khách chuyển về sau lúc hủy, chủ shop 30/12/2026); DropCoupon thắng KeepCoupon.
type ReopenInput struct {
	Version    int64
	DropCoupon bool
	DropPoints bool
	KeepCoupon bool
}

// Reopen đưa đơn id đã hủy của người bán sellerID về confirmed (ADR-51) trong tx của bên gọi; lỗi nào bên gọi cũng lùi
// cả lần. Phần tiền đã thu và khoản hoàn do cash làm: gọi qua cash.Service.ReopenOrder, không gọi thẳng. Thứ tự (ADR-46):
//
//  1. Khóa đơn (không có, đã xóa → ErrNotFound); version khác → ErrVersionConflict; đơn không ở cancelled, là đơn đổi
//     hàng hay có dòng flash sale → ErrInvalidTransition. Khóa dòng đơn.
//  2. Đơn chưa có địa chỉ lấy địa chỉ mặc định của khách; vẫn thiếu → ErrAddressIncomplete.
//  3. Mã giảm giá (nhóm 10): lượt đã trả thì dùng lại theo luật hiện hành (từ chối → *promotion.RejectError); mã giữ lượt
//     khi hủy thì để nguyên; DropCoupon thì bỏ. Điểm đã trả khách lúc hủy: tiêu lại
//     đúng số cũ theo luật hiện hành (lỗi của promotion.SetOrderRedeem); DropPoints thì bỏ. Ghi tiền, phát order.updated.
//  4. Giữ hàng lại (nhóm 11) theo giá, số lượng đang lưu; đơn nhân viên lên được bán âm, đơn khác thiếu hàng →
//     *OutOfStockError.
//  5. Đổi trạng thái (order.confirmed, lịch sử lý do reopened), bỏ lý do hủy, đóng gói về none.
//
// Trả đơn đọc lại như Get.
func (w Writer) Reopen(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID, in ReopenInput, a Actor, now time.Time,
) (Order, error) {
	stock, err := w.stock()
	if err != nil {
		return Order{}, err
	}
	now = now.UTC()
	var filled bool
	out, err := changeLocked(ctx, tx, sellerID, id, in.Version, func(o *Order) error {
		q := store.New(tx)
		if err := checkReopen(ctx, tx, q, o); err != nil {
			return err
		}
		if err := w.fillDefaultAddress(ctx, tx, o, a, now); err != nil {
			return err
		}
		filled = o.AddressFilled
		if !o.AddressComplete {
			return ErrAddressIncomplete
		}
		cur, err := Get(ctx, tx, sellerID, id)
		if err != nil {
			return err
		}
		e := editRun{w: w, stock: stock, tx: tx, q: q, cur: cur, tenant: a.TenantID, a: a, now: now}
		if err := e.reopenMoney(ctx, in); err != nil {
			return err
		}
		o.Version = e.version
		if err := e.reserveAgain(ctx); err != nil {
			return err
		}
		if err := w.applyTransitionWith(ctx, tx, o, state.Confirmed, "", reasonReopened, transitionOpt{reopen: true},
			a, now); err != nil {
			return err
		}
		return clearCancel(ctx, q, o)
	})
	out.AddressFilled = filled && err == nil
	return out, err
}

// checkReopen kiểm đơn o (đã khóa) mở lại được và khóa các dòng đơn.
func checkReopen(ctx context.Context, tx pgx.Tx, q *store.Queries, o *Order) error {
	if o.Status != StatusCancelled || o.CurrentShipmentID != nil {
		return fmt.Errorf("%w: mở lại đơn %s", ErrInvalidTransition, o.Status)
	}
	if o.OrderType != OrderTypeShip {
		return fmt.Errorf("%w: mở lại đơn loại %s", ErrInvalidTransition, o.OrderType)
	}
	if _, err := q.LockOrderItems(ctx, store.LockOrderItemsParams{SellerID: o.SellerID, OrderID: o.ID}); err != nil {
		return fmt.Errorf("khóa dòng đơn: %w", err)
	}
	flash, err := flashLineOf(ctx, tx, o)
	if err != nil {
		return err
	}
	if flash != nil {
		return fmt.Errorf("%w: đơn flash sale không mở lại được", ErrInvalidTransition)
	}
	return nil
}

// reopenMoney dùng lại hay bỏ mã giảm giá, điểm đã tiêu của đơn đã hủy e.cur, tính lại và ghi tiền của đơn (version + 1), phát
// order.updated. Đường của Edit với dòng, giá, phí giữ nguyên; chỉ mã và điểm có thể đổi.
func (e *editRun) reopenMoney(ctx context.Context, in ReopenInput) error {
	if err := attachCampaigns(ctx, e.q, &e.cur); err != nil {
		return err
	}
	code, held, err := e.couponOfCancelled(ctx)
	if err != nil {
		return err
	}
	var req editRequest
	switch {
	case code == "":
	case in.DropCoupon:
		none := ""
		req.coupon = &none
	case !held && !in.KeepCoupon:
		req.coupon, e.sameCoupon = &code, true
	}
	if in.DropPoints {
		req.in.PointsRedeemed = new(int)
	}
	e.redeemAgain = e.cur.PointsRedeemed > 0 && !in.DropPoints
	if held {
		e.p, err = planEdit(e.cur, code, req)
	} else {
		e.p, err = planEdit(e.cur, "", req) // lượt đã trả: đơn không còn giữ mã nào để bỏ
	}
	if err != nil {
		return err
	}
	if in.DropCoupon && code != "" && !held { // tiền giảm cũ còn trên đơn dù lượt đã trả
		e.p.fields = append(e.p.fields, EditFieldCouponCode)
	}
	if e.noCoupon, err = noCouponItems(ctx, e.q, e.cur); err != nil {
		return err
	}
	return e.run(ctx)
}

// couponOfCancelled là mã mà tiền của đơn đã hủy e.cur đang tính, và đơn có còn giữ lượt không (mã tắt
// release_on_cancel). Đơn không còn tiền giảm của mã (đã bỏ mã ở lần mở lại trước) → "".
func (e *editRun) couponOfCancelled(ctx context.Context) (code string, held bool, err error) {
	if e.cur.CouponDiscount == 0 {
		return "", false, nil
	}
	if code, err = promotion.OrderCouponCode(ctx, e.tx, e.cur.ID); err != nil {
		return "", false, fmt.Errorf("mã giảm giá của đơn: %w", err)
	}
	if held, err = promotion.HoldsCoupon(ctx, e.tx, e.cur.ID); err != nil {
		return "", false, fmt.Errorf("lượt mã của đơn: %w", err)
	}
	return code, held, nil
}

// reserveAgain giữ hàng lại cho mọi dòng của đơn e.cur theo variant_id tăng dần (nhóm 11): dòng giữ hàng mới, dòng đã nhả
// giữ nguyên.
func (e *editRun) reserveAgain(ctx context.Context) error {
	lines := make([]inventory.ReserveLine, len(e.cur.Items))
	for i, it := range e.cur.Items {
		lines[i] = inventory.ReserveLine{
			OrderItemID: it.ID, VariantID: it.VariantID, WarehouseID: e.cur.WarehouseID, Qty: it.Qty,
			AllowNegative: e.cur.staffMade(),
		}
	}
	slices.SortFunc(lines, func(x, y inventory.ReserveLine) int { return bytes.Compare(x.VariantID[:], y.VariantID[:]) })
	_, err := e.stock.Reserve(ctx, e.tx, lines, inventory.Actor{Type: e.a.stockKind(), ID: e.a.UserID})
	if ie, ok := errors.AsType[*inventory.InsufficientError](err); ok {
		return e.allShort(ctx, lines, ie)
	}
	if err != nil {
		return fmt.Errorf("giữ hàng của đơn mở lại: %w", err)
	}
	return nil
}

// allShort dựng *OutOfStockError kể đủ món thiếu của đơn mở lại: món first mà Reserve vừa từ chối, và mọi món đứng sau nó
// trong lines (đã xếp theo variant_id; Reserve dừng ở món đầu nên các món sau chưa bị chạm) có thể bán ít hơn số đơn cần.
// Món đứng trước đã giữ được nên không thiếu.
func (e *editRun) allShort(ctx context.Context, lines []inventory.ReserveLine, first *inventory.InsufficientError) error {
	out := &OutOfStockError{VariantID: first.VariantID, Available: first.Available}
	out.Short = append(out.Short, ShortItem{VariantID: first.VariantID, Available: first.Available})
	need := map[uuid.UUID]int32{}
	var ids []uuid.UUID
	for _, l := range lines {
		if bytes.Compare(l.VariantID[:], first.VariantID[:]) <= 0 {
			continue
		}
		if _, seen := need[l.VariantID]; !seen {
			ids = append(ids, l.VariantID)
		}
		need[l.VariantID] += l.Qty
	}
	if len(ids) == 0 {
		return out
	}
	bs, err := inventory.Availability(ctx, e.tx, e.cur.WarehouseID, ids)
	if err != nil {
		return fmt.Errorf("đọc tồn các món còn lại của đơn mở lại: %w", err)
	}
	for _, b := range bs {
		if b.Available < need[b.VariantID] {
			out.Short = append(out.Short, ShortItem{VariantID: b.VariantID, Available: b.Available})
		}
	}
	return out
}

// clearCancel bỏ dấu của lần hủy trên đơn o vừa mở lại.
func clearCancel(ctx context.Context, q *store.Queries, o *Order) error {
	n, err := q.ClearCancelOfReopened(ctx, store.ClearCancelOfReopenedParams{
		SellerID: o.SellerID, ID: o.ID, Version: o.Version,
	})
	if err != nil {
		return fmt.Errorf("bỏ lý do hủy của đơn mở lại: %w", err)
	}
	if n != 1 {
		return fmt.Errorf("%w: bỏ lý do hủy không đúng một dòng", ErrStatusConflict)
	}
	return nil
}
