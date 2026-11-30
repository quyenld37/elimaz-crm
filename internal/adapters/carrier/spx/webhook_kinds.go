package spx

import (
	"bytes"
	"cmp"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// hook là thân webhook đã đọc thành bảng trường → giá trị thô. Một URL nhận mọi loại thân của SPX (4.1–4.7), nên phân
// loại theo trường có mặt; không có tên, SĐT, địa chỉ, URL nào được đọc ra khỏi thân.
type hook map[string]json.RawMessage

// has: có ít nhất một trong các trường (kể cả giá trị rỗng hay null; SPX gửi trường nào là loại thân đó).
func (h hook) has(keys ...string) bool {
	for _, k := range keys {
		if _, ok := h[k]; ok {
			return true
		}
	}
	return false
}

// str đọc số hay chuỗi JSON thành chuỗi gọn; thiếu, null, kiểu khác → "".
func (h hook) str(key string) string {
	raw := bytes.TrimSpace(h[key])
	if len(raw) == 0 || string(raw) == "null" {
		return ""
	}
	if raw[0] == '"' {
		var s string
		if json.Unmarshal(raw, &s) != nil {
			return ""
		}
		return strings.TrimSpace(s)
	}
	var n json.Number
	if json.Unmarshal(raw, &n) != nil {
		return ""
	}
	return n.String()
}

// Nhóm trường nhận ra loại thân (QĐ-620-6). 4.1 cũng có latest_shipping_fee nhưng luôn có status_code, xét trước 4.6.
var (
	progressKeys = []string{"batch_no", "task_status"}                                                                                 //nolint:gochecknoglobals // bảng hằng
	feedbackKeys = []string{"consignment_no", "r_first_sort_code", "r_third_sort_code", "r_fifth_sort_code", "return_first_sort_code"} //nolint:gochecknoglobals // bảng hằng
	reverseKeys  = []string{"forward_tracking_no", "reverse_tracking_no"}                                                              //nolint:gochecknoglobals // bảng hằng
	evidenceKeys = []string{"epod_list", "epop_list", "epor_list", "epooh_list"}                                                       //nolint:gochecknoglobals // bảng hằng
	feeKeys      = []string{                                                                                                           //nolint:gochecknoglobals // bảng hằng
		"latest_shipping_fee", "latest_chargeable_weight", "latest_actual_weight", "latest_actual_basic_shipping_fee", "latest_actual_cod_service_fee",
		"latest_actual_insurance_service_fee", "latest_actual_high_value_processing_fee", "latest_actual_remote_area_fee",
		"latest_actual_try_on_fee", "latest_actual_partial_delivery_fee", "latest_actual_collect_fee_service_fee",
		"actual_return_shipping_fee", "collect_fee_status", "collect_fee_amount",
	}
)

// SplitWebhook tách thân webhook thành đúng một tín hiệu (hay một dấu Skip), theo loại thân: batch_no, task_status →
// 4.2; ticket_id → 4.5; forward/reverse_tracking_no → 4.4; epod/epop/epor/epooh_list → 4.7; status_code → 4.1;
// consignment_no, r_*_sort_code, return_first_sort_code → 4.3; trường phí riêng → 4.6; còn lại như 4.1.
// 4.2, 4.3 chỉ cho tạo đơn bất đồng bộ 1.6 (CRM không dùng) → Skip, không lỗi. Mọi loại khác chỉ là tín hiệu "tra
// lại" (B10: lõi tra lại 1.3 và 2.2; VC17: không đưa trạng thái, phí, tên, SĐT, URL ra lõi); riêng 4.5 chưa giải
// quyết mang thêm Ticket để lõi mở việc Cần xem. Không phải đối tượng JSON, thiếu mã vận đơn → lỗi.
func (*Adapter) SplitWebhook(raw []byte) ([]fulfillment.WebhookSignal, error) {
	t := bytes.TrimSpace(raw)
	if len(t) == 0 || t[0] != '{' {
		return nil, fmt.Errorf("tách webhook SPX: %w", errWebhookBody)
	}
	var h hook
	if err := json.Unmarshal(t, &h); err != nil {
		return nil, fmt.Errorf("tách webhook SPX: %w", errWebhookBody)
	}
	var sig fulfillment.WebhookSignal
	var err error
	switch {
	case h.has(progressKeys...):
		return []fulfillment.WebhookSignal{{Skip: "order_create_progress"}}, nil
	case h.has("ticket_id"):
		sig, err = h.ticket()
	case h.has(reverseKeys...):
		sig, err = h.reverse()
	case h.has(evidenceKeys...):
		sig, err = h.evidence()
	case h.has("status_code"):
		sig, err = h.tracking()
	case h.has(feedbackKeys...):
		return []fulfillment.WebhookSignal{{Skip: "order_create_feedback"}}, nil
	case h.has(feeKeys...):
		sig, err = h.fee()
	default:
		sig, err = h.tracking()
	}
	if err != nil {
		return nil, fmt.Errorf("tách webhook SPX: %w", err)
	}
	return []fulfillment.WebhookSignal{sig}, nil
}

// tracking là 4.1: TrackingCode = tracking_no, ShipmentCode = order_id (mã vận đơn CRM gửi lúc tạo), EventKey =
// eventKey(mã, status_code, timestamp) — cùng khóa với sự kiện của Track. Thiếu status_code hay timestamp → khóa rỗng
// (lõi chống trùng theo băm thân). Thiếu cả hai mã, status_code không phải số → lỗi.
func (h hook) tracking() (fulfillment.WebhookSignal, error) {
	tracking, ref, err := h.codes("order_id")
	if err != nil {
		return fulfillment.WebhookSignal{}, err
	}
	status, err := webhookStatus(h["status_code"])
	if err != nil {
		return fulfillment.WebhookSignal{}, err
	}
	key := ""
	if at, ok := unixUTC(h.str("timestamp")); ok && status != "" && tracking != "" {
		key = eventKey(tracking, status, at)
	}
	return fulfillment.WebhookSignal{EventKey: key, TrackingCode: tracking, ShipmentCode: ref}, nil
}

// reverse là 4.4: tín hiệu tra lại theo mã chiều đi; lõi chưa có chỗ lưu mã chiều hoàn (QĐ-620-2).
func (h hook) reverse() (fulfillment.WebhookSignal, error) {
	fwd, rev := h.str("forward_tracking_no"), h.str("reverse_tracking_no")
	if fwd == "" {
		return fulfillment.WebhookSignal{}, fmt.Errorf("thiếu mã vận đơn chiều đi: %w", errWebhookBody)
	}
	key := ""
	if rev != "" {
		key = "spx:reverse:" + fwd + ":" + rev
	}
	return fulfillment.WebhookSignal{EventKey: key, TrackingCode: fwd}, nil
}

// ticket là 4.5: khóa spx:ticket:<ticket_id>:<ticket_status>. Phiếu đã giải quyết (3) hay hủy (4) → chỉ tra lại; còn
// lại (tạo 1, đang xem 2, số lạ) → thêm Ticket để lõi mở việc Cần xem (QĐ-620-1). Lý do tạm giữ là câu của hãng: cắt
// 200 ký tự, bỏ hẳn nếu có dãy từ 8 chữ số (phòng SĐT, mã). escalation_er = 1 là Pre-RTS.
func (h hook) ticket() (fulfillment.WebhookSignal, error) {
	tracking, id := h.str("tracking_no"), h.str("ticket_id")
	if tracking == "" || id == "" {
		return fulfillment.WebhookSignal{}, fmt.Errorf("phiếu thiếu mã vận đơn hay mã phiếu: %w", errWebhookBody)
	}
	status, err := webhookStatus(h["ticket_status"])
	if err != nil || status == "" {
		return fulfillment.WebhookSignal{}, fmt.Errorf("ticket_status: %w", errWebhookBody)
	}
	sig := fulfillment.WebhookSignal{EventKey: "spx:ticket:" + id + ":" + status, TrackingCode: tracking}
	if status == "3" || status == "4" {
		return sig, nil
	}
	sig.Ticket = fulfillment.CarrierTicket{
		ID: id, Status: status, ReasonID: h.str("on_hold_reason_id"), Reason: safeReason(h.str("on_hold_reason")),
		PreRTS: h.str("escalation_er") == "1",
	}
	return sig, nil
}

// fee là 4.6: tín hiệu tra lại; phí thật lấy qua 2.2 trong Track, không tin số phí trong thân (QĐ-620-3). Khóa có id
// của thân, thiếu thì dùng timestamp (mẫu của tài liệu không có id).
func (h hook) fee() (fulfillment.WebhookSignal, error) {
	tracking, ref, err := h.codes("order_id")
	if err != nil {
		return fulfillment.WebhookSignal{}, err
	}
	return keyed("spx:fee:", tracking, ref, cmp.Or(h.str("id"), h.str("timestamp"))), nil
}

// evidence là 4.7: tín hiệu tra lại; URL bằng chứng không đưa ra lõi, không tải (SSRF; QĐ-620-4).
func (h hook) evidence() (fulfillment.WebhookSignal, error) {
	tracking, ref, err := h.codes("customer_order_id")
	if err != nil {
		return fulfillment.WebhookSignal{}, err
	}
	return keyed("spx:ep:", tracking, ref, h.str("id")), nil
}

// codes đọc mã SPX (tracking_no) và mã vận đơn CRM (trường refField) của thân; thiếu cả hai → lỗi.
func (h hook) codes(refField string) (tracking, ref string, err error) {
	tracking, ref = h.str("tracking_no"), h.str(refField)
	if tracking == "" && ref == "" {
		return "", "", fmt.Errorf("thiếu mã vận đơn: %w", errWebhookBody)
	}
	return tracking, ref, nil
}

// keyed là tín hiệu tra lại có khóa prefix + mã SPX + ":" + part; thiếu mã SPX hay part → khóa rỗng (lõi chống trùng
// theo băm thân).
func keyed(prefix, tracking, ref, part string) fulfillment.WebhookSignal {
	key := ""
	if tracking != "" && part != "" {
		key = prefix + tracking + ":" + part
	}
	return fulfillment.WebhookSignal{EventKey: key, TrackingCode: tracking, ShipmentCode: ref}
}

const maxReasonRunes = 200

var digitRun = regexp.MustCompile(`[0-9]{8,}`)

// safeReason làm sạch lý do tạm giữ: bỏ hẳn khi có dãy từ 8 chữ số, cắt tối đa 200 ký tự.
func safeReason(s string) string {
	if digitRun.MatchString(s) {
		return ""
	}
	if r := []rune(s); len(r) > maxReasonRunes {
		return string(r[:maxReasonRunes])
	}
	return s
}

// AppWebhook báo SPX gắn một URL webhook cho cả ứng dụng (app-id), không theo tài khoản (4.1–4.7: "bind this URL to the
// APP"): gói đi vào /hooks/spx, tài khoản nhận chỉ theo CARRIER_SPX_APP_ROUTE_KEY (Task 619, fulfillment.AppWebhookAdapter).
func (*Adapter) AppWebhook() bool { return true }
