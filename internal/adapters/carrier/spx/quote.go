package spx

import (
	"context"
	"encoding/json"
	"fmt"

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
// Breakdown. Chỉ gửi tên địa giới, kiện, tiền, tùy chọn; không gửi tên, SĐT, địa chỉ chi tiết. edt_min/edt_max chưa rõ
// đơn vị → ExpectedDays 0.
func (a *Adapter) Quote(ctx context.Context, acc fulfillment.Account, in fulfillment.QuoteInput) ([]fulfillment.QuoteResult, error) {
	u, err := userOf(acc)
	if err != nil {
		return nil, fmt.Errorf("báo phí SPX: %w", err)
	}
	o, err := newOrder(acc, shipment{
		from: in.From, to: in.To, parcel: in.Parcel, cod: in.COD, service: in.Service, options: in.Options,
	})
	if err != nil {
		return nil, fmt.Errorf("báo phí SPX: %w", err)
	}
	var d batchData
	if err := a.call(ctx, kindQuote, "/open/api/v1/order/batch_check_order", batch{user: u, Orders: []order{o}}, &d); err != nil {
		return nil, fmt.Errorf("báo phí SPX: %w", err)
	}
	if len(d.Orders) != 1 {
		if len(d.FailList) > 0 { // một đơn mỗi lô: dòng lỗi là của đơn đó
			return nil, fmt.Errorf("báo phí SPX: %w", classifyFail(kindQuote, d.FailList[0].RetCode))
		}
		return nil, fmt.Errorf("báo phí SPX: %w", afterSend(kindQuote, codeBadReply))
	}
	total, ok := money(d.Orders[0].Estimated)
	if !ok {
		return nil, fmt.Errorf("báo phí SPX: %w", afterSend(kindQuote, codeBadReply))
	}
	return []fulfillment.QuoteResult{{
		Service: serviceCode, ServiceName: serviceName, Total: total, Breakdown: d.Orders[0].breakdown(),
	}}, nil
}
