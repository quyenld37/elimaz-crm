package spx_test

import (
	"errors"
	"testing"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// allCalls là tổng số lời gọi máy chủ giả nhận (mọi thao tác adapter dùng).
func allCalls(e *env) int {
	n := 0
	for _, op := range []string{
		spxtest.OpVerify, spxtest.OpPickup, carriertest.OpQuote, carriertest.OpCreate, spxtest.OpSearch,
		carriertest.OpCancel, carriertest.OpLabels, spxtest.OpFee, spxtest.OpUpdate, spxtest.OpConfirm,
		spxtest.OpAddressFee, spxtest.OpAddress,
	} {
		n += e.srv.Calls(op)
	}
	return n
}

// 2.3 (lỗi thật 30/11, vận đơn SPXVN06215428435B: 11001 "deliver_detail_address can not be null or empty"): gửi
// sender_detail_address và deliver_detail_address là số nhà HIỆN TẠI của người gửi, người nhận đọc từ 1.3 của chính
// đơn (không phải số nhà mới, không lưu). 1.3 trả thiếu một trong hai → chặn trước, chưa gửi (spx_detail_incomplete),
// không gọi 2.3.
func TestEstimateAddressFeeDetail(t *testing.T) {
	e := newEnv(t)
	tracking := created(t, e, "E261201FEE001")
	if _, err := e.ad.EstimateAddressFee(ctx(t), e.acc, tracking, newAddress()); err != nil {
		t.Fatal(err)
	}
	m := lastAddressFee(t, e)
	if m["sender_detail_address"] != e.srv.Detail(tracking, "sender_info", "sender_detail_address") ||
		m["sender_detail_address"] == "" {
		t.Errorf("sender_detail_address = %v", m["sender_detail_address"])
	}
	if cur := e.srv.Detail(tracking, "deliver_info", "deliver_detail_address"); m["deliver_detail_address"] != cur || cur == "" {
		t.Errorf("deliver_detail_address = %v, muốn số nhà hiện tại %v", m["deliver_detail_address"], cur)
	}
	for i, f := range [][2]string{
		{"sender_info", "sender_detail_address"},
		{"deliver_info", "deliver_detail_address"},
		{"sender_info", "sender_state"},
		{"sender_info", "sender_city"},
	} {
		tr := created(t, e, "E261201FEE1"+string(rune('0'+i)))
		e.srv.DropDetail(tr, f[0], f[1])
		n := e.srv.Calls(spxtest.OpAddressFee)
		_, err := e.ad.EstimateAddressFee(ctx(t), e.acc, tr, newAddress())
		carrierErr(t, "1.3 thiếu "+f[1], err, fulfillment.ClassNotSentRetry, "spx_detail_incomplete")
		if e.srv.Calls(spxtest.OpAddressFee) != n {
			t.Errorf("1.3 thiếu %s mà vẫn gọi 2.3", f[1])
		}
	}
}

// checkReadable: câu lý do hiện trên đơn còn nguyên sau bộ che dữ liệu cá nhân (nhân viên biết sai ở người gửi hay nhận).
func checkReadable(t *testing.T, name string, err error) {
	t.Helper()
	ce, ok := errors.AsType[*fulfillment.CarrierError](err)
	if !ok || ce.Message == "" || logging.ScrubText(ce.Message) != ce.Message {
		t.Errorf("%s: lý do hiện trên đơn bị che hay rỗng: %v", name, err)
	}
}

// 1.2: tên, địa chỉ chi tiết người gửi và người nhận là "Y": rỗng (hay chỉ khoảng trắng) → chặn trước, từ chối
// spx_missing_field với câu tiếng Việt, không gọi 1.1 hay 1.2 (trước đây trường omitempty bị bỏ khỏi thân và SPX trả
// 11001). Đơn đủ: thân 1.2 có đủ mọi trường bắt buộc (máy giả kiểm như SPX).
func TestCreateRequiredFields(t *testing.T) {
	e := newEnv(t)
	cases := []struct {
		name string
		edit func(r *fulfillment.CreateRequest)
	}{
		{"tên người gửi", func(r *fulfillment.CreateRequest) { r.From.Name = "  " }},
		{"địa chỉ người gửi", func(r *fulfillment.CreateRequest) { r.From.Line = "" }},
		{"tên người nhận", func(r *fulfillment.CreateRequest) { r.To.Name, r.ReceiverName = "", " " }},
		{"địa chỉ người nhận", func(r *fulfillment.CreateRequest) { r.To.Line, r.Address = "", "" }},
	}
	for i, c := range cases {
		r := createReq(e, "E261201REQ0"+string(rune('0'+i)))
		c.edit(&r)
		_, err := e.ad.CreateShipment(ctx(t), e.acc, r)
		carrierErr(t, c.name, err, fulfillment.ClassRejected, "spx_missing_field")
		checkReadable(t, c.name, err)
	}
	r := createReq(e, "E261201REQ08")
	r.To.Phone = "123"
	_, err := e.ad.CreateShipment(ctx(t), e.acc, r)
	carrierErr(t, "SĐT người nhận", err, fulfillment.ClassRejected, "spx_phone_invalid")
	checkReadable(t, "SĐT người nhận", err)
	if n := allCalls(e); n != 0 {
		t.Errorf("thiếu trường mà vẫn gọi mạng %d lần", n)
	}
	if _, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261201REQ09")); err != nil {
		t.Fatalf("đơn đủ trường: %v", err)
	}
}

