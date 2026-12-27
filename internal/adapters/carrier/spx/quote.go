package spx

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// feeOrder là một đơn trong data.orders của 2.1 và 1.2 (phản hồi thật có thêm trường ngoài tài liệu, có trường null:
// trường lạ bị bỏ, null giữ rỗng).
type feeOrder struct {
	OrderID     string      `json:"order_id"`
	TrackingNo  string      `json:"tracking_no"`
	Estimated   json.Number `json:"estimated_shipping_fee"`
	Basic       json.Number `json:"basic_shipping_fee"`
	COD         json.Number `json:"cod_service_fee"`
	HighValue   json.Number `json:"high_value_processing_fee"`
	VAT         json.Number `json:"vat_fee"`
	Voucher     json.Number `json:"voucher_shipping_fee"`
	CollectFee  json.Number `json:"collect_fee_service_fee"`
	Partial     json.Number `json:"partial_delivery_service_fee"`
	TryOn       json.Number `json:"try_on_service_fee"`
	MutualCheck json.Number `json:"mutual_check_service_fee"`
	// Mã chia chỉ có ở 1.2: tài liệu để thẳng trong đơn, 1.3 thật để trong sort_code_info; đọc cả hai chỗ.
	sortCodes
	SortInfo sortCodes `json:"sort_code_info"`
}

type batchData struct {
	Orders   []feeOrder `json:"orders"`
	FailList []failItem `json:"fail_list"`
}

// breakdown là các phần phí hãng báo (bỏ phần không có).
func (f feeOrder) breakdown() map[string]int64 {
	out := map[string]int64{}
	for k, n := range map[string]json.Number{
		"basic": f.Basic, "cod": f.COD, "high_value": f.HighValue, "vat": f.VAT, "voucher": f.Voucher,
		"collect_fee": f.CollectFee, "partial_delivery": f.Partial, "try_on": f.TryOn, "mutual_check": f.MutualCheck,
	} {
		if v, ok := money(n); ok {
			out[k] = v
		}
	}
	return out
}

// Quote báo phí bằng 2.1 batch_check_order (một đơn mỗi lô): Total = estimated_shipping_fee, các phần phí vào
// Breakdown (gồm partial_delivery khi bật giao một phần). Chỉ gửi tên địa giới, kiện, tiền, tùy chọn; không gửi tên,
// SĐT, địa chỉ chi tiết. edt_min/edt_max chưa rõ đơn vị → ExpectedDays 0. Dịch vụ (Task 625, QĐ-625-2): in.Service
// "1" hay "2" → chỉ dịch vụ đó; rỗng → tiêu chuẩn, rồi hỏa tốc khi đơn hợp hỏa tốc (checkInstant: không COD, không cho
// thử, không thu phí khi từ chối, không giao một phần); hỏa tốc lỗi (13051 khác vùng hay lỗi khác) chỉ bỏ dòng hỏa
// tốc. Tiêu chuẩn lỗi → lỗi, không hỏi hỏa tốc.
func (a *Adapter) Quote(ctx context.Context, acc fulfillment.Account, in fulfillment.QuoteInput) ([]fulfillment.QuoteResult, error) {
	u, err := userOf(acc)
	if err != nil {
		return nil, fmt.Errorf("báo phí SPX: %w", err)
	}
	s := shipment{from: in.From, to: in.To, parcel: in.Parcel, cod: in.COD, service: in.Service, options: in.Options, instantOn: a.instant}
	if in.Service != "" {
		r, err := a.quoteOne(ctx, acc, u, s)
		if err != nil {
			return nil, err
		}
		return []fulfillment.QuoteResult{r}, nil
	}
	s.service = serviceCode
	std, err := a.quoteOne(ctx, acc, u, s)
	if err != nil {
		return nil, err
	}
	out := []fulfillment.QuoteResult{std}
	if s.service = serviceCodeInstant; a.instant && checkInstant(s) == nil {
		if ictx, cancel, ok := instantCtx(ctx); ok {
			if r, err := a.quoteOne(ictx, acc, u, s); err == nil {
				out = append(out, r)
			}
			cancel()
		}
	}
	return out, nil
}

// minInstantBudget: còn ít hơn chừng này tới hạn của bên gọi thì không hỏi hỏa tốc.
const minInstantBudget = 200 * time.Millisecond

// instantCtx là hạn con của lần hỏi hỏa tốc khi không chỉ định dịch vụ: một nửa thời gian còn lại tới hạn của bên
// gọi, để hỏa tốc treo không kéo cả lần báo phí qua hạn (bên gọi coi trả sau hạn là quá giờ và bỏ cả dòng tiêu chuẩn
// đã có — QĐ-625-2: hỏa tốc lỗi chỉ bỏ dòng hỏa tốc). ok false: không còn đủ thời gian, bỏ hỏi hỏa tốc.
func instantCtx(ctx context.Context) (context.Context, context.CancelFunc, bool) {
	dl, has := ctx.Deadline()
	if !has {
		c, cancel := context.WithCancel(ctx)
		return c, cancel, true
	}
	left := time.Until(dl)
	if left < minInstantBudget {
		return nil, nil, false
	}
	c, cancel := context.WithTimeout(ctx, left/2)
	return c, cancel, true
}

// quoteOne báo phí một dịch vụ s.service bằng 2.1.
func (a *Adapter) quoteOne(ctx context.Context, acc fulfillment.Account, u user, s shipment) (fulfillment.QuoteResult, error) {
	o, err := newOrder(acc, s)
	if err != nil {
		return fulfillment.QuoteResult{}, fmt.Errorf("báo phí SPX: %w", err)
	}
	if o.BaseInfo.ServiceType == serviceInstant { // hỏa tốc: collect_type 1 kèm khung giờ 1.1 của service_type 2
		ts, id, err := a.pickupWindow(ctx, u, serviceInstant)
		if err != nil {
			return fulfillment.QuoteResult{}, fmt.Errorf("báo phí SPX: %w", err)
		}
		o.Fulfillment.PickupTime, o.Fulfillment.PickupRangeID = &ts, &id
	}
	var d batchData
	if err := a.call(ctx, kindQuote, "/open/api/v1/order/batch_check_order", batch{user: u, Orders: []order{o}}, &d); err != nil {
		return fulfillment.QuoteResult{}, fmt.Errorf("báo phí SPX: %w", err)
	}
	if len(d.Orders) != 1 {
		if len(d.FailList) > 0 { // một đơn mỗi lô: dòng lỗi là của đơn đó
			return fulfillment.QuoteResult{}, fmt.Errorf("báo phí SPX: %w", classifyFail(kindQuote, d.FailList[0]))
		}
		return fulfillment.QuoteResult{}, fmt.Errorf("báo phí SPX: %w", afterSend(kindQuote, codeBadReply))
	}
	total, ok := money(d.Orders[0].Estimated)
	if !ok {
		return fulfillment.QuoteResult{}, fmt.Errorf("báo phí SPX: %w", afterSend(kindQuote, codeBadReply))
	}
	r := fulfillment.QuoteResult{Service: serviceCode, ServiceName: serviceName, Total: total, Breakdown: d.Orders[0].breakdown()}
	if o.BaseInfo.ServiceType == serviceInstant {
		r.Service, r.ServiceName, r.Express = serviceCodeInstant, serviceNameInstant, true
	}
	return r, nil
}
