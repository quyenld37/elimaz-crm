package spx

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Mã trạng thái (G-Order status code) mà adapter xử lý riêng ngoài MapCanonical.
const (
	statusPending      = "1001"
	statusPickupFailed = "5001"
	statusCancelled    = "7001"
)

// search tra một đơn bằng 1.3: theo mã SPX tracking khi có, không thì theo mã của shop ref (order_id). Thấy → dòng
// orders của đơn đó; fail_list 13251 → chưa gửi spx_13251 (tài liệu: ngay sau khi tạo 1.3 có thể tạm chưa thấy; lệnh
// tra lại sau); mã lỗi khác theo classifyFail; trả lời không có dòng nào cho mã → chưa gửi bad_reply. Hai mã rỗng →
// từ chối, không gọi mạng.
func (a *Adapter) search(ctx context.Context, u user, tracking, ref string) (searchOrder, error) {
	body := searchBody{user: u}
	switch {
	case tracking != "":
		body.TrackingNos = []string{tracking}
	case ref != "":
		body.OrderIDs = []string{ref}
	default:
		return searchOrder{}, rejected(codeNoTracking, "thiếu mã vận đơn SPX và mã vận đơn CRM")
	}
	var d searchData
	if err := a.call(ctx, kindRead, "/open/api/v1/order/batch_search_order", body, &d); err != nil {
		return searchOrder{}, err
	}
	for _, o := range d.Orders {
		if (tracking != "" && o.TrackingNo == tracking) || (tracking == "" && o.OrderID == ref) {
			return o, nil
		}
	}
	f, ok := failOf(d.FailList, tracking)
	if tracking == "" {
		f, ok = findFail(d.FailList, ref)
	}
	switch {
	case !ok:
		return searchOrder{}, notSent(codeBadReply)
	case f.RetCode == retNotFound:
		return searchOrder{}, notSent(code(retNotFound))
	}
	return searchOrder{}, classifyFail(kindRead, f)
}

// Track đọc hành trình bằng 1.3 (theo mã SPX, hay mã vận đơn CRM khi chưa có mã SPX): mỗi bước của routes là một
// sự kiện — RawStatus = status_code, Canonical theo MapCanonical (mã mơ hồ giữ unknown), OccurredAt = timestamp (Unix
// giây) đổi sang UTC, SubStatus = tên trạng thái của tài liệu, Key = eventKey; message của bước chỉ lấy tên kho
// (stationOf), không chép câu (có thể có tên, SĐT). Bước thiếu mã hay thời điểm bị bỏ; bước trùng khóa chỉ giữ một. Đơn giao một phần (partialDelivered:
// delivered_item_list ít hơn item_list) → bước 4001 là CanonPartiallyDelivered (anomaly partial_reported, Task 625). FeeActual, ReturnFeeActual = phí thực
// tế, phí hoàn của 2.2 (actualFee); CODCollected nil (SPX không có API đối soát COD).
func (a *Adapter) Track(ctx context.Context, acc fulfillment.Account, trackingCode, shipmentCode string) (fulfillment.Tracking, error) {
	u, err := userOf(acc)
	if err != nil {
		return fulfillment.Tracking{}, fmt.Errorf("tra hành trình SPX: %w", err)
	}
	o, err := a.search(ctx, u, trackingCode, shipmentCode)
	if err != nil {
		return fulfillment.Tracking{}, fmt.Errorf("tra hành trình SPX: %w", err)
	}
	tr := fulfillment.Tracking{TrackingCode: o.TrackingNo, Sort: o.SortInfo.or(sortCodes{})}
	partial := partialDelivered(o)
	seen := map[string]bool{}
	for _, r := range o.Routes {
		at, ok := unixUTC(r.Timestamp.String())
		if r.StatusCode == "" || !ok {
			continue
		}
		key := eventKey(o.TrackingNo, r.StatusCode, at)
		if seen[key] {
			continue
		}
		seen[key] = true
		canon, _ := a.MapCanonical(r.StatusCode)
		if partial && r.StatusCode == statusDelivered {
			canon = fulfillment.CanonPartiallyDelivered // hãng báo giao một phần: "Cần xem", người ghi (Q-15)
		}
		station, heading := stationOf(r.Message)
		tr.Events = append(tr.Events, fulfillment.CarrierEvent{
			Key: key, RawStatus: r.StatusCode, Canonical: canon, SubStatus: r.Status, OccurredAt: at,
			Station: station, Heading: heading,
		})
	}
	if o.StatusCode != statusPending && o.StatusCode != statusCancelled {
		tr.FeeActual, tr.ReturnFeeActual = a.actualFee(ctx, u, o.TrackingNo)
	}
	return tr, nil
}