// 1.11: nơi nhận mới không có địa chỉ chi tiết → từ chối spx_missing_field, không gọi gì (cả 1.3); 1.3 trả thiếu tên người
// nhận (mà địa chỉ mới không có tên), thiếu bảo hiểm (express_insured_value "Y"), thiếu parcel_item_quantity, thiếu
// SĐT người gửi (dù địa chỉ mới có SĐT nhận), thiếu SĐT người nhận khi địa chỉ mới không có SĐT → chưa gửi spx_detail_incomplete, không gọi 1.11.
func TestUpdateRequiredFields(t *testing.T) {
	e := newEnv(t)
	tracking := created(t, e, "E261201UPD001")
	noLine := newAddress()
	noLine.Line = " "
	n := allCalls(e)
	_, err := e.ad.UpdateAddress(ctx(t), e.acc, tracking, noLine)
	carrierErr(t, "địa chỉ mới rỗng", err, fulfillment.ClassRejected, "spx_missing_field")
	if allCalls(e) != n {
		t.Error("số nhà mới rỗng phải chặn trước mọi lời gọi (cả 1.3)")
	}

	for i, f := range [][2]string{
		{"deliver_info", "deliver_name"},
		{"parcel_info", "express_insured_value"},
		{"parcel_info", "parcel_item_quantity"},
		{"sender_info", "sender_phone"},
	} {
		tr := created(t, e, "E261201UPD1"+string(rune('0'+i)))
		e.srv.DropDetail(tr, f[0], f[1])
		to := newAddress()
		to.Name = ""
		_, err := e.ad.UpdateAddress(ctx(t), e.acc, tr, to)
		carrierErr(t, "1.3 thiếu "+f[1], err, fulfillment.ClassNotSentRetry, "spx_detail_incomplete")
	}
	tr := created(t, e, "E261201UPD19")
	e.srv.DropDetail(tr, "deliver_info", "deliver_phone")
	noPhone := newAddress()
	noPhone.Phone = ""
	_, err = e.ad.UpdateAddress(ctx(t), e.acc, tr, noPhone)
	carrierErr(t, "1.3 thiếu deliver_phone", err, fulfillment.ClassNotSentRetry, "spx_detail_incomplete")
	if n := e.srv.Calls(spxtest.OpUpdate); n != 0 {
		t.Errorf("thiếu trường mà vẫn gọi 1.11 %d lần", n)
	}
}

// Mã vận đơn rỗng (tracking_no, tracking_no_list, order_id_list là "Y" hay là khóa tra) → từ chối spx_no_tracking
// trước mạng ở 1.12 (giao lại, hoàn), 1.3 (tra theo mã CRM; đọc đơn trước 1.11, 2.3), không gọi gì.
func TestEmptyTrackingBlocked(t *testing.T) {
	e := newEnv(t)
	_, err := e.ad.Redeliver(ctx(t), e.acc, "", "")
	carrierErr(t, "giao lại", err, fulfillment.ClassRejected, "spx_no_tracking")
	_, err = e.ad.ReturnToSender(ctx(t), e.acc, " ")
	carrierErr(t, "hoàn", err, fulfillment.ClassRejected, "spx_no_tracking")
	_, err = e.ad.UpdateAddress(ctx(t), e.acc, "", newAddress())
	carrierErr(t, "sửa địa chỉ", err, fulfillment.ClassRejected, "spx_no_tracking")
	_, err = e.ad.EstimateAddressFee(ctx(t), e.acc, "", newAddress())
	carrierErr(t, "ước tính phí", err, fulfillment.ClassRejected, "spx_no_tracking")
	_, err = e.ad.LookupByCode(ctx(t), e.acc, "")
	carrierErr(t, "tra theo mã CRM", err, fulfillment.ClassRejected, "spx_no_tracking")
	if n := allCalls(e); n != 0 {
		t.Errorf("mã rỗng mà vẫn gọi mạng %d lần", n)
	}
}
