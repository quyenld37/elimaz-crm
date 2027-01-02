package spx

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"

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
// phí estimated_shipping_fee. Trùng mã (duplicateOrder; lần trước đã tạo, ví dụ quá giờ; trong fail_list hay ở ret_code của
// lô) → tra 1.3 theo mã và trả đúng vận đơn đó; tra không thấy → không rõ. Lỗi theo bảng mã ở docs/carriers/spx.md: chắc chưa gửi (bọc ErrNotSent), hãng
// từ chối (bọc ErrRejected), còn lại không rõ.
func (a *Adapter) CreateShipment(ctx context.Context, acc fulfillment.Account, r fulfillment.CreateRequest) (fulfillment.CreateResult, error) {
	o, u, err := a.createOrder(acc, r)
	if err != nil {
		return fulfillment.CreateResult{}, fmt.Errorf("tạo vận đơn SPX: %w", err)
	}
	if o.Fulfillment.CollectType == collectPickup {
		ts, id, err := a.pickupWindow(ctx, u, o.BaseInfo.ServiceType)
		if err != nil {
			return fulfillment.CreateResult{}, fmt.Errorf("lấy khung giờ lấy hàng SPX: %w", asNotSent(err))
		}
		o.Fulfillment.PickupTime, o.Fulfillment.PickupRangeID = &ts, &id
	}
	var d batchData
	err = a.call(ctx, kindCreate, "/open/api/v1/order/batch_create_order", createBatch{user: u, Orders: []orderCreate{o}}, &d)
	switch {
	case err != nil && duplicateErr(err): // trùng mã ở cấp lô (một đơn mỗi lô): như trong fail_list
		return a.existing(ctx, acc, r.Code)
	case err != nil:
		return fulfillment.CreateResult{}, fmt.Errorf("tạo vận đơn SPX: %w", err)
	}
	for _, x := range d.Orders {
		if x.OrderID == r.Code && x.TrackingNo != "" {
			fee, ok := money(x.Estimated)
			return fulfillment.CreateResult{TrackingCode: x.TrackingNo, Fee: fee, FeeKnown: ok, Sort: x.or(x.SortInfo)}, nil
		}
	}
	f, ok := findFail(d.FailList, r.Code)
	switch {
	case ok && duplicateOrder(f.RetCode, f.Message):
		return a.existing(ctx, acc, r.Code)
	case ok:
		return fulfillment.CreateResult{}, fmt.Errorf("tạo vận đơn SPX: %w", classifyFail(kindCreate, f))
	}
	return fulfillment.CreateResult{}, fmt.Errorf("tạo vận đơn SPX: %w", afterSend(kindCreate, codeBadReply))
}

// createOrder kiểm (giới hạn, SĐT, mã đơn, địa giới, trường bắt buộc của 1.2) và dựng đơn của 1.2, không gọi mạng.
// Tên, địa chỉ chi tiết người gửi, người nhận ("Y" ở 1.2) rỗng → từ chối spx_missing_field.
func (a *Adapter) createOrder(acc fulfillment.Account, r fulfillment.CreateRequest) (orderCreate, user, error) {
	u, err := userOf(acc)
	if err != nil {
		return orderCreate{}, user{}, err
	}
	switch {
	case strings.TrimSpace(r.Code) == "":
		return orderCreate{}, user{}, missing("mã vận đơn CRM (order_id)")
	case len(r.Code) > maxOrderIDLength:
		return orderCreate{}, user{}, rejected(codeOrderID, "mã vận đơn dài quá 32 ký tự")
	}
	base, err := newOrder(acc, shipment{
		from: r.From, to: r.To, parcel: r.Parcel, cod: r.CODAmount, service: r.Service, options: r.Options, instantOn: a.instant,
	})
	if err != nil {
		return orderCreate{}, user{}, err
	}
	sp, err := phone(r.From.Phone, "người gửi")
	if err != nil {
		return orderCreate{}, user{}, err
	}
	rp, err := phone(cmp.Or(r.To.Phone, r.ReceiverPhone), "người nhận")
	if err != nil {
		return orderCreate{}, user{}, err
	}
	sName, sLine := strings.TrimSpace(r.From.Name), strings.TrimSpace(r.From.Line)
	rName := cmp.Or(strings.TrimSpace(r.To.Name), strings.TrimSpace(r.ReceiverName))
	rLine := cmp.Or(strings.TrimSpace(r.To.Line), strings.TrimSpace(r.Address))
	for _, f := range []struct{ v, what string }{
		{sName, "tên người gửi (sender_name)"},
		{sLine, "số nhà, tên đường của người gửi (sender_detail_address)"},
		{rName, "tên người nhận (deliver_name)"},
		{rLine, "số nhà, tên đường của người nhận (deliver_detail_address)"},
	} {
		if f.v == "" {
			return orderCreate{}, user{}, missing(f.what)
		}
	}
	o := orderCreate{
		OrderID: r.Code, BaseInfo: base.BaseInfo, VasInfo: base.VasInfo,
		SenderInfo:  createSender{senderInfo: base.SenderInfo, Name: sName, Phone: sp, Detail: sLine},
		Fulfillment: createFulfillment{fulfillmentInfo: base.Fulfillment, PaymentRole: paySender},
		DeliverInfo: createDeliver{
			deliverInfo: base.DeliverInfo, Name: rName, Phone: rp, Detail: rLine, Instruction: r.Options.Note,
		},
		ParcelInfo: createParcel{parcelInfo: base.ParcelInfo, ItemName: itemName},
	}
	if r.Options.Payer == payerReceiver {
		o.Fulfillment.PaymentRole = payReceiver
	}
	if o.Fulfillment.Partial == 1 {
		if o.ParcelInfo.Items, err = itemList(r.Items); err != nil {
			return orderCreate{}, user{}, err
		}
	}
	return o, u, nil
}

// duplicateOrder cho biết SPX báo order_id đã dùng: 13103 như tài liệu, hay 13101 kèm "order id duplicate" (API thật,
// 02/01/2027).
func duplicateOrder(ret int, msg string) bool {
	m := strings.ToLower(msg)
	return ret == retDuplicateOrder ||
		ret == retCreateFailed && strings.Contains(m, "order id") && strings.Contains(m, "duplicate")
}

// duplicateErr như duplicateOrder cho lỗi đã phân lớp của cả lô.
func duplicateErr(err error) bool {
	ce, ok := errors.AsType[*fulfillment.CarrierError](err)
	return ok && (ce.Code == code(retDuplicateOrder) || ce.Code == code(retCreateFailed) && duplicateOrder(retCreateFailed, ce.Message))
}

// existing trả vận đơn đã có của order_id code (sau khi SPX báo trùng mã): tra 1.3 thấy → mã SPX (phí không biết lúc này); không thấy
// hay tra lỗi → không rõ (spx_13103_duplicate), chờ người.
func (a *Adapter) existing(ctx context.Context, acc fulfillment.Account, code string) (fulfillment.CreateResult, error) {
	lk, err := a.LookupByCode(ctx, acc, code)
	if err != nil || !lk.Found || lk.TrackingCode == "" {
		return fulfillment.CreateResult{}, fmt.Errorf("tạo vận đơn SPX (mã đã dùng): %w",
			&fulfillment.CarrierError{
				Class: fulfillment.ClassUnknownOutcome, Code: codeDuplicate, Err: errUnknown,
				Message: "SPX báo trùng mã đơn nhưng tra chưa thấy đơn",
			})
	}
	return fulfillment.CreateResult{TrackingCode: lk.TrackingCode}, nil
}
