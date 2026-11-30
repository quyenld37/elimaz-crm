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

// Hằng của tài liệu (Parameter enumeration mapping, 1.2, 2.1): service_type 1 standard; address_version 2 Province /
// Ward; collect_type 1 pickup, 2 drop off; payment_role 1 sender, 2 receiver; vas_types "1" thu phí khi khách không
// nhận.
const (
	serviceStandard  = 1
	serviceCode      = "1"
	serviceName      = "SPX Tiêu chuẩn"
	addressVersion   = 2
	collectPickup    = 1
	collectDropOff   = 2
	paySender        = 1
	payReceiver      = 2
	vasCollectFee    = "1"
	payerReceiver    = "receiver"
	itemName         = "Thời trang"
	levelProvince    = "province"
	levelWard        = "ward"
	inspectionTry    = "try"
	inspectionView   = "view"
	inspectionNone   = "none"
	maxWeightGrams   = 15_000
	maxSideCm        = 60
	maxVolumeCm3     = 90_000
	maxCOD           = 20_000_000
	maxInsured       = 20_000_000 // phải nhỏ hơn (Error-prone fields 3)
	maxOrderIDLength = 32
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

type senderInfo struct {
	State   string `json:"sender_state"`
	City    string `json:"sender_city"`
	Name    string `json:"sender_name,omitempty"`
	Phone   string `json:"sender_phone,omitempty"`
	Detail  string `json:"sender_detail_address,omitempty"`
	Version int    `json:"sender_address_version"`
}

type deliverInfo struct {
	State       string `json:"deliver_state"`
	City        string `json:"deliver_city"`
	Name        string `json:"deliver_name,omitempty"`
	Phone       string `json:"deliver_phone,omitempty"`
	Detail      string `json:"deliver_detail_address,omitempty"`
	Instruction string `json:"deliver_instruction,omitempty"`
	Version     int    `json:"deliver_address_version"`
}

type fulfillmentInfo struct {
	PaymentRole   int    `json:"payment_role,omitempty"`
	CODCollection int    `json:"cod_collection"`
	CODAmount     int64  `json:"cod_amount,omitempty"`
	HighValue     int    `json:"high_value_processing_collection"`
	CollectType   int    `json:"collect_type"`
	PickupTime    *int64 `json:"pickup_time,omitempty"`
	PickupRangeID *int64 `json:"pickup_time_range_id,omitempty"`
	TryOn         int    `json:"allow_try_on,omitempty"`
}

type parcelInfo struct {
	Weight       json.Number `json:"parcel_weight"`
	Length       int         `json:"parcel_length,omitempty"`
	Width        int         `json:"parcel_width,omitempty"`
	Height       int         `json:"parcel_height,omitempty"`
	ItemName     string      `json:"parcel_item_name,omitempty"`
	ItemQuantity int         `json:"parcel_item_quantity,omitempty"`
	InsuredValue int64       `json:"express_insured_value"`
}

type vasInfo struct {
	Types            []string `json:"vas_types"`
	CollectFeeAmount int64    `json:"collect_fee_amount"`
}

// order là một đơn của lô 2.1, 1.2 (OrderID rỗng khi báo phí).
type order struct {
	OrderID     string          `json:"order_id,omitempty"`
	BaseInfo    baseInfo        `json:"base_info"`
	SenderInfo  senderInfo      `json:"sender_info"`
	Fulfillment fulfillmentInfo `json:"fulfillment_info"`
	DeliverInfo deliverInfo     `json:"deliver_info"`
	ParcelInfo  parcelInfo      `json:"parcel_info"`
	VasInfo     *vasInfo        `json:"vas_info,omitempty"`
}

// batch là thân của API lô (2.1, 1.2): khóa tài khoản và một đơn.
type batch struct {
	user
	Orders []order `json:"orders"`
}

// shipment là dữ liệu chung của báo phí và tạo vận đơn.
type shipment struct {
	from, to fulfillment.Address
	parcel   fulfillment.Parcel
	cod      int64
	service  string
	options  fulfillment.Options
}

// newOrder kiểm giới hạn VN và dựng một đơn (chưa có người gửi, người nhận, khung lấy hàng): địa chỉ 2 cấp (version
// 2), bảo hiểm bắt buộc của VN (high_value_processing_collection = 1, express_insured_value = giá trị khai của kiện;
// không khai → từ chối, không khai 0, không lấy COD: QĐ-618-2), cho thử hàng (allow_try_on; "view" không hỗ trợ:
// QĐ-618-1), phí khi không nhận (vas_types "1"; SPX không bảo đảm thu đủ).
func newOrder(acc fulfillment.Account, s shipment) (order, error) {
	if s.service != "" && s.service != serviceCode {
		return order{}, rejected(codeService, "chỉ có dịch vụ tiêu chuẩn (mã 1)")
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
		BaseInfo:   baseInfo{ServiceType: serviceStandard},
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
	if s.options.Pickup {
		o.Fulfillment.CollectType = collectPickup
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
	return o, nil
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
	bad := rejected(codePhone, "số điện thoại "+who+" không hợp lệ (0 + 9–10 số, 84 + 9–10 số, 1800/1900 + 4 hoặc 6 số)")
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
