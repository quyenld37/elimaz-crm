package spxtest

import (
	"encoding/json"
	"slices"
	"strings"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
)

// Trường bắt buộc của từng API (Task 626): cột Mandatory "Y" của tài liệu SPX, áp luật VN ("Y (VN)", "For VN:
// Mandatory" bắt buộc; "Y (TH)"/"For VN: Optional" không), kể cả "mandatory only when …" (điều kiện when). Thiếu, null,
// chuỗi rỗng (sau khi bỏ khoảng trắng) hay mảng rỗng → 11001 với message "<trường> can not be null or empty" — đúng câu
// SPX thật trả (gọi thật 30/11, 2.3: "deliver_detail_address can not be null or empty"). Bảng đối chiếu với tài liệu
// ở docs/carriers/spx.md mục "Trường bắt buộc từng API".

// need là một trường bắt buộc: đường (nhóm.trường, tương đối với đối tượng được kiểm) và điều kiện (nil: luôn).
type need struct {
	path string
	when func(obj map[string]any) bool
}

func always(path string) need { return need{path: path} }

// whenEq: path bắt buộc khi trường cond (số) bằng v.
func whenEq(path, cond string, v float64) need {
	return need{path: path, when: func(o map[string]any) bool { return num(o, cond) == v }}
}

// district: *_district bắt buộc (VN) khi *_address_version khác 2 (địa chỉ 3 cấp). Gọi thật 30/11 (1.11): thiếu
// version → "sender district can not be null or empty"; có version 2 thì không cần quận.
func district(group, side string) need {
	prefix := group
	if prefix != "" {
		prefix += "."
	}
	return need{
		path: prefix + side + "_district",
		when: func(o map[string]any) bool { return num(o, prefix+side+"_address_version") != 2 },
	}
}

var (
	userNeeds = []need{always("user_id"), always("user_secret")} //nolint:gochecknoglobals // bảng hằng của máy giả

	// quoteNeeds: 2.1 Check Shipping Fee, mỗi đơn của orders.
	quoteNeeds = []need{ //nolint:gochecknoglobals // bảng hằng của máy giả
		always("base_info.service_type"),
		always("sender_info.sender_state"), always("sender_info.sender_city"), district("sender_info", "sender"),
		whenEq("fulfillment_info.cod_amount", "fulfillment_info.cod_collection", 1),
		always("deliver_info.deliver_state"), always("deliver_info.deliver_city"), district("deliver_info", "deliver"),
		always("parcel_info.parcel_weight"),
		whenEq("parcel_info.express_insured_value", "fulfillment_info.high_value_processing_collection", 1),
	}

	// senderFulfillmentNeeds: người gửi và fulfillment_info — 1.2 và 1.11 ghi cùng các trường "Y" này (sender_district:
	// 1.2 "Y (VN)", 1.11 "for VN N" nhưng gọi thật 30/11 đòi khi thiếu sender_address_version).
	senderFulfillmentNeeds = []need{ //nolint:gochecknoglobals // bảng hằng của máy giả
		always("sender_info.sender_state"), always("sender_info.sender_city"), district("sender_info", "sender"),
		always("sender_info.sender_name"), always("sender_info.sender_phone"), always("sender_info.sender_detail_address"),
		always("fulfillment_info.payment_role"), always("fulfillment_info.cod_collection"),
		whenEq("fulfillment_info.cod_amount", "fulfillment_info.cod_collection", 1),
		always("fulfillment_info.high_value_processing_collection"), always("fulfillment_info.collect_type"),
		whenEq("fulfillment_info.pickup_time", "fulfillment_info.collect_type", 1),
		whenEq("fulfillment_info.pickup_time_range_id", "fulfillment_info.collect_type", 1),
	}

	// createNeeds: 1.2 Create Order, mỗi đơn của orders (món của item_list: createItemNeeds).
	createNeeds = slices.Concat([]need{always("base_info.service_type")}, senderFulfillmentNeeds, []need{ //nolint:gochecknoglobals // bảng hằng của máy giả
		whenEq("deliver_info.deliver_state", "base_info.service_type", 1),
		whenEq("deliver_info.deliver_city", "base_info.service_type", 1),
		district("deliver_info", "deliver"),
		always("deliver_info.deliver_name"), always("deliver_info.deliver_phone"),
		always("deliver_info.deliver_detail_address"),
		always("parcel_info.parcel_weight"), always("parcel_info.parcel_item_name"),
	})
	createItemNeeds = []need{ //nolint:gochecknoglobals // bảng hằng của máy giả
		always("item_name"), always("item_weight"), always("item_price"), always("item_quantity"),
	}

	// updateNeeds: 1.11 Update Order V2, đối tượng order.
	updateNeeds = slices.Concat([]need{always("tracking_no"), always("base_info.service_type")}, senderFulfillmentNeeds, []need{ //nolint:gochecknoglobals // bảng hằng của máy giả
		always("deliver_info.deliver_state"), always("deliver_info.deliver_city"), district("deliver_info", "deliver"),
		always("deliver_info.deliver_name"), always("deliver_info.deliver_phone"),
		always("deliver_info.deliver_detail_address"),
		always("parcel_info.parcel_weight"), always("parcel_info.parcel_item_name"),
		always("parcel_info.parcel_item_quantity"), always("parcel_info.express_insured_value"),
	})

	// addressFeeNeeds: 2.3 Estimate Address Adjustment Fee (thân phẳng). deliver_post_code: cột "Y" nhưng "For VN:
	// Optional" → không đòi. deliver_detail_address: tài liệu ghi không bắt buộc, gọi thật 30/11 đòi (11001).
	addressFeeNeeds = []need{ //nolint:gochecknoglobals // bảng hằng của máy giả
		always("tracking_no"),
		always("sender_state"), always("sender_city"), district("", "sender"), always("sender_detail_address"),
		always("deliver_state"), always("deliver_city"), district("", "deliver"), always("deliver_detail_address"),
	}
)

