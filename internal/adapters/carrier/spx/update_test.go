package spx_test

import (
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// updateMandatory là trường bắt buộc (Y) của 1.11 Update Order V2 theo nhóm (cộng các trường N mà CRM luôn gửi lại);
// tài liệu: mọi trường phải gửi, thiếu bị ghi đè 0.
func updateMandatory() map[string][]string {
	return map[string][]string{
		"base_info":        {"service_type"},
		"sender_info":      {"sender_state", "sender_city", "sender_name", "sender_phone", "sender_detail_address"},
		"fulfillment_info": {"payment_role", "cod_collection", "cod_amount", "high_value_processing_collection", "collect_type", "pickup_time", "pickup_time_range_id", "allow_mutual_check", "allow_try_on", "allow_partial_delivery"},
		"deliver_info":     {"deliver_state", "deliver_city", "deliver_district", "deliver_name", "deliver_phone", "deliver_detail_address", "deliver_instruction"},
		"parcel_info":      {"parcel_weight", "parcel_item_name", "parcel_item_quantity", "express_insured_value", "item_list"},
	}
}

type updateSent struct {
	UserID     int64                      `json:"user_id"`
	UserSecret string                     `json:"user_secret"`
	Order      map[string]json.RawMessage `json:"order"`
}

// lastUpdate đọc thân 1.11 cuối cùng máy chủ nhận: tracking_no, order_id và các nhóm dạng map.
func lastUpdate(t *testing.T, e *env) (updateSent, map[string]map[string]any) {
	t.Helper()
	rs := e.srv.Requests(spxtest.OpUpdate)
	if len(rs) == 0 {
		t.Fatal("máy chủ không nhận 1.11")
	}
	var b updateSent
	if err := json.Unmarshal(rs[len(rs)-1].Body, &b); err != nil {
		t.Fatalf("thân 1.11: %v", err)
	}
	groups := map[string]map[string]any{}
	for g := range updateMandatory() {
		var m map[string]any
		if err := json.Unmarshal(b.Order[g], &m); err != nil {
			t.Fatalf("nhóm %s: %v", g, err)
		}
		groups[g] = m
	}
	return b, groups
}

// newAddress là địa chỉ mới mẫu: Hà Nội / Phường Ba Đình (khác nơi nhận của createReq), SĐT mới.
func newAddress() fulfillment.Address {
	return fulfillment.Address{Name: "Khách Thử", Phone: "0987000111", Line: "99 Trần Hưng Đạo", ProvinceCode: "01", WardCode: "00004"}
}

func created(t *testing.T, e *env, code string) string {
	t.Helper()
	res, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, code))
	if err != nil || res.TrackingCode == "" {
		t.Fatalf("tạo: %+v %v", res, err)
	}
	return res.TrackingCode
}

// Trước khi lấy hàng (1001): UpdateAddress đọc đủ đơn bằng 1.3 (tracking_no_list), gửi 1.11 v2 với MỌI trường bắt
// buộc lấy từ 1.3, chỉ thay phần giao hàng (tỉnh/phường tên SPX, district rỗng vì địa chỉ 2 cấp, địa chỉ chi tiết,
// SĐT dạng 9 số của 1.11); tiền COD, bảo hiểm, cách lấy hàng, khung lấy hàng giữ đúng giá trị SPX trả; gửi
// *_address_version = 2 (gọi thật 30/11), không gửi vas_info. Kết quả UpdateDone; 1.3 sau đó thấy địa chỉ mới.
func TestUpdateAddressBeforePickup(t *testing.T) {
	e := newEnv(t)
	tracking := created(t, e, "E261130UPD001")
	res, err := e.ad.UpdateAddress(ctx(t), e.acc, tracking, newAddress())
	if err != nil || res != fulfillment.UpdateDone {
		t.Fatalf("UpdateAddress = %q %v", res, err)
	}
	var search struct {
		TrackingNos []string `json:"tracking_no_list"`
	}
	if err := json.Unmarshal(e.srv.Requests(spxtest.OpSearch)[0].Body, &search); err != nil || len(search.TrackingNos) != 1 || search.TrackingNos[0] != tracking {
		t.Errorf("1.3 trước khi sửa: %+v %v", search, err)
	}
	checkUpdateBody(t, e, tracking)
	if got := e.srv.Detail(tracking, "deliver_info", "deliver_detail_address"); got != "99 Trần Hưng Đạo" {
		t.Errorf("máy chủ giả sau khi sửa: %v", got)
	}
	// Địa chỉ, SĐT, tên không đổi → không gọi 1.11 (tài liệu: tối đa 3 lần sửa), UpdateDone.
	n := e.srv.Calls(spxtest.OpUpdate)
	if res, err := e.ad.UpdateAddress(ctx(t), e.acc, tracking, newAddress()); err != nil || res != fulfillment.UpdateDone {
		t.Errorf("không đổi gì: %q %v", res, err)
	}
	if e.srv.Calls(spxtest.OpUpdate) != n {
		t.Error("không đổi gì mà vẫn gọi 1.11")
	}
}