// GetStatus đọc trạng thái hiện tại bằng 1.3 theo mã SPX: RawStatus = status_code của đơn, OccurredAt = bước mới nhất
// có cùng mã (không có → bước mới nhất; không bước nào → zero), EventKey = khóa của bước đó (trùng khóa sự kiện của
// Track), hay spx:<mã>:<status_code> khi không có thời điểm.
func (a *Adapter) GetStatus(ctx context.Context, acc fulfillment.Account, trackingCode string) (fulfillment.StatusResult, error) {
	if trackingCode == "" {
		return fulfillment.StatusResult{}, fmt.Errorf("đọc trạng thái SPX: %w", rejected(codeNoTracking, "thiếu mã vận đơn SPX"))
	}
	u, err := userOf(acc)
	if err != nil {
		return fulfillment.StatusResult{}, fmt.Errorf("đọc trạng thái SPX: %w", err)
	}
	o, err := a.search(ctx, u, trackingCode, "")
	if err != nil {
		return fulfillment.StatusResult{}, fmt.Errorf("đọc trạng thái SPX: %w", err)
	}
	if o.StatusCode == "" {
		return fulfillment.StatusResult{}, fmt.Errorf("đọc trạng thái SPX: %w", notSent(codeBadReply))
	}
	var same, last time.Time
	for _, r := range o.Routes {
		at, ok := unixUTC(r.Timestamp.String())
		if !ok {
			continue
		}
		if at.After(last) {
			last = at
		}
		if r.StatusCode == o.StatusCode && at.After(same) {
			same = at
		}
	}
	if same.IsZero() {
		same = last
	}
	st := fulfillment.StatusResult{RawStatus: o.StatusCode, OccurredAt: same, EventKey: "spx:" + o.TrackingNo + ":" + o.StatusCode}
	if !same.IsZero() {
		st.EventKey = eventKey(o.TrackingNo, o.StatusCode, same)
	}
	return st, nil
}

// eventKey là khóa sự kiện "spx:<mã SPX>:<status_code>:<thời điểm UTC RFC 3339>", chung cho Track, GetStatus và
// SplitWebhook (cùng sự kiện qua hai đường → cùng khóa).
func eventKey(tracking, status string, at time.Time) string {
	return "spx:" + tracking + ":" + status + ":" + at.UTC().Format(time.RFC3339)
}

// unixUTC đọc thời điểm Unix giây dương (số nguyên) → UTC.
func unixUTC(s string) (time.Time, bool) {
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil || n <= 0 {
		return time.Time{}, false
	}
	return time.Unix(n, 0).UTC(), true
}

type feeData struct {
	Orders []struct {
		TrackingNo string `json:"tracking_no"`
		FeeInfo    struct {
			ActualShippingFee json.Number `json:"actual_shipping_fee"`
			ReturnShippingFee json.Number `json:"return_shipping_fee"`
		} `json:"fee_info"`
	} `json:"orders"`
}

// actualFee đọc phí thực tế và phí hoàn (fee_info.actual_shipping_fee, fee_info.return_shipping_fee của 2.2
// batch_get_asf) của vận đơn tracking (rỗng → không gọi), làm tròn về đồng. Phí là phần phụ của lần tra hành trình:
// 2.2 lỗi, không có dòng cho mã → cả hai nil; phí 0 (hãng chưa tính; phí hoàn chỉ có khi hàng đã hoàn) hay không đọc được → nil (chưa
// báo; lần tra sau đọc lại), không làm hỏng hành trình.
func (a *Adapter) actualFee(ctx context.Context, u user, tracking string) (fee, returnFee *int64) {
	if tracking == "" { // tracking_no_list "Y": 1.3 chưa có mã SPX → chưa báo phí, không gọi 2.2
		return nil, nil
	}
	var d feeData
	if err := a.call(ctx, kindRead, "/open/api/v1/order/batch_get_asf", trackingBody{user: u, TrackingNos: []string{tracking}}, &d); err != nil {
		return nil, nil
	}
	for _, o := range d.Orders {
		if o.TrackingNo != tracking {
			continue
		}
		return positive(o.FeeInfo.ActualShippingFee), positive(o.FeeInfo.ReturnShippingFee)
	}
	return nil, nil
}

// positive: số tiền n (đồng, làm tròn) khi đọc được và > 0, không thì nil.
func positive(n json.Number) *int64 {
	if v, ok := money(n); ok && v > 0 {
		return &v
	}
	return nil
}
