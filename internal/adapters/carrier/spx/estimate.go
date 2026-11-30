package spx

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Ước tính phí đổi địa chỉ (Task 624) bằng 2.3 Estimate Address Adjustment Fee
// (/open/api/v1/order/estimate_address_adjustment_fee): chỉ đọc ở SPX. Gọi thật 30/11 (môi trường thử): tỉnh phải là
// tên đầy đủ SPX lưu ("Thành phố Hồ Chí Minh"; tên ngắn của tệp địa chỉ → 99001 "location … not found"), cần
// *_address_version = 2 như 1.2, và cần sender_detail_address (tài liệu "Y") lẫn deliver_detail_address (tài liệu
// không bắt buộc, SPX thật trả 11001 "deliver_detail_address can not be null or empty" — Task 626). Tên đầy đủ, số nhà
// chỉ lấy từ dữ liệu SPX (1.3 của chính đơn), không có bảng đổi tên trong mã.

// addressFeeBody là thân 2.3 (phẳng). deliver_post_code: cột bắt buộc "Y" nhưng mô tả "For VN: Optional" → gửi rỗng.
// deliver_detail_address là số nhà người nhận HIỆN TẠI (1.3), không phải số nhà mới: số nhà mới không rời CRM trước
// khi đổi thật, phí theo phường; không lưu vào bảng ước tính (QĐ-624, QĐ-626-1).
type addressFeeBody struct {
	user
	TrackingNo      string `json:"tracking_no"`
	SenderState     string `json:"sender_state"`
	SenderCity      string `json:"sender_city"`
	SenderDistrict  string `json:"sender_district"`
	SenderPostCode  string `json:"sender_post_code"`
	SenderLongitude string `json:"sender_longitude"`
	SenderLatitude  string `json:"sender_latitude"`
	SenderDetail    string `json:"sender_detail_address"`
	DeliverState    string `json:"deliver_state"`
	DeliverCity     string `json:"deliver_city"`
	DeliverDistrict string `json:"deliver_district"`
	DeliverPostCode string `json:"deliver_post_code"`
	DeliverDetail   string `json:"deliver_detail_address"`
	SenderVersion   int    `json:"sender_address_version"`
	DeliverVersion  int    `json:"deliver_address_version"`
}

type addressFeeData struct {
	Estimated json.Number `json:"estimated_shipping_fee"`
	Adjust    json.Number `json:"address_adjustment_fee"`
}

// EstimateAddressFee ước tính phí nếu đổi nơi nhận của vận đơn trackingCode sang tỉnh, phường của to: đọc 1.3 của
// vận đơn, bên gửi gửi nguyên như SPX lưu, bên nhận là tỉnh (stateName), phường mới. Trả estimated_shipping_fee (phí
// ship theo địa chỉ mới) và address_adjustment_fee (phí đổi địa chỉ). Lỗi: phường chưa khớp, thiếu khóa → chặn trước
// mạng; 1.3 lỗi → như 1.3; 1.3 thiếu tỉnh, phường, số nhà bên gửi hay số nhà bên nhận → chưa gửi
// (spx_detail_incomplete), không gọi 2.3; ret_code khác 0 → theo bảng mã (kindRead); thiếu hay âm số phí → bad reply.
func (a *Adapter) EstimateAddressFee(ctx context.Context, acc fulfillment.Account, trackingCode string,
	to fulfillment.Address,
) (fulfillment.AddressFee, error) {
	u, err := userOf(acc)
	if err != nil {
		return fulfillment.AddressFee{}, fmt.Errorf("ước tính phí đổi địa chỉ SPX: %w", err)
	}
	state, city, err := mapPlace(acc, to)
	if err != nil {
		return fulfillment.AddressFee{}, fmt.Errorf("ước tính phí đổi địa chỉ SPX: %w", err)
	}
	cur, err := a.detail(ctx, u, trackingCode)
	if err != nil {
		return fulfillment.AddressFee{}, fmt.Errorf("đọc đơn SPX trước khi ước tính phí đổi địa chỉ: %w", err)
	}
	s := cur.SenderInfo
	for _, f := range [][2]string{
		{cur.TrackingNo, "tracking_no"},
		{s.State, "sender_state"},
		{s.City, "sender_city"},
		{s.Detail, "sender_detail_address"},
		{cur.DeliverInfo.Detail, "deliver_detail_address"},
	} {
		if strings.TrimSpace(f[0]) == "" {
			return fulfillment.AddressFee{}, fmt.Errorf("ước tính phí đổi địa chỉ SPX: %w", incomplete(f[1]))
		}
	}
	body := addressFeeBody{
		user: u, TrackingNo: cur.TrackingNo, SenderState: s.State, SenderCity: s.City, SenderDistrict: s.District,
		SenderPostCode: s.PostCode, SenderLongitude: s.Longitude, SenderLatitude: s.Latitude, SenderDetail: s.Detail,
		DeliverState: stateName(state, cur.DeliverInfo.State, s.State), DeliverCity: city,
		DeliverDetail: cur.DeliverInfo.Detail, SenderVersion: addressVersion, DeliverVersion: addressVersion,
	}
	var d addressFeeData
	if err := a.call(ctx, kindRead, "/open/api/v1/order/estimate_address_adjustment_fee", body, &d); err != nil {
		return fulfillment.AddressFee{}, fmt.Errorf("ước tính phí đổi địa chỉ SPX: %w", err)
	}
	ship, ok1 := money(d.Estimated)
	adj, ok2 := money(d.Adjust)
	if !ok1 || !ok2 || ship < 0 || adj < 0 {
		return fulfillment.AddressFee{}, fmt.Errorf("ước tính phí đổi địa chỉ SPX: %w", notSent(codeBadReply))
	}
	return fulfillment.AddressFee{ShippingFee: ship, AdjustmentFee: adj}, nil
}

// stateName là tên tỉnh gửi SPX cho tỉnh short (tên của tệp địa chỉ): trùng một tên SPX đang lưu ở 1.3 của đơn
// (known: tỉnh nhận hiện tại, tỉnh gửi) → dùng đúng tên đó (tên đầy đủ); không → short.
func stateName(short string, known ...string) string {
	for _, k := range known {
		if sameState(k, short) {
			return strings.TrimSpace(k)
		}
	}
	return short
}

// sameState: tên tỉnh SPX lưu full (1.3, có thể đầy đủ "Thành phố Hà Nội") là tỉnh short của tệp địa chỉ ("Hà Nội"):
// bằng nhau, hay full kết thúc bằng " " + short. 34 tỉnh sau sáp nhập không tên nào là đuôi của tên khác.
func sameState(full, short string) bool {
	f, s := strings.TrimSpace(full), strings.TrimSpace(short)
	return s != "" && (f == s || strings.HasSuffix(f, " "+s))
}