// checkUpdateBody kiểm thân 1.11 cuối của vận đơn tracking (ca TestUpdateAddressBeforePickup).
func checkUpdateBody(t *testing.T, e *env, tracking string) {
	t.Helper()
	b, g := lastUpdate(t, e)
	if b.UserID != testUserID || b.UserSecret != testUserSecret || string(b.Order["tracking_no"]) != `"`+tracking+`"` ||
		string(b.Order["order_id"]) != `"E261130UPD001"` {
		t.Errorf("khóa, mã: %d %s %s", b.UserID, b.Order["tracking_no"], b.Order["order_id"])
	}
	checkMandatory(t, g)
	d, f, p, s := g["deliver_info"], g["fulfillment_info"], g["parcel_info"], g["sender_info"]
	if d["deliver_state"] != "Thành phố Hà Nội" || d["deliver_city"] != "Phường Ba Đình" || d["deliver_district"] != "" ||
		d["deliver_detail_address"] != "99 Trần Hưng Đạo" || d["deliver_phone"] != "987000111" || d["deliver_name"] != "Khách Thử" ||
		d["deliver_instruction"] != "Gọi trước" {
		t.Errorf("deliver_info = %v", d)
	}
	if f["cod_collection"] != 1.0 || f["cod_amount"] != 630000.0 || f["high_value_processing_collection"] != 1.0 ||
		f["collect_type"] != 1.0 || f["payment_role"] != 1.0 || f["pickup_time"] == 0.0 {
		t.Errorf("fulfillment_info đổi so với lúc tạo: %v", f)
	}
	if p["express_insured_value"] != 630000.0 || p["parcel_weight"] != 0.9 || p["parcel_item_name"] != "Thời trang" {
		t.Errorf("parcel_info = %v", p)
	}
	if s["sender_phone"] != "912345678" || s["sender_state"] != "Thành phố Hà Nội" || s["sender_city"] != "Phường Hoàn Kiếm" {
		t.Errorf("sender_info = %v", s)
	}
	// Gọi thật 30/11 (tài liệu 1.11 không ghi): thiếu *_address_version → 11001 "sender district can not be null".
	if s["sender_address_version"] != 2.0 || d["deliver_address_version"] != 2.0 {
		t.Errorf("1.11 phải gửi *_address_version = 2: sender %v, deliver %v", s["sender_address_version"], d["deliver_address_version"])
	}
	if _, ok := b.Order["vas_info"]; ok {
		t.Error("1.11 không có vas_info")
	}
}

func checkMandatory(t *testing.T, g map[string]map[string]any) {
	t.Helper()
	for grp, fields := range updateMandatory() {
		for _, f := range fields {
			if _, ok := g[grp][f]; !ok {
				t.Errorf("1.11 thiếu %s.%s (thiếu bị SPX ghi đè 0)", grp, f)
			}
		}
	}
}

