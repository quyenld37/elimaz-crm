package spx

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

type pickupSlot struct {
	RangeID json.Number `json:"pickup_time_range_id"`
}

type pickupDay struct {
	PickupTime json.Number  `json:"pickup_time"`
	Slots      []pickupSlot `json:"slots"`
}

type pickupBody struct {
	user
	ServiceType int `json:"service_type"`
}

// pickupWindow gọi 1.1 get_pickup_time với service_type của đơn (hỏa tốc có khung riêng, Task 625) ngay trước khi tạo
// (tài liệu: dùng kết quả mới nhất để tránh 10080) và chọn khung đầu của ngày sớm nhất (QĐ-129-7). Không còn khung →
// từ chối spx_no_pickup_slot.
func (a *Adapter) pickupWindow(ctx context.Context, u user, serviceType int) (ts, rangeID int64, err error) {
	var days []pickupDay
	if err := a.call(ctx, kindRead, "/open/api/v1/order/get_pickup_time", pickupBody{user: u, ServiceType: serviceType}, &days); err != nil {
		return 0, 0, err
	}
	type window struct{ ts, id int64 }
	var ws []window
	for _, d := range days {
		t, err := strconv.ParseInt(d.PickupTime.String(), 10, 64)
		if err != nil || t <= 0 || len(d.Slots) == 0 {
			continue
		}
		if id, err := strconv.ParseInt(d.Slots[0].RangeID.String(), 10, 64); err == nil {
			ws = append(ws, window{t, id})
		}
	}
	if len(ws) == 0 {
		return 0, 0, rejected(codeNoPickup, "SPX không còn khung giờ lấy hàng")
	}
	w := slices.MinFunc(ws, func(x, y window) int { return cmp.Compare(x.ts, y.ts) })
	return w.ts, w.id, nil
}

// CreateShipment gọi 1.2 batch_create_order với order_id = r.Code (mã vận đơn CRM; SPX giữ order_id duy nhất),
// service_type theo r.Service ("2" hỏa tốc: mã SPX dạng VN…BU, không bắt đầu "SPX"), item_list từ r.Items khi bật giao
// một phần (Task 625). Hãng
// tới lấy (Options.Pickup) → collect_type 1 với khung của 1.1; không → 2 (drop off). Kết quả: mã SPX (tracking_no),
// phí estimated_shipping_fee. 13103 (mã đã dùng: lần trước đã tạo, ví dụ quá giờ; trong fail_list hay ở ret_code của
// lô) → tra 1.3 theo mã và trả đúng vận đơn đó; tra không thấy → không rõ. Lỗi theo bảng mã ở docs/carriers/spx.md: chắc chưa gửi (bọc ErrNotSent), hãng
// từ chối (bọc ErrRejected), còn lại không rõ.
func (a *Adapter) CreateShipment(ctx context.Context, acc fulfillment.Account, r fulfillment.CreateRequest) (fulfillment.CreateResult, error) {
	o, u, err := a.createOrder(acc, r)
	if err != nil {
		return fulfillment.CreateResult{}, fmt.Errorf("tạo vận đơn SPX: %w", err)
	}
	if r.Options.Pickup {
		ts, id, err := a.pickupWindow(ctx, u, o.BaseInfo.ServiceType)
		if err != nil {
			return fulfillment.CreateResult{}, fmt.Errorf("lấy khung giờ lấy hàng SPX: %w", asNotSent(err))
		}
		o.Fulfillment.PickupTime, o.Fulfillment.PickupRangeID = &ts, &id
	}
	var d batchData
	err = a.call(ctx, kindCreate, "/open/api/v1/order/batch_create_order", batch{user: u, Orders: []order{o}}, &d)
	switch {
	case err != nil && errorCode(err) == code(retDuplicateOrder): // 13103 ở cấp lô (một đơn mỗi lô): như trong fail_list
		return a.existing(ctx, acc, r.Code)
	case err != nil:
		return fulfillment.CreateResult{}, fmt.Errorf("tạo vận đơn SPX: %w", err)
	}
	for _, x := range d.Orders {
		if x.OrderID == r.Code && x.TrackingNo != "" {
			fee, ok := money(x.Estimated)
			return fulfillment.CreateResult{TrackingCode: x.TrackingNo, Fee: fee, FeeKnown: ok}, nil
		}
	}
	f, ok := findFail(d.FailList, r.Code)
	switch {
	case ok && f.RetCode == retDuplicateOrder:
		return a.existing(ctx, acc, r.Code)
	case ok:
		return fulfillment.CreateResult{}, fmt.Errorf("tạo vận đơn SPX: %w", classifyFail(kindCreate, f.RetCode))
	}
	return fulfillment.CreateResult{}, fmt.Errorf("tạo vận đơn SPX: %w", afterSend(kindCreate, codeBadReply))
}

// createOrder kiểm (giới hạn, SĐT, mã đơn, địa giới) và dựng đơn của 1.2, không gọi mạng.
func (*Adapter) createOrder(acc fulfillment.Account, r fulfillment.CreateRequest) (order, user, error) {
	u, err := userOf(acc)
	if err != nil {
		return order{}, user{}, err
	}
	if len(r.Code) > maxOrderIDLength {
		return order{}, user{}, rejected(codeOrderID, "mã vận đơn dài quá 32 ký tự")
	}
	o, err := newOrder(acc, shipment{
		from: r.From, to: r.To, parcel: r.Parcel, cod: r.CODAmount, service: r.Service, options: r.Options,
	})
	if err != nil {
		return order{}, user{}, err
	}
	sp, err := phone(r.From.Phone, "người gửi")
	if err != nil {
		return order{}, user{}, err
	}
	rp, err := phone(cmp.Or(r.To.Phone, r.ReceiverPhone), "người nhận")
	if err != nil {
		return order{}, user{}, err
	}
	o.OrderID = r.Code
	o.SenderInfo.Name, o.SenderInfo.Phone, o.SenderInfo.Detail = r.From.Name, sp, r.From.Line
	o.DeliverInfo.Name, o.DeliverInfo.Phone = cmp.Or(r.To.Name, r.ReceiverName), rp
	o.DeliverInfo.Detail, o.DeliverInfo.Instruction = cmp.Or(r.To.Line, r.Address), r.Options.Note
	o.Fulfillment.PaymentRole = paySender
	if r.Options.Payer == payerReceiver {
		o.Fulfillment.PaymentRole = payReceiver
	}
	o.ParcelInfo.ItemName = itemName
	if o.Fulfillment.Partial == 1 {
		if o.ParcelInfo.Items, err = itemList(r.Items); err != nil {
			return order{}, user{}, err
		}
	}
	return o, u, nil
}

// existing trả vận đơn đã có của order_id code (sau 13103): tra 1.3 thấy → mã SPX (phí không biết lúc này); không thấy
// hay tra lỗi → không rõ (spx_13103_duplicate), chờ người.
func (a *Adapter) existing(ctx context.Context, acc fulfillment.Account, code string) (fulfillment.CreateResult, error) {
	lk, err := a.LookupByCode(ctx, acc, code)
	if err != nil || !lk.Found || lk.TrackingCode == "" {
		return fulfillment.CreateResult{}, fmt.Errorf("tạo vận đơn SPX (mã đã dùng): %w",
			&fulfillment.CarrierError{Class: fulfillment.ClassUnknownOutcome, Code: codeDuplicate, Err: errUnknown})
	}
	return fulfillment.CreateResult{TrackingCode: lk.TrackingCode}, nil
}
