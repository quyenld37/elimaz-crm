package spx

import (
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Hằng của tài liệu (Parameter enumeration mapping, 1.2, 2.1): service_type 1 standard, 2 instant (hỏa tốc, Task 625);
// address_version 2 Province / Ward; collect_type 1 pickup, 2 drop off; payment_role 1 sender, 2 receiver; vas_types
// "1" thu phí khi khách không nhận.
const (
	serviceStandard    = 1
	serviceInstant     = 2
	serviceCode        = "1"
	serviceCodeInstant = "2"
	serviceName        = "SPX Tiêu chuẩn"
	serviceNameInstant = "SPX Hỏa tốc"
	maxItemName        = 256 // giới hạn của parcel_item_name; item_name không ghi giới hạn
	addressVersion     = 2
	collectPickup      = 1
	collectDropOff     = 2
	paySender          = 1
	payReceiver        = 2
	vasCollectFee      = "1"
	payerReceiver      = "receiver"
	itemName           = "Thời trang"
	levelProvince      = "province"
	levelWard          = "ward"
	inspectionTry      = "try"
	inspectionView     = "view"
	inspectionNone     = "none"
	maxWeightGrams     = 15_000
	maxSideCm          = 60
	maxVolumeCm3       = 90_000
	maxCOD             = 20_000_000
	maxInsured         = 20_000_000 // phải nhỏ hơn (Error-prone fields 3)
	maxOrderIDLength   = 32
)

// route là tên SPX (tỉnh, phường) của nơi gửi và nơi nhận.
type route struct {
	fromState, fromCity, toState, toCity string
}

// mapRoute đổi mã CRM sang tên SPX qua acc.Locations; thiếu → address_unmapped (bọc ErrAddressUnmapped), không gọi
// mạng. Tên chưa khớp không bao giờ được gửi đoán (dia-gioi.md).
func mapRoute(acc fulfillment.Account, from, to fulfillment.Address) (route, error) {
	var r route
	for _, l := range []struct {
		level, our string
		out        *string
	}{
		{levelProvince, from.ProvinceCode, &r.fromState},
		{levelWard, from.WardCode, &r.fromCity},
		{levelProvince, to.ProvinceCode, &r.toState},
		{levelWard, to.WardCode, &r.toCity},
	} {
		var v string
		if acc.Locations != nil && l.our != "" {
			if c, ok := acc.Locations.Carrier(l.level, l.our); ok {
				v = strings.TrimSpace(c)
			}
		}
		if v == "" {
			return route{}, &fulfillment.CarrierError{
				Class: fulfillment.ClassRejected, Code: codeUnmapped,
				Err: fmt.Errorf("%w: %w", fulfillment.ErrAddressUnmapped, fulfillment.ErrRejected),
			}
		}
		*l.out = v
	}
	return r, nil
}

type baseInfo struct {
	ServiceType int `json:"service_type"`
}

// Các nhóm chung của 2.1 và 1.2 (chỉ trường 2.1 có). Trường chỉ 1.2 có (tên, SĐT, địa chỉ chi tiết, payment_role,
// parcel_item_name, item_list) nằm ở thân riêng của 1.2 (orderCreate), không omitempty khi tài liệu ghi "Y" (Task 626).
type senderInfo struct {
	State   string `json:"sender_state"`
	City    string `json:"sender_city"`
	Version int    `json:"sender_address_version"`
}

type deliverInfo struct {
	State   string `json:"deliver_state"`
	City    string `json:"deliver_city"`
	Version int    `json:"deliver_address_version"`
}

type fulfillmentInfo struct {
	CODCollection int    `json:"cod_collection"`
	CODAmount     int64  `json:"cod_amount,omitempty"`
	HighValue     int    `json:"high_value_processing_collection"`
	CollectType   int    `json:"collect_type"`
	PickupTime    *int64 `json:"pickup_time,omitempty"`
	PickupRangeID *int64 `json:"pickup_time_range_id,omitempty"`
	TryOn         int    `json:"allow_try_on,omitempty"`
	Partial       int    `json:"allow_partial_delivery,omitempty"`
}

type parcelInfo struct {
	Weight       json.Number `json:"parcel_weight"`
	Length       int         `json:"parcel_length,omitempty"`
	Width        int         `json:"parcel_width,omitempty"`
	Height       int         `json:"parcel_height,omitempty"`
	ItemQuantity int         `json:"parcel_item_quantity,omitempty"`
	InsuredValue int64       `json:"express_insured_value"`
}

// itemOut là một món của parcel_info.item_list (1.2): gam và giá là chuỗi theo tài liệu; item_id, item_picture không
// gửi (tùy chọn, SPX tự sinh mã món).
type itemOut struct {
	Name     string `json:"item_name"`
	Weight   string `json:"item_weight"`
	Price    string `json:"item_price"`
	Quantity int    `json:"item_quantity"`
}

type vasInfo struct {
	Types            []string `json:"vas_types"`
	CollectFeeAmount int64    `json:"collect_fee_amount"`
}

// order là một đơn của lô 2.1 (và phần chung của đơn 1.2, orderCreate).
type order struct {
	BaseInfo    baseInfo        `json:"base_info"`
	SenderInfo  senderInfo      `json:"sender_info"`
	Fulfillment fulfillmentInfo `json:"fulfillment_info"`
	DeliverInfo deliverInfo     `json:"deliver_info"`
	ParcelInfo  parcelInfo      `json:"parcel_info"`
	VasInfo     *vasInfo        `json:"vas_info,omitempty"`
}

// batch là thân của 2.1: khóa tài khoản và một đơn.
type batch struct {
	user
	Orders []order `json:"orders"`
}

// Nhóm của 1.2: nhóm chung nhúng vào, thêm trường chỉ 1.2 có. Trường tài liệu ghi "Y" không omitempty (thiếu → SPX
// 11001); createOrder chặn trước khi rỗng.
type (
	createSender struct {
		senderInfo
		Name   string `json:"sender_name"`
		Phone  string `json:"sender_phone"`
		Detail string `json:"sender_detail_address"`
	}
	createDeliver struct {
		deliverInfo
		Name        string `json:"deliver_name"`
		Phone       string `json:"deliver_phone"`
		Detail      string `json:"deliver_detail_address"`
		Instruction string `json:"deliver_instruction,omitempty"` // N
	}
	createFulfillment struct {
		fulfillmentInfo
		PaymentRole int `json:"payment_role"`
	}
	createParcel struct {
		parcelInfo
		ItemName string    `json:"parcel_item_name"`
		Items    []itemOut `json:"item_list,omitempty"` // N; chỉ gửi khi giao một phần (Task 625)
	}
)

// orderCreate là một đơn của lô 1.2. order_id (tài liệu: N) luôn gửi: CRM tra lại vận đơn theo mã này (13103, quá giờ).
type orderCreate struct {
	OrderID     string            `json:"order_id"`
	BaseInfo    baseInfo          `json:"base_info"`
	SenderInfo  createSender      `json:"sender_info"`
	Fulfillment createFulfillment `json:"fulfillment_info"`
	DeliverInfo createDeliver     `json:"deliver_info"`
	ParcelInfo  createParcel      `json:"parcel_info"`
	VasInfo     *vasInfo          `json:"vas_info,omitempty"`
}

// createBatch là thân của 1.2: khóa tài khoản và một đơn.
type createBatch struct {
	user
	Orders []orderCreate `json:"orders"`
}

// shipment là dữ liệu chung của báo phí và tạo vận đơn.
type shipment struct {
	from, to fulfillment.Address
	parcel   fulfillment.Parcel
	cod      int64
	service  string
	options  fulfillment.Options
	// instantOn: cấu hình cho phép hỏa tốc (Adapter.instant); false → service "2" bị từ chối (Task 631).
	instantOn bool
}

// serviceType đổi mã dịch vụ CRM sang service_type: rỗng hay "1" → 1 tiêu chuẩn, "2" → 2 hỏa tốc; khác → từ chối.
func serviceType(code string) (int, error) {
	switch code {
	case "", serviceCode:
		return serviceStandard, nil
	case serviceCodeInstant:
		return serviceInstant, nil
	}
	return 0, rejected(codeService, "SPX chỉ có dịch vụ tiêu chuẩn (mã 1) và hỏa tốc (mã 2)")
}

// checkInstant chặn trước các tùy chọn tài liệu 1.2 ghi "instant service not support": COD (QĐ-625-1: môi trường thử
// vẫn nhận nhưng tài liệu cấm, chọn theo tài liệu), cho thử hàng, thu phí khi không nhận (vas_types), giao một phần.
func checkInstant(s shipment) error {
	switch {
	case s.options.DropOff:
		return rejected(codeInstantDropOff, "Hỏa tốc SPX chỉ nhận hàng khi SPX tới kho lấy: bỏ chọn mang ra bưu cục hoặc chọn SPX Tiêu chuẩn")
	case s.cod > 0:
		return rejected(codeInstantCOD,
			"SPX Hỏa tốc không thu hộ (COD): chọn SPX Tiêu chuẩn, hoặc để khách trả trước toàn bộ")
	case s.options.Inspection == inspectionTry || s.options.FeeOnRefuse > 0 || s.options.PartialDelivery == fulfillment.PartialAllow:
		return rejected(codeInstantOption,
			"SPX Hỏa tốc không hỗ trợ cho thử hàng, thu phí khi khách từ chối, giao một phần: bỏ các tùy chọn đó hoặc chọn SPX Tiêu chuẩn")
	}
	return nil
}

// newOrder kiểm giới hạn VN và dựng một đơn (chưa có người gửi, người nhận, khung lấy hàng): dịch vụ (tiêu chuẩn, hỏa
// tốc — hỏa tốc qua checkInstant), địa chỉ 2 cấp (version 2), bảo hiểm bắt buộc của VN (high_value_processing_collection
// = 1, express_insured_value = giá trị khai của kiện; không khai → từ chối, không khai 0, không lấy COD: QĐ-618-2), cho
// thử hàng (allow_try_on; "view" không hỗ trợ: QĐ-618-1), phí khi không nhận (vas_types "1"; SPX không bảo đảm thu
// đủ), giao một phần (allow_partial_delivery 1 khi allow; danh sách món do createOrder thêm).
func newOrder(acc fulfillment.Account, s shipment) (order, error) {
	st, err := serviceType(s.service)
	if err != nil {
		return order{}, err
	}
	if s.options.DropOff && s.options.Pickup {
		return order{}, rejected(codeHandover, "chỉ chọn một: hãng tới kho lấy hoặc shop mang ra bưu cục")
	}
	if st == serviceInstant {
		if !s.instantOn {
			return order{}, rejected(codeInstantDisabled,
				"SPX Hỏa tốc chưa áp dụng cho đơn ngoài sàn (SPX xác nhận 01/12): chọn SPX Tiêu chuẩn")
		}
		if err := checkInstant(s); err != nil {
			return order{}, err
		}
	}
	insured := s.parcel.DeclaredValue
	if insured <= 0 {
		return order{}, rejected(codeDeclaredValue,
			"SPX bắt buộc khai giá trị hàng để bảo hiểm: nhập giá trị khai của kiện (thường là tổng tiền đơn)")
	}
	if err := checkParcel(s.parcel, s.cod, insured); err != nil {
		return order{}, err
	}
	r, err := mapRoute(acc, s.from, s.to)
	if err != nil {
		return order{}, err
	}
	o := order{
		BaseInfo:   baseInfo{ServiceType: st},
		SenderInfo: senderInfo{State: r.fromState, City: r.fromCity, Version: addressVersion},
		Fulfillment: fulfillmentInfo{
			HighValue: 1, CollectType: collectDropOff, CODAmount: max(s.cod, 0),
		},
		DeliverInfo: deliverInfo{State: r.toState, City: r.toCity, Version: addressVersion},
		ParcelInfo: parcelInfo{
			Weight: weightKg(s.parcel.WeightGrams), Length: s.parcel.LengthCm, Width: s.parcel.WidthCm,
			Height: s.parcel.HeightCm, ItemQuantity: s.parcel.ItemCount, InsuredValue: insured,
		},
	}
	if s.cod > 0 {
		o.Fulfillment.CODCollection = 1
	}
	if o.Fulfillment.CollectType = collectPickup; s.options.DropOff {
		o.Fulfillment.CollectType = collectDropOff
	}
	switch s.options.Inspection {
	case inspectionTry:
		o.Fulfillment.TryOn = 1
	case "", inspectionNone:
	case inspectionView:
		return order{}, rejected(codeInspectionView,
			"SPX không có tùy chọn cho xem hàng, chỉ có cho thử hàng: chọn \"cho thử\" hoặc \"không cho xem\"")
	default:
		return order{}, rejected("spx_inspection", "tùy chọn xem hàng không hợp lệ")
	}
	if s.options.FeeOnRefuse > 0 {
		o.VasInfo = &vasInfo{Types: []string{vasCollectFee}, CollectFeeAmount: s.options.FeeOnRefuse}
	}
	switch s.options.PartialDelivery {
	case fulfillment.PartialAllow:
		o.Fulfillment.Partial = 1
	case "", fulfillment.PartialDeny:
	default:
		return order{}, rejected(codePartialDelivery, "tùy chọn giao một phần không hợp lệ")
	}
	return o, nil
}

// itemList dựng parcel_info.item_list của 1.2 từ món của CRM: mỗi món có tên (cắt 256 ký tự), gam > 0, giá ≥ 0, số
// lượng > 0; không có món hay món sai → từ chối spx_partial_items (không đoán khối lượng, QĐ-625-5).
func itemList(items []fulfillment.ParcelItem) ([]itemOut, error) {
	bad := rejected(codePartialItems,
		"giao một phần cần danh sách món có tên, khối lượng (gam) mỗi món, giá, số lượng")
	if len(items) == 0 {
		return nil, bad
	}
	out := make([]itemOut, 0, len(items))
	for _, it := range items {
		name := strings.TrimSpace(it.Name)
		if name == "" || it.WeightGrams <= 0 || it.Price < 0 || it.Qty <= 0 {
			return nil, bad
		}
		if r := []rune(name); len(r) > maxItemName {
			name = string(r[:maxItemName])
		}
		out = append(out, itemOut{
			Name: name, Weight: strconv.Itoa(it.WeightGrams), Price: strconv.FormatInt(it.Price, 10), Quantity: it.Qty,
		})
	}
	return out, nil
}

// checkParcel chặn trước khi gọi mạng theo giới hạn VN của tài liệu (docs/carriers/spx.md mục Giới hạn).
func checkParcel(p fulfillment.Parcel, cod, insured int64) error {
	switch {
	case p.WeightGrams <= 0 || p.WeightGrams > maxWeightGrams:
		return rejected(codeWeight, "khối lượng kiện phải trên 0 và tối đa 15 kg")
	case p.LengthCm > maxSideCm || p.WidthCm > maxSideCm || p.HeightCm > maxSideCm:
		return rejected(codeSize, "mỗi cạnh kiện tối đa 60 cm")
	case p.LengthCm < 0 || p.WidthCm < 0 || p.HeightCm < 0:
		return rejected(codeSize, "kích thước kiện không được âm")
	case p.LengthCm*p.WidthCm*p.HeightCm > maxVolumeCm3:
		return rejected(codeSize, "thể tích kiện (dài × rộng × cao) tối đa 90.000 cm³")
	case cod < 0 || cod > maxCOD:
		return rejected(codeCOD, "tiền thu hộ tối đa 20.000.000 đ")
	case insured >= maxInsured:
		return rejected(codeInsured, "giá trị khai bảo hiểm (giá trị khai của kiện) phải dưới 20.000.000 đ")
	}
	return nil
}

// phone chuẩn hóa SĐT (bỏ khoảng trắng, dấu chấm, gạch, "+" đầu) và kiểm luật VN của 1.2: bắt đầu 1800/1900 → 8 hoặc
// 10 số; bắt đầu 0 → 10–11 số; bắt đầu 84 → 11–12 số. Sai → từ chối spx_phone_invalid (lỗi không chứa số).
func phone(p logging.Phone, who string) (string, error) {
	s := strings.NewReplacer(" ", "", ".", "", "-", "").Replace(strings.TrimSpace(string(p)))
	s = strings.TrimPrefix(s, "+")
	bad := rejected(codePhone, "số liên hệ của "+who+" không hợp lệ (0 + 9–10 số, 84 + 9–10 số, 1800/1900 + 4 hoặc 6 số)")
	if s == "" || strings.Trim(s, "0123456789") != "" {
		return "", bad
	}
	n := len(s)
	switch {
	case strings.HasPrefix(s, "1800") || strings.HasPrefix(s, "1900"):
		if n == 8 || n == 10 {
			return s, nil
		}
	case strings.HasPrefix(s, "0"):
		if n == 10 || n == 11 {
			return s, nil
		}
	case strings.HasPrefix(s, "84"):
		if n == 11 || n == 12 {
			return s, nil
		}
	}
	return "", bad
}

// weightKg viết số gam nguyên thành kg thập phân (700 → 0.7), không qua số thực.
func weightKg(g int) json.Number {
	s := strings.TrimRight(fmt.Sprintf("%d.%03d", g/1000, g%1000), "0")
	return json.Number(strings.TrimSuffix(s, "."))
}

// money đổi số JSON của hãng (đồng) sang int64: số nguyên đọc thẳng; số lẻ làm tròn gần nhất; rỗng, không phải số,
// ngoài khoảng → false.
func money(n json.Number) (int64, bool) {
	if v, err := strconv.ParseInt(n.String(), 10, 64); err == nil {
		return v, true
	}
	f, err := strconv.ParseFloat(n.String(), 64)
	if err != nil || math.IsNaN(f) || math.IsInf(f, 0) || math.Abs(f) > 1e15 {
		return 0, false
	}
	return int64(math.Round(f)), true
}

// findFail trả dòng fail_list của order_id id (hay dòng duy nhất khi hãng không ghi order_id).
func findFail(fs []failItem, id string) (failItem, bool) {
	return failBy(fs, id, func(f failItem) string { return f.OrderID })
}

// failBy trả dòng fail_list có key(dòng) = id; không có mà fail_list chỉ một dòng không ghi mã → dòng đó.
func failBy(fs []failItem, id string, key func(failItem) string) (failItem, bool) {
	if i := slices.IndexFunc(fs, func(f failItem) bool { return key(f) == id }); i >= 0 {
		return fs[i], true
	}
	if len(fs) == 1 && key(fs[0]) == "" {
		return fs[0], true
	}
	return failItem{}, false
}