// Đơn drop off (collect_type 2): 1.3 thật trả pickup_time 0, pickup_time_range_id 0; gửi lại 0 → SPX 13401 "value '0'
// must be greater than '0'" (gọi thật 30/11). UpdateAddress bỏ hai trường đó, vẫn gửi *_address_version = 2 → UpdateDone.
func TestUpdateAddressDropOff(t *testing.T) {
	e := newEnv(t)
	r := createReq(e, "E261130UPD006")
	r.Options.Pickup, r.Options.DropOff = false, true
	res, err := e.ad.CreateShipment(ctx(t), e.acc, r)
	if err != nil {
		t.Fatalf("tạo: %v", err)
	}
	if got := e.srv.Detail(res.TrackingCode, "fulfillment_info", "pickup_time"); got != 0.0 {
		t.Fatalf("máy giả: 1.3 của đơn drop off phải trả pickup_time 0, được %v", got)
	}
	up, err := e.ad.UpdateAddress(ctx(t), e.acc, res.TrackingCode, newAddress())
	if err != nil || up != fulfillment.UpdateDone {
		t.Fatalf("UpdateAddress drop off = %q %v", up, err)
	}
	_, g := lastUpdate(t, e)
	f := g["fulfillment_info"]
	for _, k := range []string{"pickup_time", "pickup_time_range_id"} {
		if v, ok := f[k]; ok {
			t.Errorf("đơn drop off không được gửi %s (= %v)", k, v)
		}
	}
	if f["collect_type"] != 2.0 || g["sender_info"]["sender_address_version"] != 2.0 ||
		g["deliver_info"]["deliver_address_version"] != 2.0 {
		t.Errorf("thân 1.11 drop off: fulfillment %v, sender %v, deliver %v", f, g["sender_info"], g["deliver_info"])
	}
	if got := e.srv.Detail(res.TrackingCode, "deliver_info", "deliver_detail_address"); got != "99 Trần Hưng Đạo" {
		t.Errorf("máy giả sau khi sửa: %v", got)
	}
}

// Sau khi lấy (2001, 2006): tài liệu 1.11 chỉ cho sửa tỉnh/phường/địa chỉ chi tiết "before Pickup/Dropoff", tên
// "before pickup/dropoff or … delivery on hold", SĐT "before delivery or … delivery on hold". Đổi địa chỉ → từ chối
// trước khi gọi 1.11; chỉ đổi SĐT → gửi, địa chỉ giữ đúng giá trị 1.3. Đang tạm giữ (3001): đổi tên, SĐT được gửi.
// Đã giao, hoàn, hủy: đổi SĐT cũng bị từ chối trước khi gọi.
func TestUpdateAddressAfterPickup(t *testing.T) {
	e := newEnv(t)
	tracking := created(t, e, "E261130UPD002")
	orig := hanoiToHCM(e).To
	e.srv.Push(tracking, fulfillment.CarrierEvent{RawStatus: "2001"})
	_, err := e.ad.UpdateAddress(ctx(t), e.acc, tracking, newAddress())
	carrierErr(t, "đổi địa chỉ sau khi lấy", err, fulfillment.ClassRejected, "spx_update_after_pickup")
	if err == nil || !strings.Contains(err.Error(), "trước khi lấy hàng") || !errors.Is(err, fulfillment.ErrRejected) {
		t.Errorf("lỗi phải nói rõ và bọc ErrRejected: %v", err)
	}
	if e.srv.Calls(spxtest.OpUpdate) != 0 {
		t.Fatal("đổi địa chỉ sau khi lấy vẫn gọi 1.11")
	}
	phoneOnly := orig
	phoneOnly.Phone = "0987000222"
	if res, err := e.ad.UpdateAddress(ctx(t), e.acc, tracking, phoneOnly); err != nil || res != fulfillment.UpdateDone {
		t.Fatalf("chỉ đổi SĐT sau khi lấy: %q %v", res, err)
	}
	_, g := lastUpdate(t, e)
	if d := g["deliver_info"]; d["deliver_phone"] != "987000222" || d["deliver_state"] != "Thành phố Hồ Chí Minh" ||
		d["deliver_city"] != "Phường Sài Gòn" || d["deliver_detail_address"] != "5 Lê Lợi" {
		t.Errorf("chỉ đổi SĐT: deliver_info = %v", d)
	}
	noPhone := orig // địa chỉ không có SĐT: giữ SĐT đang có ở SPX, không đổi gì → không gọi 1.11
	noPhone.Phone = ""
	if res, err := e.ad.UpdateAddress(ctx(t), e.acc, tracking, noPhone); err != nil || res != fulfillment.UpdateDone ||
		e.srv.Calls(spxtest.OpUpdate) != 1 {
		t.Errorf("địa chỉ không SĐT: %q %v, 1.11 gọi %d lần", res, err, e.srv.Calls(spxtest.OpUpdate))
	}
	rename := orig
	rename.Name = "Người Nhận Khác"
	_, err = e.ad.UpdateAddress(ctx(t), e.acc, tracking, rename)
	carrierErr(t, "đổi tên khi đang chuyển", err, fulfillment.ClassRejected, "spx_update_after_pickup")

	e.srv.Push(tracking, fulfillment.CarrierEvent{RawStatus: "3001"})
	if res, err := e.ad.UpdateAddress(ctx(t), e.acc, tracking, rename); err != nil || res != fulfillment.UpdateDone {
		t.Errorf("đổi tên khi tạm giữ: %q %v", res, err)
	}
	_, err = e.ad.UpdateAddress(ctx(t), e.acc, tracking, newAddress())
	carrierErr(t, "đổi địa chỉ khi tạm giữ", err, fulfillment.ClassRejected, "spx_update_after_pickup")

	for _, st := range []string{"4001", "6001", "6003", "7001"} {
		e.srv.Push(tracking, fulfillment.CarrierEvent{RawStatus: st})
		n := e.srv.Calls(spxtest.OpUpdate)
		other := rename
		other.Phone = "0987000333"
		_, err := e.ad.UpdateAddress(ctx(t), e.acc, tracking, other)
		carrierErr(t, "đổi SĐT ở "+st, err, fulfillment.ClassRejected, "spx_update_closed")
		if e.srv.Calls(spxtest.OpUpdate) != n {
			t.Errorf("trạng thái %s vẫn gọi 1.11", st)
		}
	}
}

