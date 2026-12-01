package spx_test

import (
	"testing"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Task 631: SPX trả lời qua nhóm chung (01/12) hỏa tốc chưa áp dụng cho đơn ngoài sàn → tắt mặc định, bật lại bằng
// Config.InstantEnabled (SPX_INSTANT_ENABLED).

// Tắt: báo phí không chỉ định dịch vụ chỉ có dòng tiêu chuẩn, chỉ một lần 2.1 (không hỏi hỏa tốc), cả đơn nội vùng.
func TestInstantDisabledQuoteHasNoInstantLine(t *testing.T) {
	e := newEnv(t, withInstantOff)
	qs, err := e.ad.Quote(ctx(t), hcmAccount(e), hcmToHCM(e))
	if err != nil || len(qs) != 1 || qs[0].Service != "1" || qs[0].Express {
		t.Fatalf("Quote = %+v %v, muốn đúng một dòng tiêu chuẩn", qs, err)
	}
	if n := e.srv.Calls(carriertest.OpQuote); n != 1 {
		t.Errorf("gọi 2.1 %d lần, muốn 1", n)
	}
	if got := serviceTypes(t, e, carriertest.OpQuote); len(got) != 1 || got[0] != 1 {
		t.Errorf("service_type đã gửi = %v", got)
	}
}

// Bật: vẫn có dòng hỏa tốc như Task 625.
func TestInstantEnabledQuoteHasInstantLine(t *testing.T) {
	e := newEnv(t)
	qs, err := e.ad.Quote(ctx(t), hcmAccount(e), hcmToHCM(e))
	if err != nil || len(qs) != 2 || !qs[1].Express || qs[1].Service != "2" {
		t.Fatalf("Quote = %+v %v, muốn hai dòng", qs, err)
	}
}

// Tắt: chỉ định "2" ở báo phí và tạo vận đơn → từ chối trước mạng, mã spx_instant_disabled, không lộ SĐT hay địa chỉ.
func TestInstantDisabledRejectsServiceTwo(t *testing.T) {
	e := newEnv(t, withInstantOff)
	acc := hcmAccount(e)
	in := hcmToHCM(e)
	in.Service = "2"
	_, err := e.ad.Quote(ctx(t), acc, in)
	carrierErr(t, "báo phí hỏa tốc khi tắt", err, fulfillment.ClassRejected, "spx_instant_disabled")
	cr := createReq(e, "E261201INS631")
	cr.From, cr.To, cr.CODAmount, cr.Service = acc.Pickup, hcmToHCM(e).To, 0, "2"
	_, err = e.ad.CreateShipment(ctx(t), acc, cr)
	carrierErr(t, "tạo hỏa tốc khi tắt", err, fulfillment.ClassRejected, "spx_instant_disabled")
	if n := e.srv.Calls(carriertest.OpCreate) + e.srv.Calls(carriertest.OpQuote) + e.srv.Calls(spxtest.OpPickup); n != 0 {
		t.Errorf("bị chặn vẫn gọi mạng %d lần", n)
	}
	// Tiêu chuẩn vẫn tạo được.
	if _, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261201STD631")); err != nil {
		t.Errorf("tiêu chuẩn khi tắt hỏa tốc: %v", err)
	}
}

// Cấu hình không đặt InstantEnabled = tắt (mặc định an toàn).
func TestInstantDefaultOff(t *testing.T) {
	if (spx.Config{}).InstantEnabled {
		t.Error("InstantEnabled mặc định phải false")
	}
}
