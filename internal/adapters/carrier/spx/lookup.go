package spx

import (
	"context"
	"encoding/json"
	"fmt"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// searchBody là thân 1.3: tra theo mã SPX (tracking_no_list) hay mã của shop (order_id_list).
type searchBody struct {
	user
	TrackingNos []string `json:"tracking_no_list,omitempty"`
	OrderIDs    []string `json:"order_id_list,omitempty"`
}

// searchOrder là một dòng orders của 1.3; chỉ đọc mã, trạng thái và các bước hành trình (sender_info, deliver_info,
// message của bước có tên, SĐT, địa chỉ: không giải).
type searchOrder struct {
	OrderID    string        `json:"order_id"`
	TrackingNo string        `json:"tracking_no"`
	StatusCode string        `json:"status_code"`
	Routes     []searchRoute `json:"routes"`
}

// searchRoute là một bước hành trình: status là tên trạng thái của tài liệu, timestamp là Unix giây.
type searchRoute struct {
	Status     string      `json:"status"`
	StatusCode string      `json:"status_code"`
	Timestamp  json.Number `json:"timestamp"`
}

type searchData struct {
	Orders   []searchOrder `json:"orders"`
	FailList []failItem    `json:"fail_list"`
}

// LookupByCode tra 1.3 batch_search_order theo order_id_list = [code] (mã vận đơn CRM gửi làm order_id lúc tạo):
// thấy → Found, mã SPX, status_code; fail_list 13251 ("order id cannot be found") → chắc chắn không có. Tài liệu nói
// ngay sau khi tạo (≤ 1 s) 1.3 có thể tạm trả 13251; không nguy hiểm vì gửi lại cùng mã ra 13103 và CreateShipment tra
// lại (docs/carriers/spx.md). Trả lời khác (mã lỗi khác, không có dòng nào cho mã) → Inconclusive.
func (a *Adapter) LookupByCode(ctx context.Context, acc fulfillment.Account, code string) (fulfillment.LookupResult, error) {
	u, err := userOf(acc)
	if err != nil {
		return fulfillment.LookupResult{}, fmt.Errorf("tra vận đơn SPX theo mã: %w", err)
	}
	var d searchData
	if err := a.call(ctx, kindRead, "/open/api/v1/order/batch_search_order", searchBody{user: u, OrderIDs: []string{code}}, &d); err != nil {
		return fulfillment.LookupResult{}, fmt.Errorf("tra vận đơn SPX theo mã: %w", err)
	}
	for _, o := range d.Orders {
		if o.OrderID == code && o.TrackingNo != "" {
			return fulfillment.LookupResult{Found: true, TrackingCode: o.TrackingNo, RawStatus: o.StatusCode}, nil
		}
	}
	if f, ok := findFail(d.FailList, code); ok && f.RetCode == retNotFound && len(d.Orders) == 0 {
		return fulfillment.LookupResult{}, nil
	}
	return fulfillment.LookupResult{Inconclusive: true}, nil
}
