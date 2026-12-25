package order

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Tín hiệu của đơn cho bộ chấm luật tự gửi hãng (fulfillment, đề xuất tự gửi 29/11/2026 mục 3, 8; Task 581): phần
// order.Get không trả mà các luật D2–D5, D8, K6, K8 cần. Chỉ đọc.

// DispatchWindows là mốc đầu các cửa sổ thời gian: đơn cùng SĐT tạo SAU SamePhoneSince (K6), đơn cùng xã tạo TỪ
// SameAddressSince (K8).
type DispatchWindows struct {
	SamePhoneSince, SameAddressSince time.Time
}

// DispatchItem là một dòng đơn kèm mẫu của biến thể.
type DispatchItem struct {
	VariantID, ProductID uuid.UUID
	Quantity             int
}

// SameWardOrder là một đơn của khách khác cùng tỉnh, xã giao trong cửa sổ K8. Line là dòng địa chỉ (tự che khi log).
type SameWardOrder struct {
	OrderID, CustomerID uuid.UUID
	Status              string
	Line                logging.Address
}

// DispatchSignals là tín hiệu của một đơn: giá cần xem, các trường đã sửa tay (EditField*), số ghi chú do người tạo
// đơn ghi (ghi chú khách gửi kèm đơn web), loại yêu cầu của khách đang mở, dòng đơn kèm mẫu, số đơn khác chưa gửi hãng
// cùng SĐT, đơn của khách khác cùng xã (tối đa 500, mới nhất trước).
type DispatchSignals struct {
	PriceReview      bool
	EditedFields     []string
	CreatorNotes     int
	OpenRequests     []string
	Items            []DispatchItem
	PendingSamePhone int
	SameWard         []SameWardOrder
}

// ReadDispatchSignals đọc tín hiệu của đơn o (đã đọc bằng Get) trong tx của bên gọi, cùng người bán của đơn. Đơn không
// còn → ErrNotFound. Đơn thiếu tỉnh hay xã giao → SameWard rỗng (bên gọi xét A1).
func ReadDispatchSignals(ctx context.Context, tx pgx.Tx, o Order, w DispatchWindows) (DispatchSignals, error) {
	q := store.New(tx)
	r, err := q.DispatchOrderSignals(ctx, store.DispatchOrderSignalsParams{SellerID: o.SellerID, ID: o.ID})
	if errors.Is(err, pgx.ErrNoRows) {
		return DispatchSignals{}, ErrNotFound
	}
	if err != nil {
		return DispatchSignals{}, fmt.Errorf("đọc tín hiệu đơn: %w", err)
	}
	s := DispatchSignals{
		PriceReview: r.PriceReview, EditedFields: r.EditedFields, CreatorNotes: int(r.CreatorNotes),
		OpenRequests: r.OpenRequests,
	}
	items, err := q.DispatchOrderItems(ctx, store.DispatchOrderItemsParams{SellerID: o.SellerID, OrderID: o.ID})
	if err != nil {
		return DispatchSignals{}, fmt.Errorf("đọc dòng đơn và mẫu: %w", err)
	}
	s.Items = make([]DispatchItem, 0, len(items))
	for _, it := range items {
		s.Items = append(s.Items, DispatchItem{VariantID: it.VariantID, ProductID: it.ProductID, Quantity: int(it.Quantity)})
	}
	n, err := q.DispatchPendingSamePhone(ctx, store.DispatchPendingSamePhoneParams{
		SellerID: o.SellerID, ShipPhone: string(o.ShipPhone), ID: o.ID, Since: w.SamePhoneSince,
	})
	if err != nil {
		return DispatchSignals{}, fmt.Errorf("đếm đơn cùng SĐT: %w", err)
	}
	s.PendingSamePhone = int(n)
	s.SameWard = []SameWardOrder{}
	if o.ShipAddress.ProvinceCode == "" || o.ShipAddress.WardCode == "" {
		return s, nil
	}
	rows, err := q.DispatchSameWardOrders(ctx, store.DispatchSameWardOrdersParams{
		SellerID: o.SellerID, WardCode: o.ShipAddress.WardCode, ProvinceCode: o.ShipAddress.ProvinceCode,
		Since: w.SameAddressSince, CustomerID: o.CustomerID, ID: o.ID,
	})
	if err != nil {
		return DispatchSignals{}, fmt.Errorf("đọc đơn cùng xã: %w", err)
	}
	for _, x := range rows {
		s.SameWard = append(s.SameWard, SameWardOrder{
			OrderID: x.ID, CustomerID: x.CustomerID, Status: x.Status, Line: logging.Address(x.Line),
		})
	}
	return s, nil
}

// ReadStockHeld báo hàng giữ cho đơn o (đã đọc bằng Get) còn đủ (luật H1 của tự gửi hãng, Task 582): đơn có dòng và
// mỗi dòng đơn có đúng một dòng giữ hàng ở trạng thái held, không dòng nào đang giao hay đã dùng. Dòng released không
// tính: đơn mở lại (ADR-51) giữ hàng bằng dòng mới, dòng đã nhả của lần hủy còn lại. Chỉ đọc, không khóa (inventory.ReservationStatesByItems); bên gọi kiểm lại dưới khóa khi gửi hãng.
func ReadStockHeld(ctx context.Context, tx pgx.Tx, o Order) (bool, error) {
	if len(o.Items) == 0 {
		return false, nil
	}
	ids := make([]uuid.UUID, 0, len(o.Items))
	for _, it := range o.Items {
		ids = append(ids, it.ID)
	}
	states, err := inventory.ReservationStatesByItems(ctx, tx, ids)
	if err != nil {
		return false, fmt.Errorf("đọc hàng giữ của đơn: %w", err)
	}
	total := 0
	for _, n := range states {
		total += n
	}
	return states[inventory.StateHeld] == len(ids) && total-states[inventory.StateReleased] == len(ids), nil
}
