package spx

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// searchBody là thân 1.3: tra theo mã SPX (tracking_no_list) hay mã của shop (order_id_list).
type searchBody struct {
	user
	TrackingNos []string `json:"tracking_no_list,omitempty"`
	OrderIDs    []string `json:"order_id_list,omitempty"`
}

// searchOrder là một dòng orders của 1.3; chỉ đọc mã, trạng thái, các bước hành trình và phần giao một phần
// (allow_partial_delivery, số lượng của item_list và delivered_item_list; Task 625) — sender_info, deliver_info,
// không giải; message của bước có thể có tên, SĐT: chỉ dùng để tách tên kho (stationOf).
type searchOrder struct {
	OrderID     string        `json:"order_id"`
	TrackingNo  string        `json:"tracking_no"`
	StatusCode  string        `json:"status_code"`
	Routes      []searchRoute `json:"routes"`
	SortInfo    sortCodes     `json:"sort_code_info"`
	Fulfillment struct {
		Partial json.Number `json:"allow_partial_delivery"`
	} `json:"fulfillment_info"`
	ParcelInfo struct {
		Items     []itemQty `json:"item_list"`
		Delivered []itemQty `json:"delivered_item_list"`
	} `json:"parcel_info"`
}

// sortCodes là mã chia SPX in trên nhãn (đối chiếu nhãn và 1.3 thật, docs/carriers/spx.md): ô lớn bên trái, ô bên phải,
// ô dưới mã QR.
type sortCodes struct {
	First  sortCode `json:"r_first_sort_code"`
	Third  sortCode `json:"r_third_sort_code"`
	Return sortCode `json:"return_first_sort_code"`
}

// sortCode nhận cả chuỗi lẫn số, dạng khác coi như không có: mã chỉ để in, không được làm hỏng việc đọc phản hồi tạo đơn.
type sortCode string

func (c *sortCode) UnmarshalJSON(b []byte) error {
	var s string
	var n json.Number
	switch {
	case json.Unmarshal(b, &s) == nil:
		*c = sortCode(s)
	case json.Unmarshal(b, &n) == nil:
		*c = sortCode(n)
	default:
		*c = ""
	}
	return nil
}

// or lấy từng mã của c, mã nào trống thì lấy ở b.
func (c sortCodes) or(b sortCodes) fulfillment.SortCodes {
	return fulfillment.SortCodes{
		Sort: string(cmp.Or(c.First, b.First)), Zone: string(cmp.Or(c.Third, b.Third)), Return: string(cmp.Or(c.Return, b.Return)),
	}
}

// itemQty là số lượng của một món trong item_list, delivered_item_list (1.3).
type itemQty struct {
	Quantity json.Number `json:"item_quantity"`
}

// partialDelivered: đơn bật giao một phần (allow_partial_delivery 1), đang 4001, delivered_item_list không rỗng và
// tổng số lượng đã giao nhỏ hơn tổng số lượng item_list (QĐ-625-7). Tài liệu không mô tả delivered_item_list: rỗng hay
// số không đọc được → false (coi như giao đủ như trước, không đoán).
func partialDelivered(o searchOrder) bool {
	if o.Fulfillment.Partial.String() != "1" || o.StatusCode != statusDelivered || len(o.ParcelInfo.Delivered) == 0 {
		return false
	}
	got, okGot := sumQty(o.ParcelInfo.Delivered)
	all, okAll := sumQty(o.ParcelInfo.Items)
	return okGot && okAll && got < all
}

// sumQty cộng item_quantity (số nguyên ≥ 0); có món đọc không được → false.
func sumQty(items []itemQty) (int64, bool) {
	var n int64
	for _, it := range items {
		v, err := strconv.ParseInt(it.Quantity.String(), 10, 64)
		if err != nil || v < 0 {
			return 0, false
		}
		n += v
	}
	return n, true
}

// searchRoute là một bước hành trình: status là tên trạng thái của tài liệu, timestamp là Unix giây, message là câu viết cho
// người nhận (chỉ qua stationOf, không chép đi đâu).
type searchRoute struct {
	Status     string      `json:"status"`
	StatusCode string      `json:"status_code"`
	Message    string      `json:"message"`
	Timestamp  json.Number `json:"timestamp"`
}

type searchData struct {
	Orders   []searchOrder `json:"orders"`
	FailList []failItem    `json:"fail_list"`
}

// LookupByCode tra 1.3 batch_search_order theo order_id_list = [code] (mã vận đơn CRM gửi làm order_id lúc tạo):
// thấy → Found, mã SPX, status_code; fail_list 13251 ("order id cannot be found") → chắc chắn không có. Tài liệu nói
// ngay sau khi tạo (≤ 1 s) 1.3 có thể tạm trả 13251; không nguy hiểm vì gửi lại cùng mã ra 13103 và CreateShipment tra
// lại (docs/carriers/spx.md). Mã rỗng → từ chối trước mạng. Trả lời khác (mã lỗi khác, không có dòng nào cho mã) → Inconclusive.
func (a *Adapter) LookupByCode(ctx context.Context, acc fulfillment.Account, code string) (fulfillment.LookupResult, error) {
	if strings.TrimSpace(code) == "" { // order_id_list là khóa tra duy nhất
		return fulfillment.LookupResult{}, fmt.Errorf("tra vận đơn SPX theo mã: %w",
			rejected(codeNoTracking, "thiếu mã vận đơn CRM"))
	}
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
