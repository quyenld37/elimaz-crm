package spxtest

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
)

// fullBodies là thân hợp lệ, đủ mọi trường bắt buộc (cột Mandatory "Y" của tài liệu, luật VN, địa chỉ 2 cấp) của mỗi
// API mà adapter gọi.
func fullBodies() map[string]map[string]any {
	user := func(m map[string]any) map[string]any {
		m["user_id"], m["user_secret"] = 1.0, "s"
		return m
	}
	createOrder := func() map[string]any {
		return map[string]any{
			"order_id":  "E1",
			"base_info": map[string]any{"service_type": 1.0},
			"sender_info": map[string]any{
				"sender_state": "Hà Nội", "sender_city": "Phường Hoàn Kiếm", "sender_name": "Kho", "sender_phone": "0912345678",
				"sender_detail_address": "1 Tràng Tiền", "sender_address_version": 2.0,
			},
			"fulfillment_info": map[string]any{
				"payment_role": 1.0, "cod_collection": 1.0, "cod_amount": 1000.0, "high_value_processing_collection": 1.0,
				"collect_type": 1.0, "pickup_time": 1.0, "pickup_time_range_id": 1.0, "allow_partial_delivery": 1.0,
			},
			"deliver_info": map[string]any{
				"deliver_state": "Hồ Chí Minh", "deliver_city": "Phường Sài Gòn", "deliver_name": "Khách", "deliver_phone": "0987654321",
				"deliver_detail_address": "2 Lê Lợi", "deliver_address_version": 2.0,
			},
			"parcel_info": map[string]any{
				"parcel_weight": 0.5, "parcel_item_name": "Áo", "express_insured_value": 1000.0,
				"item_list": []any{map[string]any{"item_name": "Áo", "item_weight": "500", "item_price": "1000", "item_quantity": 1.0}},
			},
		}
	}
	quoteOrder := createOrder()
	update := createOrder()
	update["tracking_no"] = "SPXVN1"
	update["parcel_info"].(map[string]any)["parcel_item_quantity"] = 1.0
	return map[string]map[string]any{
		OpVerify:             user(map[string]any{}),
		OpPickup:             user(map[string]any{"service_type": 1.0}),
		carriertest.OpQuote:  user(map[string]any{"orders": []any{quoteOrder}}),
		carriertest.OpCreate: user(map[string]any{"orders": []any{createOrder()}}),
		OpSearch:             user(map[string]any{"tracking_no_list": []any{"SPXVN1"}}),
		carriertest.OpCancel: user(map[string]any{"tracking_no_list": []any{"SPXVN1"}}),
		carriertest.OpLabels: user(map[string]any{"tracking_no_list": []any{"SPXVN1"}}),
		OpFee:                user(map[string]any{"tracking_no_list": []any{"SPXVN1"}}),
		OpUpdate:             user(map[string]any{"order": update}),
		OpConfirm:            user(map[string]any{"tracking_no": "SPXVN1", "operation": 2.0}),
		OpAddressFee: user(map[string]any{
			"tracking_no": "SPXVN1", "sender_state": "Thành phố Hà Nội", "sender_city": "Phường Hoàn Kiếm",
			"sender_detail_address": "1 Tràng Tiền", "deliver_state": "Thành phố Hà Nội", "deliver_city": "Phường Ba Đình",
			"deliver_post_code": "", "deliver_detail_address": "2 Lê Lợi", "sender_address_version": 2.0,
			"deliver_address_version": 2.0,
		}),
	}
}

// at trả đối tượng chứa trường cuối của path ("orders.0.sender_info.sender_name") và tên trường đó.
func at(t *testing.T, m map[string]any, path string) (map[string]any, string) {
	t.Helper()
	parts := strings.Split(path, ".")
	var cur any = m
	for _, p := range parts[:len(parts)-1] {
		switch c := cur.(type) {
		case map[string]any:
			cur = c[p]
		case []any:
			cur = c[0]
		}
	}
	obj, ok := cur.(map[string]any)
	if !ok {
		t.Fatalf("đường %s không tới được đối tượng", path)
	}
	return obj, parts[len(parts)-1]
}

