package fulfillment

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
)

// LoadDispatchFacts đọc dữ kiện để chấm đơn orderID của người bán sellerID (Task 581) trong tx tenant của bên gọi;
// cửa sổ K4, K6, K8 tính lùi từ now theo ngưỡng của s. Không gọi hãng, không khóa: Quote (A2, A3, A6) và StockHeld (H1)
// để nil cho bên gọi điền (Task 582 báo phí, kiểm hàng giữ ngoài transaction này). Khách không còn → Customer nil
// (luật cần khách thành "thiếu dữ liệu"). Đơn không có → order.ErrNotFound; lỗi database trả nguyên (bên gọi coi như
// không chấm được: cần duyệt).
func LoadDispatchFacts(ctx context.Context, tx pgx.Tx, s AutoDispatchSettings, sellerID, orderID uuid.UUID,
	now time.Time,
) (DispatchFacts, error) {
	s = effectiveSettings(s)
	now = now.UTC()
	o, err := order.Get(ctx, tx, sellerID, orderID)
	if err != nil {
		return DispatchFacts{}, fmt.Errorf("đọc đơn để chấm tự gửi: %w", err)
	}
	hours := time.Duration(s.Rules["K6"].Params["hours"]) * time.Hour
	addrDays := time.Duration(s.Rules["K8"].Params["days"]) * 24 * time.Hour
	sig, err := order.ReadDispatchSignals(ctx, tx, o, order.DispatchWindows{
		SamePhoneSince: now.Add(-hours), SameAddressSince: now.Add(-addrDays),
	})
	if err != nil {
		return DispatchFacts{}, fmt.Errorf("đọc tín hiệu đơn để chấm tự gửi: %w", err)
	}
	f := factsOfOrder(o, sig)
	q := store.New(tx)
	if err := loadCustomerFacts(ctx, q, &f, o, sig, now.Add(-time.Duration(s.Rules["K4"].Params["days"])*24*time.Hour)); err != nil {
		return DispatchFacts{}, err
	}
	if o.WarehouseID != uuid.Nil {
		open, err := q.DispatchOpeningOpen(ctx, o.WarehouseID)
		if err != nil {
			return DispatchFacts{}, fmt.Errorf("đọc phiên kiểm kho mở sổ: %w", err)
		}
		f.StocktakeOpen = &open
	}
	if err := loadAccountFacts(ctx, q, &f, o); err != nil {
		return DispatchFacts{}, err
	}
	return f, nil
}

// factsOfOrder chép phần dữ kiện có sẵn trên đơn và tín hiệu của order.
func factsOfOrder(o order.Order, sig order.DispatchSignals) DispatchFacts {
	f := DispatchFacts{
		OrderID: o.ID, Version: o.Version, Status: o.Status, PendingReason: o.PendingReason,
		HasShipment: o.CurrentShipmentID != nil, Channel: o.Channel, OrderType: o.OrderType,
		Replacement: o.ReplacedReturnID != nil, GrandTotal: o.GrandTotal, CODAmount: o.CODAmount,
		PrepaidTotal: o.PrepaidTotal, Subtotal: o.Subtotal, DiscountTotal: o.DiscountTotal,
		ShippingFeeCharged: o.ShippingFee, Phone: o.ShipAddress.Phone, AddressComplete: o.AddressComplete,
		Street: o.ShipAddress.Line, CarrierNote: o.CarrierNote, CustomerNotes: sig.CreatorNotes,
		EditedFields: sig.EditedFields, PriceReview: sig.PriceReview, DuplicateSuspect: o.DuplicateSuspect,
		OpenRequests: sig.OpenRequests, WarehouseID: o.WarehouseID,
	}
	f.Items = make([]DispatchItem, 0, len(sig.Items))
	for _, it := range sig.Items {
		f.Items = append(f.Items, DispatchItem{ProductID: it.ProductID, VariantID: it.VariantID, Quantity: it.Quantity})
	}
	n := sig.PendingSamePhone
	f.PendingSamePhone = &n
	return f
}