// missingField trả tên trường bắt buộc đầu tiên bị thiếu trong thân body của thao tác op ("" khi đủ; thân không phải
// JSON đối tượng → "body").
func missingField(op string, body []byte) string {
	var m map[string]any
	if json.Unmarshal(body, &m) != nil || m == nil {
		return "body"
	}
	if op == OpAddress { // 5.1: không có tham số thân
		return ""
	}
	if f := check(m, userNeeds); f != "" {
		return f
	}
	switch op {
	case OpPickup:
		return check(m, []need{always("service_type")})
	case carriertest.OpQuote:
		return eachOrder(m, quoteNeeds, nil)
	case carriertest.OpCreate:
		return eachOrder(m, createNeeds, func(o map[string]any) string {
			return eachItem(o, createItemNeeds)
		})
	case carriertest.OpCancel, carriertest.OpLabels, OpFee:
		return check(m, []need{always("tracking_no_list")})
	case OpUpdate:
		o, _ := m["order"].(map[string]any)
		if o == nil {
			return "order"
		}
		if f := check(o, updateNeeds); f != "" {
			return f
		}
		partial := num(o, "fulfillment_info.allow_partial_delivery") == 1
		cod := num(o, "fulfillment_info.cod_collection") == 1
		return eachItem(o, []need{
			always("item_name"),
			{path: "item_weight", when: func(map[string]any) bool { return partial }},
			{path: "item_price", when: func(map[string]any) bool { return partial && cod }},
		})
	case OpConfirm:
		return check(m, []need{always("tracking_no"), always("operation")})
	case OpAddressFee:
		return check(m, addressFeeNeeds)
	}
	return ""
}

// eachOrder kiểm orders (không rỗng) và từng đơn theo needs, rồi more (nil: không kiểm thêm).
func eachOrder(m map[string]any, needs []need, more func(map[string]any) string) string {
	os, _ := m["orders"].([]any)
	if len(os) == 0 {
		return "orders"
	}
	for _, x := range os {
		o, _ := x.(map[string]any)
		if o == nil {
			return "orders"
		}
		if f := check(o, needs); f != "" {
			return f
		}
		if more != nil {
			if f := more(o); f != "" {
				return f
			}
		}
	}
	return ""
}

// eachItem kiểm từng món của parcel_info.item_list (không có danh sách: không kiểm; danh sách tùy chọn).
func eachItem(o map[string]any, needs []need) string {
	items, _ := get(o, "parcel_info.item_list").([]any)
	for _, x := range items {
		it, _ := x.(map[string]any)
		if it == nil {
			return "item_list"
		}
		if f := check(it, needs); f != "" {
			return f
		}
	}
	return ""
}

// check trả tên (phần cuối của đường) của trường đầu tiên trong needs bị rỗng ở obj.
func check(obj map[string]any, needs []need) string {
	for _, n := range needs {
		if n.when != nil && !n.when(obj) {
			continue
		}
		if empty(get(obj, n.path)) {
			return n.path[strings.LastIndex(n.path, ".")+1:]
		}
	}
	return ""
}

// get đọc giá trị theo đường "a.b.c" trong đối tượng JSON đã giải (nil khi không có).
func get(obj map[string]any, path string) any {
	var cur any = obj
	for p := range strings.SplitSeq(path, ".") {
		m, ok := cur.(map[string]any)
		if !ok {
			return nil
		}
		cur = m[p]
	}
	return cur
}

// num là giá trị số của đường path (-1 khi không phải số: không khớp điều kiện nào).
func num(obj map[string]any, path string) float64 {
	if v, ok := get(obj, path).(float64); ok {
		return v
	}
	return -1
}

// empty: không có, null, chuỗi chỉ khoảng trắng, mảng rỗng. Số 0 là giá trị (cod_collection 0).
func empty(v any) bool {
	switch x := v.(type) {
	case nil:
		return true
	case string:
		return strings.TrimSpace(x) == ""
	case []any:
		return len(x) == 0
	}
	return false
}
