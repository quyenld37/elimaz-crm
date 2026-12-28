package spx

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Sửa thông tin giao của vận đơn (Task 618) bằng 1.11 Update Order V2 (/open/api/v2/order/update_order; 1.9 đã
// Deprecated, không dùng). Tài liệu 1.11: một đơn mỗi lần; mọi trường phải gửi (trường thiếu bị ghi đè giá trị 0) →
// đọc đủ đơn hiện tại bằng 1.3 rồi chỉ thay phần giao hàng; nhãn phải in lại sau khi sửa (docs/carriers/spx.md).

// Mã trạng thái (G-Order status code) dùng để chặn trước theo cột "Update Info Type" của 1.11.
const (
	statusInTransit  = "2001" // đã lấy / đã gửi
	statusDelivering = "2006"
	statusOnHold     = "3001" // "delivery on hold"
	statusDelivered  = "4001"
	statusDamaged    = "5002"
	statusLost       = "5003"
	statusReturning  = "6001"
	statusRetFailed  = "6002"
	statusReturned   = "6003"
	groupDeliver     = "2" // update_info_type 2-delivery info
)

// pickedUp: hàng chắc chắn đã rời tay shop (đã lấy/gửi): 1.11 không còn sửa được tỉnh, phường, địa chỉ chi tiết
// ("Can be updated before Pickup/Dropoff"). 1001 Pending Pickup, 5001 Pickup Failed và mã lạ không chặn trước (SPX
// quyết định, kết quả đọc ở update_order_result_list).
func pickedUp(st string) bool {
	return slices.Contains([]string{
		statusInTransit, statusDelivering, statusOnHold, statusDelivered, statusDamaged, statusLost,
		statusReturning, statusRetFailed, statusReturned,
	}, st)
}

// closed: đã giao, hư, mất, đang/đã hoàn, đã hủy: qua mốc "before delivery" nên cả SĐT cũng không sửa được.
func closed(st string) bool {
	return slices.Contains([]string{
		statusDelivered, statusDamaged, statusLost, statusReturning, statusRetFailed, statusReturned, statusCancelled,
	}, st)
}

// Các nhóm của đơn: 1.3 trả và 1.11 nhận cùng tên trường. Mọi trường không omitempty (1.11 ghi đè 0 trường thiếu);
// số giữ nguyên dạng JSON của SPX (json.Number) để gửi lại đúng giá trị đã đọc, không qua số thực.
type (
	detailBase struct {
		ServiceType json.Number `json:"service_type"`
	}
	detailSender struct {
		State     string `json:"sender_state"`
		City      string `json:"sender_city"`
		District  string `json:"sender_district"`
		PostCode  string `json:"sender_post_code"`
		Longitude string `json:"sender_longitude"`
		Latitude  string `json:"sender_latitude"`
		Name      string `json:"sender_name"`
		Phone     string `json:"sender_phone"`
		Detail    string `json:"sender_detail_address"`
	}
	detailFulfillment struct {
		PaymentRole   json.Number `json:"payment_role"`
		CODCollection json.Number `json:"cod_collection"`
		CODAmount     json.Number `json:"cod_amount"`
		HighValue     json.Number `json:"high_value_processing_collection"`
		CollectType   json.Number `json:"collect_type"`
		PickupTime    json.Number `json:"pickup_time"`
		PickupRangeID json.Number `json:"pickup_time_range_id"`
		MutualCheck   json.Number `json:"allow_mutual_check"`
		TryOn         json.Number `json:"allow_try_on"`
		Partial       json.Number `json:"allow_partial_delivery"`
	}
	detailDeliver struct {
		State       string `json:"deliver_state"`
		City        string `json:"deliver_city"`
		District    string `json:"deliver_district"`
		PostCode    string `json:"deliver_post_code"`
		Longitude   string `json:"deliver_longitude"`
		Latitude    string `json:"deliver_latitude"`
		Name        string `json:"deliver_name"`
		Phone       string `json:"deliver_phone"`
		Detail      string `json:"deliver_detail_address"`
		Instruction string `json:"deliver_instruction"`
	}
	detailItem struct {
		ItemID   json.Number `json:"item_id,omitempty"` // tùy chọn: chỉ gửi khi SPX có
		Name     string      `json:"item_name"`
		Weight   string      `json:"item_weight"`
		Price    string      `json:"item_price"`
		Picture  string      `json:"item_picture"`
		Quantity json.Number `json:"item_quantity"`
	}
	detailParcel struct {
		Weight       json.Number  `json:"parcel_weight"`
		Length       json.Number  `json:"parcel_length"`
		Width        json.Number  `json:"parcel_width"`
		Height       json.Number  `json:"parcel_height"`
		ItemName     string       `json:"parcel_item_name"`
		ItemQuantity json.Number  `json:"parcel_item_quantity"`
		InsuredValue json.Number  `json:"express_insured_value"`
		Items        []detailItem `json:"item_list"`
	}
)

// orderDetail là một đơn trong data.orders của 1.3 (đủ nhóm thông tin).
type orderDetail struct {
	TrackingNo  string            `json:"tracking_no"`
	OrderID     string            `json:"order_id"`
	StatusCode  string            `json:"status_code"`
	BaseInfo    detailBase        `json:"base_info"`
	SenderInfo  detailSender      `json:"sender_info"`
	Fulfillment detailFulfillment `json:"fulfillment_info"`
	DeliverInfo detailDeliver     `json:"deliver_info"`
	ParcelInfo  detailParcel      `json:"parcel_info"`
}

type detailData struct {
	Orders   []orderDetail `json:"orders"`
	FailList []failItem    `json:"fail_list"`
}

type trackingSearchBody struct {
	user
	TrackingNos []string `json:"tracking_no_list"`
}

// Nhóm gửi đi của 1.11 khác nhóm đọc 1.3 ở ba chỗ (gọi thật 30/11, tài liệu 1.11 không ghi): sender_info,
// deliver_info có *_address_version = 2 (thiếu → SPX coi là địa chỉ 3 cấp, 11001 "sender district can not be null or
// empty"); fulfillment_info bỏ pickup_time, pickup_time_range_id khi rỗng hay 0 (đơn drop off: 1.3 trả 0, gửi lại 0 →
// 13401 "value '0' must be greater than '0'").
type (
	updateSender struct {
		detailSender
		Version int `json:"sender_address_version"`
	}
	updateDeliver struct {
		detailDeliver
		Version int `json:"deliver_address_version"`
	}
	// updateFulfillment: hai trường giờ lấy ở cấp ngoài cùng tên JSON che trường của detailFulfillment nhúng (luật
	// encoding/json: trường nông hơn thắng), thêm omitempty.
	updateFulfillment struct {
		detailFulfillment
		PickupTime    json.Number `json:"pickup_time,omitempty"`
		PickupRangeID json.Number `json:"pickup_time_range_id,omitempty"`
	}
)

// updateOrder là order của thân 1.11: tracking_no, order_id và đủ năm nhóm (không có vas_info: tài liệu 1.11 không có).
type updateOrder struct {
	TrackingNo  string            `json:"tracking_no"`
	OrderID     string            `json:"order_id"`
	BaseInfo    detailBase        `json:"base_info"`
	SenderInfo  updateSender      `json:"sender_info"`
	Fulfillment updateFulfillment `json:"fulfillment_info"`
	DeliverInfo updateDeliver     `json:"deliver_info"`
	ParcelInfo  detailParcel      `json:"parcel_info"`
}

// sendFulfillment là fulfillment_info gửi lại ở 1.11: nguyên giá trị 1.3, trừ giờ lấy rỗng hay 0 thì bỏ.
func sendFulfillment(f detailFulfillment) updateFulfillment {
	unset := func(n json.Number) json.Number {
		if v := strings.TrimSpace(n.String()); v == "" || v == "0" {
			return ""
		}
		return n
	}
	return updateFulfillment{detailFulfillment: f, PickupTime: unset(f.PickupTime), PickupRangeID: unset(f.PickupRangeID)}
}

type updateBody struct {
	user
	Order updateOrder `json:"order"`
}

type updateResult struct {
	Type json.Number `json:"update_info_type"` // tài liệu ghi string; nhận cả số
	Code int         `json:"result_code"`
}

type updateData struct {
	Results []updateResult `json:"update_order_result_list"`
}

// UpdateAddress sửa nơi nhận của vận đơn trackingCode thành to: đọc đủ đơn bằng 1.3 (tracking_no_list), chặn trước
// theo cột "Update Info Type" của 1.11 (tỉnh/phường/địa chỉ chi tiết chỉ trước khi lấy; tên trước khi lấy hay khi tạm
// giữ 3001; SĐT trước khi giao hay khi tạm giữ), không đổi gì → UpdateDone không gọi 1.11 (flowchart: tối đa 3 lần
// sửa); rồi gửi 1.11 với mọi trường lấy từ 1.3, chỉ thay phần giao hàng (SĐT dạng 9 số của 1.11). Nhóm giao hàng
// (update_info_type 2) lỗi trong update_order_result_list → UpdateRejected; không lỗi → UpdateDone (nhãn cần in lại).
// Lỗi: số nhà mới rỗng → từ chối spx_missing_field trước mạng; 1.3 lỗi, thiếu dữ liệu → chưa gửi; ret_code 13401 (mã
// chung, Task 628) → chưa gửi, gửi lại an toàn; 13402… → từ chối; quá giờ sau khi gửi 1.11 → không rõ.
func (a *Adapter) UpdateAddress(ctx context.Context, acc fulfillment.Account, trackingCode string, to fulfillment.Address) (fulfillment.UpdateResult, error) {
	u, err := userOf(acc)
	if err != nil {
		return "", fmt.Errorf("sửa địa chỉ SPX: %w", err)
	}
	state, city, err := mapPlace(acc, to)
	if err != nil {
		return "", fmt.Errorf("sửa địa chỉ SPX: %w", err)
	}
	if strings.TrimSpace(to.Line) == "" { // deliver_detail_address "Y": nơi nhận mới phải có số nhà, đường
		return "", fmt.Errorf("sửa địa chỉ SPX: %w", missing("số nhà, tên đường nơi nhận mới (deliver_detail_address)"))
	}
	newPhone := "" // địa chỉ mới không có SĐT → giữ SĐT cũ
	if strings.TrimSpace(string(to.Phone)) != "" {
		if newPhone, err = phone9(to.Phone, "người nhận"); err != nil {
			return "", fmt.Errorf("sửa địa chỉ SPX: %w", err)
		}
	}
	cur, err := a.detail(ctx, u, trackingCode)
	if err != nil {
		return "", fmt.Errorf("đọc đơn SPX trước khi sửa địa chỉ: %w", err)
	}
	o, changed, err := updatedOrder(cur, state, city, newPhone, to)
	if err != nil || !changed {
		return fulfillment.UpdateDone, wrapUpdate(err)
	}
	var d updateData
	if err := a.call(ctx, kindWrite, "/open/api/v2/order/update_order", updateBody{user: u, Order: o}, &d); err != nil {
		return "", fmt.Errorf("sửa địa chỉ SPX: %w", err)
	}
	for _, r := range d.Results {
		if r.Type.String() == groupDeliver && r.Code != retOK {
			return fulfillment.UpdateRejected, nil
		}
	}
	return fulfillment.UpdateDone, nil
}

func wrapUpdate(err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("sửa địa chỉ SPX: %w", err)
}

// updatedOrder dựng order của 1.11 từ đơn hiện tại cur, chỉ thay phần giao hàng; changed = false khi tỉnh, phường,
// địa chỉ chi tiết, tên, SĐT đều như cũ. newPhone rỗng: giữ SĐT cũ. Thay đổi mà trạng thái cur không cho (cột "Update
// Info Type") → từ chối.
func updatedOrder(cur orderDetail, state, city, newPhone string, to fulfillment.Address) (updateOrder, bool, error) {
	d := cur.DeliverInfo
	line, name := strings.TrimSpace(to.Line), cmp.Or(strings.TrimSpace(to.Name), strings.TrimSpace(d.Name))
	addrChanged := !sameState(d.State, state) || strings.TrimSpace(d.City) != city || // 1.3 trả tên tỉnh đầy đủ
		strings.TrimSpace(d.Detail) != line
	nameChanged := strings.TrimSpace(d.Name) != name
	oldPhone, oldErr := phone9(logging.Phone(d.Phone), "người nhận")
	if newPhone == "" {
		switch {
		case strings.TrimSpace(d.Phone) == "": // 1.3 chưa trả SĐT người nhận: chưa gửi, không phải SĐT sai
			return updateOrder{}, false, incomplete("deliver_phone")
		case oldErr != nil:
			return updateOrder{}, false, oldErr
		}
		newPhone = oldPhone
	}
	phoneChanged := oldErr != nil || oldPhone != newPhone
	st := cur.StatusCode
	switch {
	case !addrChanged && !nameChanged && !phoneChanged:
		return updateOrder{}, false, nil
	case closed(st):
		return updateOrder{}, false, rejected(codeUpdateClosed,
			"vận đơn SPX đã giao, đang hoàn hay đã hủy: không sửa được thông tin giao")
	case addrChanged && pickedUp(st):
		return updateOrder{}, false, rejected(codeAfterPickup,
			"SPX chỉ cho sửa địa chỉ giao trước khi lấy hàng; sau khi lấy chỉ sửa được SĐT người nhận")
	case nameChanged && pickedUp(st) && st != statusOnHold:
		return updateOrder{}, false, rejected(codeAfterPickup,
			"SPX chỉ cho sửa tên người nhận trước khi lấy hàng hoặc khi đơn đang tạm giữ")
	}
	o := updateOrder{
		TrackingNo: cur.TrackingNo, OrderID: cur.OrderID, BaseInfo: cur.BaseInfo,
		SenderInfo:  updateSender{detailSender: cur.SenderInfo, Version: addressVersion},
		Fulfillment: sendFulfillment(cur.Fulfillment),
		DeliverInfo: updateDeliver{detailDeliver: d, Version: addressVersion}, ParcelInfo: cur.ParcelInfo,
	}
	if o.ParcelInfo.Items == nil {
		o.ParcelInfo.Items = []detailItem{}
	}
	if addrChanged {
		// Địa chỉ 2 cấp (tỉnh + phường): không có quận; mã bưu chính, tọa độ cũ không còn đúng nơi mới.
		// Tỉnh: tên SPX đang lưu ở 1.3 khi trùng (tên đầy đủ), không thì tên tệp địa chỉ (QĐ-624-3).
		o.DeliverInfo.State = stateName(state, d.State, cur.SenderInfo.State)
		o.DeliverInfo.City, o.DeliverInfo.Detail = city, line
		o.DeliverInfo.District, o.DeliverInfo.PostCode, o.DeliverInfo.Longitude, o.DeliverInfo.Latitude = "", "", "", ""
	}
	o.DeliverInfo.Name, o.DeliverInfo.Phone = name, newPhone
	final := cur
	final.DeliverInfo = o.DeliverInfo.detailDeliver
	if err := complete(final); err != nil { // trước phone9: 1.3 thiếu SĐT gửi là chưa gửi, không phải SĐT sai
		return updateOrder{}, false, err
	}
	sp, err := phone9(logging.Phone(cur.SenderInfo.Phone), "người gửi")
	if err != nil {
		return updateOrder{}, false, err
	}
	o.SenderInfo.Phone = sp
	return o, true, nil
}

// complete kiểm đơn o sắp gửi ở 1.11 (1.3 của đơn, phần giao hàng đã thay) có đủ trường tài liệu 1.11 ghi "Y", kể cả
// "mandatory only when …" (bảng ở docs/carriers/spx.md; tài liệu 1.3: ngay sau khi tạo có thể trả thiếu): thiếu →
// chưa gửi (spx_detail_incomplete, câu nêu tên trường), không bao giờ gửi giá trị rỗng làm SPX ghi đè 0 (COD, bảo
// hiểm). SĐT rỗng là thiếu; dạng SĐT kiểm riêng ở phone9. Giờ lấy "0" coi là thiếu (sendFulfillment bỏ, SPX đòi khi hãng tới lấy).
func complete(o orderDetail) error {
	f, p, s, d := o.Fulfillment, o.ParcelInfo, o.SenderInfo, o.DeliverInfo
	has := func(v string) bool { return strings.TrimSpace(v) != "" }
	set := func(n json.Number) bool { v := strings.TrimSpace(n.String()); return v != "" && v != "0" }
	cod, pickup, partial := f.CODCollection.String() == "1", f.CollectType.String() == "1", f.Partial.String() == "1"
	checks := []struct {
		ok    bool
		field string
	}{
		{has(o.TrackingNo), "tracking_no"},
		{has(o.BaseInfo.ServiceType.String()), "service_type"},
		{has(s.State), "sender_state"},
		{has(s.City), "sender_city"},
		{has(s.Name), "sender_name"},
		{has(s.Phone), "sender_phone"},
		{has(s.Detail), "sender_detail_address"},
		{has(f.PaymentRole.String()), "payment_role"},
		{has(f.CODCollection.String()), "cod_collection"},
		{!cod || has(f.CODAmount.String()), "cod_amount"},
		{has(f.HighValue.String()), "high_value_processing_collection"},
		{has(f.CollectType.String()), "collect_type"},
		{!pickup || set(f.PickupTime), "pickup_time"},
		{!pickup || set(f.PickupRangeID), "pickup_time_range_id"},
		{has(d.State), "deliver_state"},
		{has(d.City), "deliver_city"},
		{has(d.Name), "deliver_name"},
		{has(d.Phone), "deliver_phone"},
		{has(d.Detail), "deliver_detail_address"},
		{has(p.Weight.String()), "parcel_weight"},
		{has(p.ItemName), "parcel_item_name"},
		{has(p.ItemQuantity.String()), "parcel_item_quantity"},
		{has(p.InsuredValue.String()), "express_insured_value"},
	}
	for _, it := range p.Items {
		checks = append(checks, []struct {
			ok    bool
			field string
		}{
			{has(it.Name), "item_name"},
			{!partial || has(it.Weight), "item_weight"},
			{!partial || !cod || has(it.Price), "item_price"},
		}...)
	}
	for _, c := range checks {
		if !c.ok {
			return incomplete(c.field)
		}
	}
	return nil
}

// detail đọc đủ đơn của vận đơn tracking bằng 1.3 (tracking_no_list); mã rỗng → từ chối trước mạng. fail_list 13251 → từ chối (SPX không có vận
// đơn này); trả lời không có đơn đó → chưa gửi.
func (a *Adapter) detail(ctx context.Context, u user, tracking string) (orderDetail, error) {
	if strings.TrimSpace(tracking) == "" { // tracking_no_list là khóa tra duy nhất ở đây
		return orderDetail{}, rejected(codeNoTracking, "thiếu mã vận đơn SPX")
	}
	var d detailData
	if err := a.call(ctx, kindRead, "/open/api/v1/order/batch_search_order",
		trackingSearchBody{user: u, TrackingNos: []string{tracking}}, &d); err != nil {
		return orderDetail{}, err
	}
	for _, o := range d.Orders {
		if o.TrackingNo == tracking {
			return o, nil
		}
	}
	if len(d.FailList) > 0 && d.FailList[0].RetCode == retNotFound {
		return orderDetail{}, rejected(code(retNotFound), "SPX không có vận đơn này")
	}
	return orderDetail{}, notSent(codeIncomplete)
}

// mapPlace đổi tỉnh, phường của địa chỉ a sang tên SPX qua acc.Locations; thiếu → address_unmapped (như mapRoute).
func mapPlace(acc fulfillment.Account, a fulfillment.Address) (state, city string, err error) {
	r, err := mapRoute(acc, a, a)
	return r.toState, r.toCity, err
}

// phone9 viết SĐT p theo định dạng của 1.11 ("max length: 9 digits, Must be numeric, eg. For VN: 912345678"; khác
// luật của 1.2): 0 + 9 số → bỏ 0; 84 + 9 số → bỏ 84; 1800/1900 + 4 số (8 chữ số), 9 chữ số không bắt đầu bằng 0
// giữ nguyên. Khác (số 11 chữ số,
// 1800/1900 10 chữ số, có chữ) → từ chối spx_phone_invalid (lỗi không chứa số).
func phone9(p logging.Phone, who string) (string, error) {
	s := strings.NewReplacer(" ", "", ".", "", "-", "").Replace(strings.TrimSpace(string(p)))
	s = strings.TrimPrefix(s, "+")
	bad := rejected(codePhone, "số liên hệ của "+who+" không viết được theo định dạng sửa đơn của SPX (9 chữ số)")
	if s == "" || strings.Trim(s, "0123456789") != "" {
		return "", bad
	}
	switch n := len(s); {
	case n == 10 && strings.HasPrefix(s, "0"):
		return s[1:], nil
	case n == 11 && strings.HasPrefix(s, "84"):
		return s[2:], nil
	case n == 8 && (strings.HasPrefix(s, "1800") || strings.HasPrefix(s, "1900")):
		return s, nil
	case n == 9 && !strings.HasPrefix(s, "0"): // đã ở dạng 9 số (1.3 có thể trả lại như vậy sau một lần sửa)
		return s, nil
	}
	return "", bad
}