// Kết quả và lỗi của 1.11: nhóm giao hàng (update_info_type 2) lỗi trong update_order_result_list → UpdateRejected;
// ret_code 13401 → chưa gửi, gửi lại an toàn (mã chung, Task 628); quá giờ sau khi gửi → không rõ (in_doubt); 1.3
// không thấy vận đơn → từ chối spx_13251;
// 1.3 lỗi tạm → chưa gửi; 1.3 thiếu tiền COD của đơn COD → chưa gửi, không gọi 1.11 (không ghi đè COD về 0); phường
// mới chưa có tên SPX, SĐT không đổi được sang 9 số → chặn trước mạng.
func TestUpdateAddressErrors(t *testing.T) {
	e := newEnv(t)
	tracking := created(t, e, "E261130UPD003")

	e.srv.SetMode(spxtest.OpUpdate, spxtest.ModeUpdateFailed)
	if res, err := e.ad.UpdateAddress(ctx(t), e.acc, tracking, newAddress()); err != nil || res != fulfillment.UpdateRejected {
		t.Errorf("nhóm 2 lỗi: %q %v", res, err)
	}
	e.srv.SetRet(spxtest.OpUpdate, 13401, false)
	_, err := e.ad.UpdateAddress(ctx(t), e.acc, tracking, newAddress())
	safeRetry(t, "13401 (Task 628: mã chung)", err, "spx_13401")
	e.srv.SetMode(spxtest.OpUpdate, carriertest.ModeTimeoutAfterSend)
	_, err = e.ad.UpdateAddress(ctx(t), e.acc, tracking, newAddress())
	carrierErr(t, "quá giờ 1.11", err, fulfillment.ClassUnknownOutcome, "")
	e.srv.SetMode(spxtest.OpUpdate, "")

	_, err = e.ad.UpdateAddress(ctx(t), e.acc, "SPXVN218899999999", newAddress())
	carrierErr(t, "vận đơn lạ", err, fulfillment.ClassRejected, "spx_13251")

	n := e.srv.Calls(spxtest.OpUpdate)
	e.srv.SetMode(spxtest.OpSearch, carriertest.ModeFailBeforeSend)
	_, err = e.ad.UpdateAddress(ctx(t), e.acc, tracking, newAddress())
	carrierErr(t, "1.3 lỗi tạm", err, fulfillment.ClassNotSentRetry, "http_503")
	e.srv.SetMode(spxtest.OpSearch, "")

	e.srv.DropDetail(tracking, "fulfillment_info", "cod_amount")
	_, err = e.ad.UpdateAddress(ctx(t), e.acc, tracking, newAddress())
	carrierErr(t, "1.3 thiếu cod_amount", err, fulfillment.ClassNotSentRetry, "spx_detail_incomplete")

	tracking3 := created(t, e, "E261130UPD005") // hãng tới lấy: 1.3 thiếu giờ lấy → không gửi 1.11 (không ghi đè 0)
	e.srv.DropDetail(tracking3, "fulfillment_info", "pickup_time")
	_, err = e.ad.UpdateAddress(ctx(t), e.acc, tracking3, newAddress())
	carrierErr(t, "1.3 thiếu pickup_time", err, fulfillment.ClassNotSentRetry, "spx_detail_incomplete")

	tracking2 := created(t, e, "E261130UPD004")
	unmapped := newAddress()
	unmapped.WardCode = "99999"
	_, err = e.ad.UpdateAddress(ctx(t), e.acc, tracking2, unmapped)
	carrierErr(t, "phường chưa khớp", err, fulfillment.ClassRejected, "address_unmapped")
	longPhone := newAddress()
	longPhone.Phone = "01234567890" // 0 + 10 số: hợp lệ ở 1.2 nhưng không viết được thành 9 số của 1.11
	_, err = e.ad.UpdateAddress(ctx(t), e.acc, tracking2, longPhone)
	carrierErr(t, "SĐT 11 số", err, fulfillment.ClassRejected, "spx_phone_invalid")
	if e.srv.Calls(spxtest.OpUpdate) != n {
		t.Errorf("1.11 bị gọi khi phải chặn trước (%d → %d)", n, e.srv.Calls(spxtest.OpUpdate))
	}
	noCreds := e.acc
	noCreds.Creds = nil
	_, err = e.ad.UpdateAddress(ctx(t), noCreds, tracking2, newAddress())
	carrierErr(t, "thiếu khóa", err, fulfillment.ClassAuth, "spx_no_credentials")
}

