package spx_test

import (
	"encoding/json"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// lastAddressFee đọc thân 2.3 cuối cùng máy chủ nhận (dạng map phẳng).
func lastAddressFee(t *testing.T, e *env) map[string]any {
	t.Helper()
	rs := e.srv.Requests(spxtest.OpAddressFee)
	if len(rs) == 0 {
		t.Fatal("máy chủ không nhận 2.3")
	}
	var m map[string]any
	if err := json.Unmarshal(rs[len(rs)-1].Body, &m); err != nil {
		t.Fatalf("thân 2.3: %v", err)
	}
	if b := string(rs[len(rs)-1].Body); strings.Contains(b, "Trần Hưng Đạo") || strings.Contains(b, "987000111") ||
		strings.Contains(b, "Khách Thử") {
		t.Errorf("2.3 không được gửi số nhà, SĐT, tên người nhận mới: %s", b)
	}
	return m
}

// EstimateAddressFee (2.3): đọc 1.3 của vận đơn, gửi bên gửi nguyên như SPX lưu (tên tỉnh đầy đủ), bên nhận là tỉnh,
// phường mới với *_address_version = 2, quận và mã bưu chính rỗng; tỉnh mới trùng tỉnh SPX đang ghi ở 1.3 (bên gửi hay
// bên nhận hiện tại) → tên đầy đủ của SPX (gọi thật 30/11: tên ngắn → 99001). Trả phí ship theo địa chỉ mới
// (estimated_shipping_fee) và phí đổi địa chỉ (address_adjustment_fee) theo đồng.
func TestEstimateAddressFee(t *testing.T) {
	e := newEnv(t)
	if !e.ad.Capabilities().AddressFee {
		t.Fatal("SPX phải khai Capabilities.AddressFee")
	}
	tracking := created(t, e, "E261130FEE001")
	e.srv.SetAddressFee(tracking, 35000, 12000.4)

	fee, err := e.ad.EstimateAddressFee(ctx(t), e.acc, tracking, newAddress()) // Hà Nội: trùng tỉnh bên gửi
	if err != nil || fee.ShippingFee != 35000 || fee.AdjustmentFee != 12000 {
		t.Fatalf("EstimateAddressFee = %+v %v", fee, err)
	}
	m := lastAddressFee(t, e)
	if m["tracking_no"] != tracking || m["user_id"] != float64(testUserID) || m["user_secret"] != testUserSecret {
		t.Errorf("mã, khóa: %v %v", m["tracking_no"], m["user_id"])
	}
	if m["sender_state"] != "Thành phố Hà Nội" || m["sender_city"] != "Phường Hoàn Kiếm" || m["sender_detail_address"] == "" ||
		m["sender_address_version"] != 2.0 {
		t.Errorf("bên gửi phải lấy nguyên từ 1.3: %v %v %v", m["sender_state"], m["sender_city"], m["sender_address_version"])
	}
	if m["deliver_state"] != "Thành phố Hà Nội" || m["deliver_city"] != "Phường Ba Đình" || m["deliver_district"] != "" ||
		m["deliver_post_code"] != "" || m["deliver_address_version"] != 2.0 {
		t.Errorf("bên nhận: %v %v %v %v %v", m["deliver_state"], m["deliver_city"], m["deliver_district"],
			m["deliver_post_code"], m["deliver_address_version"])
	}
	if m["deliver_detail_address"] != e.srv.Detail(tracking, "deliver_info", "deliver_detail_address") {
		t.Errorf("2.3 gửi số nhà người nhận hiện tại của 1.3 (gọi thật 30/11 đòi), không phải số nhà mới: %v",
			m["deliver_detail_address"])
	}

	hcm := fulfillment.Address{ProvinceCode: "79", WardCode: "26734"} // trùng tỉnh bên nhận hiện tại
	if _, err := e.ad.EstimateAddressFee(ctx(t), e.acc, tracking, hcm); err != nil {
		t.Fatalf("tỉnh nhận hiện tại: %v", err)
	}
	if m := lastAddressFee(t, e); m["deliver_state"] != "Thành phố Hồ Chí Minh" || m["deliver_city"] != "Phường Sài Gòn" {
		t.Errorf("tỉnh nhận hiện tại phải dùng tên đầy đủ của 1.3: %v %v", m["deliver_state"], m["deliver_city"])
	}
	if e.srv.Calls(spxtest.OpUpdate) != 0 {
		t.Error("ước tính phí không được sửa đơn (1.11)")
	}
}

// Lỗi của 2.3: tỉnh mới không có trong 1.3 của đơn → gửi tên tệp địa chỉ, SPX không tìm thấy (99001) → lỗi spx_99001
// (không bịa tên đầy đủ); vận đơn lạ → spx_13251; phường chưa khớp, thiếu khóa → chặn trước mạng; 1.3 lỗi tạm → chưa
// gửi.
func TestEstimateAddressFeeErrors(t *testing.T) {
	e := newEnv(t)
	tracking := created(t, e, "E261130FEE002")
	acc := e.acc
	loc := testLocations()
	loc["province:37"], loc["ward:14000"] = "Ninh Bình", "Phường Hoa Lư"
	acc.Locations = loc

	_, err := e.ad.EstimateAddressFee(ctx(t), acc, tracking, fulfillment.Address{ProvinceCode: "37", WardCode: "14000"})
	carrierErr(t, "tỉnh ngoài 1.3", err, fulfillment.ClassNotSentRetry, "spx_99001")
	if m := lastAddressFee(t, e); m["deliver_state"] != "Ninh Bình" {
		t.Errorf("tỉnh ngoài 1.3 gửi tên tệp địa chỉ: %v", m["deliver_state"])
	}

	_, err = e.ad.EstimateAddressFee(ctx(t), e.acc, "SPXVN218899999999", newAddress())
	carrierErr(t, "vận đơn lạ", err, fulfillment.ClassRejected, "spx_13251")

	n := e.srv.Calls(spxtest.OpAddressFee)
	unmapped := newAddress()
	unmapped.WardCode = "99999"
	_, err = e.ad.EstimateAddressFee(ctx(t), e.acc, tracking, unmapped)
	carrierErr(t, "phường chưa khớp", err, fulfillment.ClassRejected, "address_unmapped")
	noCreds := e.acc
	noCreds.Creds = nil
	_, err = e.ad.EstimateAddressFee(ctx(t), noCreds, tracking, newAddress())
	carrierErr(t, "thiếu khóa", err, fulfillment.ClassAuth, "spx_no_credentials")
	e.srv.SetMode(spxtest.OpSearch, carriertest.ModeFailBeforeSend)
	_, err = e.ad.EstimateAddressFee(ctx(t), e.acc, tracking, newAddress())
	carrierErr(t, "1.3 lỗi tạm", err, fulfillment.ClassNotSentRetry, "http_503")
	e.srv.SetMode(spxtest.OpSearch, "")
	if e.srv.Calls(spxtest.OpAddressFee) != n {
		t.Errorf("2.3 bị gọi khi phải chặn trước (%d → %d)", n, e.srv.Calls(spxtest.OpAddressFee))
	}
}