// loadCustomerFacts đọc chỉ số, thẻ của khách đơn và của các khách khác cùng khóa địa chỉ (K8), số lần hoàn từ
// returnsSince (K4).
// sameAddressCustomers là các khách (theo thứ tự gặp) của đơn cùng xã có cùng khóa địa chỉ với o, kèm cờ "có đơn đã
// hoàn ở đó"; địa chỉ của o không có khóa thì rỗng.
func sameAddressCustomers(o order.Order, sameWard []order.SameWardOrder) ([]uuid.UUID, map[uuid.UUID]bool) {
	key := AddressKey(o.ShipAddress.ProvinceCode, o.ShipAddress.WardCode, string(o.ShipAddress.Line))
	returned := map[uuid.UUID]bool{}
	ids := []uuid.UUID{}
	if key == "" {
		return ids, returned
	}
	for _, w := range sameWard {
		if AddressKey(o.ShipAddress.ProvinceCode, o.ShipAddress.WardCode, string(w.Line)) != key {
			continue
		}
		if _, seen := returned[w.CustomerID]; !seen {
			ids = append(ids, w.CustomerID)
		}
		returned[w.CustomerID] = returned[w.CustomerID] || w.Status == order.StatusReturned
	}
	return ids, returned
}

func loadCustomerFacts(ctx context.Context, q *store.Queries, f *DispatchFacts, o order.Order,
	sig order.DispatchSignals, returnsSince time.Time,
) error {
	peerOrder, peerReturned := sameAddressCustomers(o, sig.SameWard)
	ids := append([]uuid.UUID{o.CustomerID}, peerOrder...)
	rows, err := q.DispatchCustomerRisk(ctx, ids)
	if err != nil {
		return fmt.Errorf("đọc chỉ số khách để chấm tự gửi: %w", err)
	}
	byID := map[uuid.UUID]store.DispatchCustomerRiskRow{}
	for _, r := range rows {
		byID[r.ID] = r
	}
	customerOf := func(id uuid.UUID) *DispatchCustomer {
		r, ok := byID[id]
		if !ok {
			return nil
		}
		return &DispatchCustomer{Delivered: int(r.DeliveredCount), Returned: int(r.ReturnedCount), Tags: r.Tags}
	}
	if c := customerOf(o.CustomerID); c != nil {
		n, err := q.DispatchRecentReturns(ctx, store.DispatchRecentReturnsParams{
			RootID: byID[o.CustomerID].RootID, Since: returnsSince,
		})
		if err != nil {
			return fmt.Errorf("đếm lần hoàn gần đây: %w", err)
		}
		c.RecentReturns = int(n)
		f.Customer = c
	}
	own, ownOK := byID[o.CustomerID]
	f.AddressPeers = make([]DispatchAddressPeer, 0, len(peerOrder))
	for _, id := range peerOrder {
		if r, ok := byID[id]; ok && ownOK && r.RootID == own.RootID {
			continue // hồ sơ khác của cùng khách (đã gộp): không phải "khách khác"
		}
		f.AddressPeers = append(f.AddressPeers, DispatchAddressPeer{
			CustomerID: id, Returned: peerReturned[id], Customer: customerOf(id),
		})
	}
	f.AddressPeersRead = true
	return nil
}

// loadAccountFacts xác định hãng sẽ gửi: lựa chọn của khách trên web (tài khoản active, hiện trên web, cùng người bán,
// không vấn đề), không có thì tài khoản mặc định của kho (active).
func loadAccountFacts(ctx context.Context, q *store.Queries, f *DispatchFacts, o order.Order) error {
	if ws := o.WebShipping; ws != nil && ws.AccountID != nil {
		f.CarrierKey = ws.CarrierKey
		r, err := getAccount(ctx, q, *ws.AccountID)
		switch {
		case errors.Is(err, ErrAccountNotFound):
			f.AccountAvailable = new(false)
			return nil
		case err != nil:
			return err
		}
		f.CarrierKey, f.AccountID, f.Service = r.CarrierKey, r.ID, ws.Service
		f.AccountAvailable = new(r.SellerID == o.SellerID && r.Status == AccountActive && r.ShowOnWeb && ws.Problem == "")
		return nil
	}
	if o.WarehouseID == uuid.Nil {
		return nil
	}
	rows, err := q.DispatchDefaultAccount(ctx, store.DispatchDefaultAccountParams{SellerID: o.SellerID, WarehouseID: o.WarehouseID})
	if err != nil {
		return fmt.Errorf("đọc tài khoản hãng mặc định của kho: %w", err)
	}
	if len(rows) == 0 {
		return nil
	}
	f.CarrierKey, f.AccountID = rows[0].CarrierKey, rows[0].ID
	f.AccountAvailable = new(rows[0].Status == AccountActive)
	return nil
}