func encode(t *testing.T, m map[string]any) []byte {
	t.Helper()
	b, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// Trường bắt buộc của từng API (bảng ở docs/carriers/spx.md, cột Mandatory "Y" của tài liệu): thân đủ → không thiếu;
// bỏ từng trường, hay để null, chuỗi rỗng, mảng rỗng → máy giả báo đúng tên trường (như SPX thật: 11001
// "<trường> can not be null or empty"). Trường có điều kiện chỉ bắt buộc khi điều kiện đúng.
func TestRequiredFieldsFake(t *testing.T) {
	required := map[string][]string{
		OpVerify: {"user_id", "user_secret"},
		OpPickup: {"user_id", "user_secret", "service_type"},
		carriertest.OpQuote: {
			"user_id", "user_secret", "orders", "orders.0.base_info.service_type", "orders.0.sender_info.sender_state",
			"orders.0.sender_info.sender_city", "orders.0.deliver_info.deliver_state", "orders.0.deliver_info.deliver_city",
			"orders.0.parcel_info.parcel_weight", "orders.0.fulfillment_info.cod_amount",
			"orders.0.parcel_info.express_insured_value",
		},
		carriertest.OpCreate: {
			"user_id", "user_secret", "orders", "orders.0.base_info.service_type", "orders.0.sender_info.sender_state",
			"orders.0.sender_info.sender_city", "orders.0.sender_info.sender_name", "orders.0.sender_info.sender_phone",
			"orders.0.sender_info.sender_detail_address", "orders.0.fulfillment_info.payment_role",
			"orders.0.fulfillment_info.cod_collection", "orders.0.fulfillment_info.cod_amount",
			"orders.0.fulfillment_info.high_value_processing_collection", "orders.0.fulfillment_info.collect_type",
			"orders.0.fulfillment_info.pickup_time", "orders.0.fulfillment_info.pickup_time_range_id",
			"orders.0.deliver_info.deliver_state", "orders.0.deliver_info.deliver_city", "orders.0.deliver_info.deliver_name",
			"orders.0.deliver_info.deliver_phone", "orders.0.deliver_info.deliver_detail_address",
			"orders.0.parcel_info.parcel_weight", "orders.0.parcel_info.parcel_item_name",
			"orders.0.parcel_info.item_list.0.item_name", "orders.0.parcel_info.item_list.0.item_weight",
			"orders.0.parcel_info.item_list.0.item_price", "orders.0.parcel_info.item_list.0.item_quantity",
		},
		OpSearch:             {"user_id", "user_secret"},
		carriertest.OpCancel: {"user_id", "user_secret", "tracking_no_list"},
		carriertest.OpLabels: {"user_id", "user_secret", "tracking_no_list"},
		OpFee:                {"user_id", "user_secret", "tracking_no_list"},
		OpUpdate: {
			"user_id", "user_secret", "order", "order.tracking_no", "order.base_info.service_type",
			"order.sender_info.sender_state", "order.sender_info.sender_city", "order.sender_info.sender_name",
			"order.sender_info.sender_phone", "order.sender_info.sender_detail_address", "order.fulfillment_info.payment_role",
			"order.fulfillment_info.cod_collection", "order.fulfillment_info.cod_amount",
			"order.fulfillment_info.high_value_processing_collection", "order.fulfillment_info.collect_type",
			"order.fulfillment_info.pickup_time", "order.fulfillment_info.pickup_time_range_id",
			"order.deliver_info.deliver_state", "order.deliver_info.deliver_city", "order.deliver_info.deliver_name",
			"order.deliver_info.deliver_phone", "order.deliver_info.deliver_detail_address", "order.parcel_info.parcel_weight",
			"order.parcel_info.parcel_item_name", "order.parcel_info.parcel_item_quantity",
			"order.parcel_info.express_insured_value", "order.parcel_info.item_list.0.item_name",
			"order.parcel_info.item_list.0.item_weight", "order.parcel_info.item_list.0.item_price",
		},
		OpConfirm: {"user_id", "user_secret", "tracking_no", "operation"},
		OpAddressFee: {
			"user_id", "user_secret", "tracking_no", "sender_state", "sender_city", "sender_detail_address",
			"deliver_state", "deliver_city", "deliver_detail_address",
		},
	}
	for op, fields := range required {
		if f := missingField(op, encode(t, fullBodies()[op])); f != "" {
			t.Errorf("%s: thân đủ mà báo thiếu %s", op, f)
		}
		for _, path := range fields {
			assertMissing(t, op, path)
		}
	}
}

// assertMissing: bỏ trường path của thân đủ, hay đặt null, chuỗi rỗng, mảng rỗng → missingField báo đúng tên trường.
func assertMissing(t *testing.T, op, path string) {
	t.Helper()
	for _, empty := range []any{nil, "", []any{}, "remove"} {
		m := fullBodies()[op]
		obj, leaf := at(t, m, path)
		if empty == "remove" {
			delete(obj, leaf)
		} else {
			obj[leaf] = empty
		}
		if f := missingField(op, encode(t, m)); f != leaf {
			t.Errorf("%s: %s = %v → báo %q, muốn %q", op, path, empty, f, leaf)
		}
	}
}

// Trường có điều kiện: không COD → cod_amount không bắt buộc; drop off → giờ lấy không bắt buộc; hỏa tốc (1.2) →
// deliver_state, deliver_city không bắt buộc; không giao một phần (1.11) → item_weight, item_price không bắt buộc;
// *_address_version khác 2 → *_district bắt buộc (VN "Y"); 0 là giá trị, không phải rỗng; trường của tài liệu ghi N
// (deliver_post_code của VN, order_id) không bị đòi.
func TestRequiredFieldsConditional(t *testing.T) {
	type edit func(m map[string]any)
	o := func(m map[string]any, g string) map[string]any {
		return m["orders"].([]any)[0].(map[string]any)[g].(map[string]any)
	}
	u := func(m map[string]any, g string) map[string]any {
		return m["order"].(map[string]any)[g].(map[string]any)
	}
	cases := []struct {
		name, op, want string
		edit           edit
	}{
		{"không COD", carriertest.OpCreate, "", func(m map[string]any) {
			f := o(m, "fulfillment_info")
			f["cod_collection"] = 0.0
			delete(f, "cod_amount")
		}},
		{"drop off", carriertest.OpCreate, "", func(m map[string]any) {
			f := o(m, "fulfillment_info")
			f["collect_type"] = 2.0
			delete(f, "pickup_time")
			delete(f, "pickup_time_range_id")
		}},
		{"hỏa tốc không cần tỉnh nhận", carriertest.OpCreate, "", func(m map[string]any) {
			o(m, "base_info")["service_type"] = 2.0
			delete(o(m, "deliver_info"), "deliver_state")
		}},
		{"thiếu version → cần quận", carriertest.OpCreate, "sender_district", func(m map[string]any) {
			delete(o(m, "sender_info"), "sender_address_version")
		}},
		{"có quận, không version", carriertest.OpCreate, "", func(m map[string]any) {
			s := o(m, "sender_info")
			delete(s, "sender_address_version")
			s["sender_district"] = "Quận 1"
		}},
		{"0 là giá trị", carriertest.OpCreate, "", func(m map[string]any) {
			o(m, "fulfillment_info")["cod_collection"] = 0.0
		}},
		{"order_id N", carriertest.OpQuote, "", func(m map[string]any) {
			delete(m["orders"].([]any)[0].(map[string]any), "order_id")
		}},
		{"2.1 không đòi tên, SĐT, số nhà", carriertest.OpQuote, "", func(m map[string]any) {
			for _, k := range []string{"sender_name", "sender_phone", "sender_detail_address"} {
				delete(o(m, "sender_info"), k)
			}
			delete(o(m, "deliver_info"), "deliver_detail_address")
			delete(o(m, "parcel_info"), "parcel_item_name")
		}},
		{"2.1 không bảo hiểm", carriertest.OpQuote, "", func(m map[string]any) {
			o(m, "fulfillment_info")["high_value_processing_collection"] = 0.0
			delete(o(m, "parcel_info"), "express_insured_value")
		}},
		{"1.11 không giao một phần", OpUpdate, "", func(m map[string]any) {
			u(m, "fulfillment_info")["allow_partial_delivery"] = 0.0
			it := u(m, "parcel_info")["item_list"].([]any)[0].(map[string]any)
			delete(it, "item_weight")
			delete(it, "item_price")
		}},
		{"1.11 giao một phần không COD", OpUpdate, "", func(m map[string]any) {
			f := u(m, "fulfillment_info")
			f["cod_collection"] = 0.0
			delete(f, "cod_amount")
			delete(u(m, "parcel_info")["item_list"].([]any)[0].(map[string]any), "item_price")
		}},
		{"2.3 mã bưu chính VN tùy chọn", OpAddressFee, "", func(m map[string]any) { delete(m, "deliver_post_code") }},
		{"2.3 thiếu version → cần quận nhận", OpAddressFee, "deliver_district", func(m map[string]any) {
			delete(m, "deliver_address_version")
		}},
	}
	for _, c := range cases {
		m := fullBodies()[c.op]
		c.edit(m)
		if got := missingField(c.op, encode(t, m)); got != c.want {
			t.Errorf("%s: báo thiếu %q, muốn %q", c.name, got, c.want)
		}
	}
}

// Qua HTTP: thiếu trường bắt buộc → phong bì ret_code 11001, message "<trường> can not be null or empty" (đúng câu SPX
// thật trả ở 2.3 ngày 30/11), không tạo đơn.
func TestRequiredFieldsEnvelope(t *testing.T) {
	s := New(Options{AppID: 7, AppSecret: "a", UserID: 1, UserSecret: "s"})
	ts := httptest.NewServer(s)
	defer ts.Close()
	m := fullBodies()[carriertest.OpCreate]
	delete(m["orders"].([]any)[0].(map[string]any)["deliver_info"].(map[string]any), "deliver_detail_address")
	body := encode(t, m)
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, ts.URL+"/open/api/v1/order/batch_create_order",
		strings.NewReader(string(body)))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("app-id", "7")
	req.Header.Set("timestamp", "1764460800")
	req.Header.Set("random-num", "5")
	req.Header.Set("check-sign", Sign(7, "a", "1764460800", "5", body))
	rep, err := ts.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = rep.Body.Close() }()
	var env struct {
		RetCode int    `json:"ret_code"`
		Message string `json:"message"`
	}
	if err := json.NewDecoder(rep.Body).Decode(&env); err != nil {
		t.Fatal(err)
	}
	if env.RetCode != 11001 || env.Message != "deliver_detail_address can not be null or empty" {
		t.Errorf("phong bì = %+v", env)
	}
	if len(s.orders) != 0 {
		t.Error("thiếu trường mà vẫn tạo đơn")
	}
}
