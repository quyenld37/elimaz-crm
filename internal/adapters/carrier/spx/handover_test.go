package spx_test

import (
	"encoding/json"
	"testing"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Task 629: mặc định của shop là SPX tới kho lấy (collect_type 1); chỉ khi chọn rõ "mang ra bưu cục" (Options.DropOff)
// mới collect_type 2. Hỏa tốc luôn "hãng tới lấy": SPX thật từ chối hỏa tốc + collect_type 2 bằng 13051/13101
// "line collect ability not support" (crm-thu 01/12) nên chọn mang ra bưu cục cùng hỏa tốc bị chặn trước mạng.

// collects là collect_type của mọi thân op đã gửi.
func collects(t *testing.T, e *env, op string) []float64 {
	t.Helper()
	var out []float64
	for _, r := range e.srv.Requests(op) {
		var b quoteBody
		if err := json.Unmarshal(r.Body, &b); err != nil || len(b.Orders) != 1 {
			t.Fatalf("thân %s: %v", op, err)
		}
		v, _ := b.Orders[0].Fulfil["collect_type"].(float64)
		out = append(out, v)
	}
	return out
}

// Không chọn gì (Options rỗng, hay chỉ bên trả phí) → hãng tới lấy: 1.1 tiêu chuẩn rồi 1.2 collect_type 1 kèm khung giờ.
func TestHandoverDefaultsToPickup(t *testing.T) {
	for _, o := range []fulfillment.Options{{}, {Payer: "shop"}, {Pickup: true}} {
		e := newEnv(t)
		cr := createReq(e, "E261201DEF001")
		cr.Options = o
		if _, err := e.ad.CreateShipment(ctx(t), e.acc, cr); err != nil {
			t.Fatalf("%+v: %v", o, err)
		}
		f := lastBody(t, e, carriertest.OpCreate).Orders[0].Fulfil
		if f["collect_type"] != 1.0 || f["pickup_time"] == nil || f["pickup_time_range_id"] == nil {
			t.Errorf("%+v: fulfil = %v, muốn collect_type 1 kèm khung giờ", o, f)
		}
		if got := serviceTypes(t, e, spxtest.OpPickup); len(got) != 1 || got[0] != 1 {
			t.Errorf("%+v: 1.1 service_type = %v", o, got)
		}
	}
}

// Chọn rõ mang ra bưu cục → collect_type 2, không gọi 1.1, không giờ lấy; báo phí cũng collect_type 2.
func TestHandoverDropOff(t *testing.T) {
	e := newEnv(t)
	cr := createReq(e, "E261201DRP001")
	cr.Options = fulfillment.Options{DropOff: true}
	if _, err := e.ad.CreateShipment(ctx(t), e.acc, cr); err != nil {
		t.Fatal(err)
	}
	f := lastBody(t, e, carriertest.OpCreate).Orders[0].Fulfil
	if f["collect_type"] != 2.0 || f["pickup_time"] != nil || e.srv.Calls(spxtest.OpPickup) != 0 {
		t.Errorf("drop off: fulfil %v, gọi 1.1 %d lần", f, e.srv.Calls(spxtest.OpPickup))
	}
	q := hanoiToHCM(e)
	q.Options = fulfillment.Options{DropOff: true}
	if _, err := e.ad.Quote(ctx(t), e.acc, q); err != nil {
		t.Fatal(err)
	}
	if got := collects(t, e, carriertest.OpQuote); len(got) != 1 || got[0] != 2 {
		t.Errorf("báo phí drop off: collect_type = %v", got)
	}
}

// Hỏa tốc luôn collect_type 1 kèm khung của 1.1 service_type 2: ở 1.2 (kể cả tùy chọn rỗng), ở 2.1 chỉ hỏa tốc và ở
// 2.1 hai dịch vụ (khung hỏi riêng cho hỏa tốc, dòng tiêu chuẩn không cần khung).
func TestInstantAlwaysPickup(t *testing.T) {
	e := newEnv(t)
	acc := hcmAccount(e)
	cr := createReq(e, "E261201INS001")
	cr.From, cr.To, cr.CODAmount, cr.Service, cr.Options = acc.Pickup, hcmToHCM(e).To, 0, "2", fulfillment.Options{}
	if _, err := e.ad.CreateShipment(ctx(t), acc, cr); err != nil {
		t.Fatal(err)
	}
	f := lastBody(t, e, carriertest.OpCreate).Orders[0].Fulfil
	if f["collect_type"] != 1.0 || f["pickup_time"] == nil {
		t.Errorf("1.2 hỏa tốc: fulfil %v", f)
	}
	if got := serviceTypes(t, e, spxtest.OpPickup); len(got) != 1 || got[0] != 2 {
		t.Errorf("1.1 service_type = %v, muốn [2]", got)
	}

	e.srv.Reset()
	in := hcmToHCM(e)
	in.Service = "2"
	if _, err := e.ad.Quote(ctx(t), acc, in); err != nil {
		t.Fatal(err)
	}
	f = lastBody(t, e, carriertest.OpQuote).Orders[0].Fulfil
	if f["collect_type"] != 1.0 || f["pickup_time"] == nil || f["pickup_time_range_id"] == nil {
		t.Errorf("2.1 hỏa tốc: fulfil %v", f)
	}
	if got := serviceTypes(t, e, spxtest.OpPickup); len(got) != 1 || got[0] != 2 {
		t.Errorf("2.1: 1.1 service_type = %v, muốn [2]", got)
	}

	e.srv.Reset()
	in.Service = ""
	qs, err := e.ad.Quote(ctx(t), acc, in)
	if err != nil || len(qs) != 2 {
		t.Fatalf("Quote hai dịch vụ = %+v %v", qs, err)
	}
	if got := collects(t, e, carriertest.OpQuote); len(got) != 2 || got[0] != 1 || got[1] != 1 {
		t.Errorf("2.1 hai dịch vụ: collect_type = %v, muốn [1 1]", got)
	}
}

// Chọn mang ra bưu cục + hỏa tốc: chặn trước mạng (mã spx_instant_dropoff) ở 1.2 và 2.1 chỉ hỏa tốc; báo phí hai dịch
// vụ chỉ bỏ dòng hỏa tốc, vẫn còn dòng tiêu chuẩn. Không gọi 1.1, 1.2, 2.1 cho hỏa tốc.
func TestInstantDropOffRejected(t *testing.T) {
	e := newEnv(t)
	acc := hcmAccount(e)
	opt := fulfillment.Options{DropOff: true}
	cr := createReq(e, "E261201INS002")
	cr.From, cr.To, cr.CODAmount, cr.Service, cr.Options = acc.Pickup, hcmToHCM(e).To, 0, "2", opt
	_, err := e.ad.CreateShipment(ctx(t), acc, cr)
	carrierErr(t, "tạo hỏa tốc + mang ra bưu cục", err, fulfillment.ClassRejected, "spx_instant_dropoff")
	in := hcmToHCM(e)
	in.Service, in.Options = "2", opt
	_, err = e.ad.Quote(ctx(t), acc, in)
	carrierErr(t, "báo phí hỏa tốc + mang ra bưu cục", err, fulfillment.ClassRejected, "spx_instant_dropoff")
	if n := e.srv.Calls(carriertest.OpCreate) + e.srv.Calls(carriertest.OpQuote) + e.srv.Calls(spxtest.OpPickup); n != 0 {
		t.Errorf("bị chặn vẫn gọi mạng %d lần", n)
	}
	in.Service = ""
	qs, err := e.ad.Quote(ctx(t), acc, in)
	if err != nil || len(qs) != 1 || qs[0].Service != "1" || e.srv.Calls(carriertest.OpQuote) != 1 {
		t.Errorf("báo phí hai dịch vụ + mang ra bưu cục = %+v %v, gọi 2.1 %d lần", qs, err, e.srv.Calls(carriertest.OpQuote))
	}
}