// Redeliver gọi 1.12 confirm_order với operation 2 (re-attempt), đúng tracking_no, không gửi ghi chú (1.12 không có
// trường ghi chú). operation_result 1 → UpdateDone; 2 → UpdateRejected; 13404 (không có ticket chờ xử lý) → từ chối;
// 13407 (lỗi nội bộ, thử lại) → chưa gửi; quá giờ → không rõ.
func TestRedeliver(t *testing.T) {
	e := newEnv(t)
	tracking := created(t, e, "E261130RED001")
	res, err := e.ad.Redeliver(ctx(t), e.acc, tracking, "giao buổi chiều, gọi 0987000111")
	if err != nil || res != fulfillment.UpdateDone {
		t.Fatalf("Redeliver = %q %v", res, err)
	}
	var b map[string]any
	if err := json.Unmarshal(e.srv.Requests(spxtest.OpConfirm)[0].Body, &b); err != nil {
		t.Fatal(err)
	}
	if b["tracking_no"] != tracking || b["operation"] != 2.0 || b["user_secret"] != testUserSecret || len(b) != 4 {
		t.Errorf("thân 1.12 = %v", b)
	}
	e.srv.SetMode(spxtest.OpConfirm, spxtest.ModeOpFailed)
	if res, err := e.ad.Redeliver(ctx(t), e.acc, tracking, ""); err != nil || res != fulfillment.UpdateRejected {
		t.Errorf("operation_result 2: %q %v", res, err)
	}
	for _, c := range []struct {
		ret   int
		class fulfillment.ErrorClass
	}{{13404, fulfillment.ClassRejected}, {13406, fulfillment.ClassRejected}, {13407, fulfillment.ClassNotSentRetry}} {
		e.srv.SetRet(spxtest.OpConfirm, c.ret, false)
		_, err := e.ad.Redeliver(ctx(t), e.acc, tracking, "")
		carrierErr(t, "1.12 mã lỗi", err, c.class, "spx_"+strconv.Itoa(c.ret))
	}
	e.srv.SetMode(spxtest.OpConfirm, carriertest.ModeTimeoutAfterSend)
	_, err = e.ad.Redeliver(ctx(t), e.acc, tracking, "")
	carrierErr(t, "quá giờ 1.12", err, fulfillment.ClassUnknownOutcome, "")
	e.srv.SetMode(spxtest.OpConfirm, "")
	_, err = e.ad.Redeliver(ctx(t), e.acc, "SPXVN218899999999", "")
	safeRetry(t, "vận đơn lạ (máy giả 13403: mã chung, Task 628)", err, "spx_13403")
}

// Khả năng của phần 3: đổi địa chỉ (1.11), giao lại (1.12) khai true; tùy chọn giao giữ như phần 1.
func TestCapabilitiesPart3(t *testing.T) {
	c := newEnv(t).ad.Capabilities()
	if !c.UpdateAddress || !c.Redeliver || !c.Inspection || !c.DeclaredValue || !c.FeeOnRefuse {
		t.Errorf("Capabilities = %+v", c)
	}
}
