package spx_test

import (
	"context"
	"encoding/json"
	"regexp"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Task 625: SPX Hỏa tốc (service_type 2) và giao một phần (allow_partial_delivery, item_list) theo tài liệu 1.1, 1.2,
// 1.3, 2.1; máy chủ giả nói như gọi thật của môi trường thử (30/11): hỏa tốc nội vùng HCM → HCM 15.000 đ, khác vùng
// 13051, mã vận đơn hỏa tốc dạng VN…BU.

// hcmToHCM là đơn mẫu TP. Hồ Chí Minh → TP. Hồ Chí Minh (nội vùng), không COD.
func hcmToHCM(e *env) fulfillment.QuoteInput {
	in := hanoiToHCM(e)
	in.From.ProvinceCode, in.From.WardCode = "79", "26734"
	in.COD = 0
	return in
}

func hcmAccount(e *env) fulfillment.Account {
	acc := e.acc
	acc.Pickup.ProvinceCode, acc.Pickup.WardCode = "79", "26734"
	return acc
}

func serviceTypes(t *testing.T, e *env, op string) []float64 {
	t.Helper()
	var out []float64
	for _, r := range e.srv.Requests(op) {
		var b struct {
			ServiceType *float64 `json:"service_type"` // 1.1: service_type ở gốc thân
			Orders      []struct {
				BaseInfo map[string]any `json:"base_info"`
			} `json:"orders"`
		}
		if err := json.Unmarshal(r.Body, &b); err != nil {
			t.Fatalf("thân %s: %v", op, err)
		}
		switch {
		case b.ServiceType != nil:
			out = append(out, *b.ServiceType)
		case len(b.Orders) == 1:
			v, _ := b.Orders[0].BaseInfo["service_type"].(float64)
			out = append(out, v)
		default:
			t.Fatalf("thân %s không có service_type: %s", op, r.Body)
		}
	}
	return out
}

// Báo phí không chỉ định dịch vụ, nội vùng, không COD → hai dòng: tiêu chuẩn (mẫu tài liệu) và hỏa tốc (15.000 đ như
// gọi thật); hai lần 2.1, service_type 1 rồi 2.
func TestInstantQuoteSameRegion(t *testing.T) {
	e := newEnv(t)
	qs, err := e.ad.Quote(ctx(t), hcmAccount(e), hcmToHCM(e))
	if err != nil || len(qs) != 2 {
		t.Fatalf("Quote = %+v %v", qs, err)
	}
	if qs[0].Service != "1" || qs[0].ServiceName != "SPX Tiêu chuẩn" || qs[0].Total != 32400 {
		t.Errorf("tiêu chuẩn = %+v", qs[0])
	}
	if qs[0].Express || qs[1].Service != "2" || qs[1].ServiceName != "SPX Hỏa tốc" || qs[1].Total != 15000 || !qs[1].Express {
		t.Errorf("hỏa tốc = %+v", qs[1])
	}
	if got := serviceTypes(t, e, carriertest.OpQuote); len(got) != 2 || got[0] != 1 || got[1] != 2 {
		t.Errorf("service_type đã gửi = %v", got)
	}
	o := lastBody(t, e, carriertest.OpQuote).Orders[0]
	if o.Fulfil["cod_collection"] != 0.0 || o.Fulfil["allow_try_on"] != nil || o.Fulfil["allow_partial_delivery"] != nil || o.Vas != nil {
		t.Errorf("hỏa tốc gửi tùy chọn không hỗ trợ: fulfil %v vas %v", o.Fulfil, o.Vas)
	}
}

// Khác vùng: 2.1 hỏa tốc trả 13051 (gọi thật HCM → Hà Nội) → chỉ dòng tiêu chuẩn, không lỗi cả lần báo; chỉ định "2"
// khác vùng → lỗi từ chối như mọi mã fail_list.
func TestInstantQuoteOtherRegion(t *testing.T) {
	e := newEnv(t)
	in := hanoiToHCM(e)
	in.COD = 0
	qs, err := e.ad.Quote(ctx(t), e.acc, in)
	if err != nil || len(qs) != 1 || qs[0].Service != "1" {
		t.Fatalf("Quote khác vùng = %+v %v", qs, err)
	}
	if n := e.srv.Calls(carriertest.OpQuote); n != 2 {
		t.Errorf("gọi 2.1 %d lần, muốn 2 (tiêu chuẩn + hỏi hỏa tốc)", n)
	}
	in.Service = "2"
	_, err = e.ad.Quote(ctx(t), e.acc, in)
	carrierErr(t, "chỉ hỏa tốc, khác vùng", err, fulfillment.ClassRejected, "spx_13051")
	// Hỏa tốc lỗi khác (hãng bận) cũng chỉ bỏ dòng hỏa tốc; tiêu chuẩn lỗi → lỗi như cũ, không hỏi hỏa tốc.
	e.srv.Reset()
	e.srv.SetInstantMode(carriertest.ModeFailBeforeSend)
	qs, err = e.ad.Quote(ctx(t), hcmAccount(e), hcmToHCM(e))
	if err != nil || len(qs) != 1 || qs[0].Service != "1" {
		t.Errorf("hỏa tốc lỗi 503 = %+v %v", qs, err)
	}
	// Hỏa tốc treo: lần hỏi hỏa tốc có hạn con (nửa thời gian còn lại), dòng tiêu chuẩn về trước hạn của bên gọi.
	e.srv.Reset()
	e.srv.SetInstantMode(carriertest.ModeTimeoutAfterSend)
	qctx, cancel := context.WithTimeout(t.Context(), time.Second)
	qs, err = e.ad.Quote(qctx, hcmAccount(e), hcmToHCM(e))
	late := qctx.Err()
	cancel()
	if err != nil || len(qs) != 1 || qs[0].Service != "1" || late != nil {
		t.Errorf("hỏa tốc treo = %+v %v, quá hạn bên gọi: %v", qs, err, late)
	}
	e.srv.Reset()
	e.srv.SetMode(carriertest.OpQuote, carriertest.ModeReject)
	_, err = e.ad.Quote(ctx(t), hcmAccount(e), hcmToHCM(e))
	carrierErr(t, "tiêu chuẩn bị từ chối", err, fulfillment.ClassRejected, "")
	if n := e.srv.Calls(carriertest.OpQuote); n != 1 {
		t.Errorf("tiêu chuẩn lỗi vẫn hỏi hỏa tốc: %d lần", n)
	}
}

// Đơn có COD, cho thử, thu phí khi từ chối, giao một phần (hỏa tốc không hỗ trợ — tài liệu 1.2): báo phí không hỏi hỏa
// tốc (một lần 2.1); chỉ định "2" → từ chối trước mạng với lời rõ.
func TestInstantUnsupportedOptions(t *testing.T) {
	e := newEnv(t)
	acc := hcmAccount(e)
	cases := []struct {
		name string
		set  func(*fulfillment.QuoteInput)
		code string
	}{
		{"COD", func(in *fulfillment.QuoteInput) { in.COD = 630000 }, "spx_instant_cod"},
		{"cho thử", func(in *fulfillment.QuoteInput) { in.Options.Inspection = "try" }, "spx_instant_option"},
		{"phí khi từ chối", func(in *fulfillment.QuoteInput) { in.Options.FeeOnRefuse = 30000 }, "spx_instant_option"},
		{"giao một phần", func(in *fulfillment.QuoteInput) { in.Options.PartialDelivery = "allow" }, "spx_instant_option"},
	}
	for _, c := range cases {
		e.srv.Reset()
		in := hcmToHCM(e)
		c.set(&in)
		qs, err := e.ad.Quote(ctx(t), acc, in)
		if err != nil || len(qs) != 1 || qs[0].Service != "1" || e.srv.Calls(carriertest.OpQuote) != 1 {
			t.Errorf("%s: báo phí = %+v %v, gọi %d lần", c.name, qs, err, e.srv.Calls(carriertest.OpQuote))
		}
		in.Service = "2"
		_, err = e.ad.Quote(ctx(t), acc, in)
		carrierErr(t, c.name+" (chỉ hỏa tốc)", err, fulfillment.ClassRejected, c.code)
		cr := createReq(e, "E261130INST01")
		cr.From, cr.To, cr.CODAmount, cr.Options, cr.Service = in.From, in.To, in.COD, in.Options, "2"
		_, err = e.ad.CreateShipment(ctx(t), acc, cr)
		carrierErr(t, c.name+" (tạo hỏa tốc)", err, fulfillment.ClassRejected, c.code)
		if n := e.srv.Calls(carriertest.OpCreate) + e.srv.Calls(spxtest.OpPickup); n != 0 {
			t.Errorf("%s: tạo hỏa tốc bị chặn vẫn gọi mạng %d lần", c.name, n)
		}
	}
	in := hcmToHCM(e)
	in.Service = "3"
	_, err := e.ad.Quote(ctx(t), acc, in)
	carrierErr(t, "dịch vụ lạ", err, fulfillment.ClassRejected, "spx_service")
}

var instantTracking = regexp.MustCompile(`^VN\d{12}BU$`)

// Tạo hỏa tốc: 1.1 hỏi khung với service_type 2, 1.2 gửi service_type 2, không gửi tùy chọn không hỗ trợ; mã vận đơn
// dạng VN…BU (không bắt đầu "SPX") được nhận như mã thường và tra lại được bằng 1.3.
func TestInstantCreate(t *testing.T) {
	e := newEnv(t)
	acc := hcmAccount(e)
	cr := createReq(e, "E261130INST02")
	cr.From, cr.To, cr.CODAmount, cr.Service = acc.Pickup, hcmToHCM(e).To, 0, "2"
	res, err := e.ad.CreateShipment(ctx(t), acc, cr)
	if err != nil || !instantTracking.MatchString(res.TrackingCode) {
		t.Fatalf("CreateShipment hỏa tốc = %+v %v", res, err)
	}
	if got := serviceTypes(t, e, spxtest.OpPickup); len(got) != 1 || got[0] != 2 {
		t.Errorf("1.1 service_type = %v, muốn [2]", got)
	}
	o := lastBody(t, e, carriertest.OpCreate).Orders[0]
	if o.BaseInfo["service_type"] != 2.0 || o.Fulfil["cod_collection"] != 0.0 || o.Fulfil["allow_try_on"] != nil ||
		o.Fulfil["allow_partial_delivery"] != nil || o.Vas != nil {
		t.Errorf("thân tạo hỏa tốc: base %v fulfil %v vas %v", o.BaseInfo, o.Fulfil, o.Vas)
	}
	tr, err := e.ad.Track(ctx(t), acc, res.TrackingCode, "")
	if err != nil || tr.TrackingCode != res.TrackingCode {
		t.Errorf("Track mã hỏa tốc = %+v %v", tr, err)
	}
	// Tiêu chuẩn vẫn hỏi 1.1 với service_type 1.
	e.srv.Reset()
	if _, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261130STD01")); err != nil {
		t.Fatal(err)
	}
	if got := serviceTypes(t, e, spxtest.OpPickup); len(got) != 1 || got[0] != 1 {
		t.Errorf("1.1 tiêu chuẩn service_type = %v", got)
	}
}

func partialItems() []fulfillment.ParcelItem {
	return []fulfillment.ParcelItem{
		{Name: "Áo sơ mi trắng - Trắng / M", WeightGrams: 300, Price: 315000, Qty: 1},
		{Name: "Quần âu - Đen / L", WeightGrams: 450, Price: 157500, Qty: 2},
	}
}

// createPartial tạo vận đơn mẫu mã code với tùy chọn giao một phần v và món partialItems, trả đơn trong thân 1.2.
func createPartial(t *testing.T, e *env, code, v string) quoteBodyOrder {
	t.Helper()
	cr := createReq(e, code)
	cr.Options.PartialDelivery, cr.Items = v, partialItems()
	if _, err := e.ad.CreateShipment(ctx(t), e.acc, cr); err != nil {
		t.Fatal(err)
	}
	return lastBody(t, e, carriertest.OpCreate).Orders[0]
}

// Giao một phần: 2.1 gửi allow_partial_delivery 1 và đọc partial_delivery_service_fee vào Breakdown; 1.2 gửi
// allow_partial_delivery 1 và item_list (tên, gam dạng chuỗi, giá dạng chuỗi, số lượng); "deny" hay rỗng → không gửi.
func TestPartialDeliveryCreate(t *testing.T) {
	e := newEnv(t)
	in := hanoiToHCM(e)
	in.Options.PartialDelivery = "allow"
	qs, err := e.ad.Quote(ctx(t), e.acc, in)
	if err != nil || len(qs) != 1 || qs[0].Breakdown["partial_delivery"] != 3000 {
		t.Fatalf("báo phí giao một phần = %+v %v", qs, err)
	}
	if o := lastBody(t, e, carriertest.OpQuote).Orders[0]; o.Fulfil["allow_partial_delivery"] != 1.0 {
		t.Errorf("2.1 fulfil = %v", o.Fulfil)
	}
	o := createPartial(t, e, "E261130PART01", "allow")
	if o.Fulfil["allow_partial_delivery"] != 1.0 {
		t.Errorf("1.2 fulfil = %v", o.Fulfil)
	}
	items, _ := o.Parcel["item_list"].([]any)
	want := []map[string]any{
		{"item_name": "Áo sơ mi trắng - Trắng / M", "item_weight": "300", "item_price": "315000", "item_quantity": 1.0},
		{"item_name": "Quần âu - Đen / L", "item_weight": "450", "item_price": "157500", "item_quantity": 2.0},
	}
	if len(items) != len(want) {
		t.Fatalf("item_list = %v", o.Parcel["item_list"])
	}
	for i, w := range want {
		got, _ := items[i].(map[string]any)
		for k, v := range w {
			if got[k] != v {
				t.Errorf("item_list[%d].%s = %v, muốn %v", i, k, got[k], v)
			}
		}
	}
	for _, v := range []string{"deny", ""} {
		o := createPartial(t, e, "E261130PART0"+map[string]string{"deny": "2", "": "3"}[v], v)
		if o.Fulfil["allow_partial_delivery"] != nil || o.Parcel["item_list"] != nil {
			t.Errorf("%q: gửi giao một phần khi không bật: %v %v", v, o.Fulfil, o.Parcel["item_list"])
		}
	}
}

// Bật giao một phần mà không có món, hay món thiếu gam, số lượng → từ chối trước mạng (không đoán khối lượng);
// giá trị lạ → từ chối.
func TestPartialDeliveryRejected(t *testing.T) {
	e := newEnv(t)
	bad := [][]fulfillment.ParcelItem{
		nil,
		{{Name: "Áo", WeightGrams: 0, Price: 1000, Qty: 1}},
		{{Name: "Áo", WeightGrams: 200, Price: 1000, Qty: 0}},
		{{Name: " ", WeightGrams: 200, Price: 1000, Qty: 1}},
		{{Name: "Áo", WeightGrams: 200, Price: -1, Qty: 1}},
	}
	for i, items := range bad {
		cr := createReq(e, "E261130PBAD01")
		cr.Options.PartialDelivery, cr.Items = "allow", items
		_, err := e.ad.CreateShipment(ctx(t), e.acc, cr)
		carrierErr(t, "món sai #"+string(rune('0'+i)), err, fulfillment.ClassRejected, "spx_partial_items")
	}
	in := hanoiToHCM(e)
	in.Options.PartialDelivery = "maybe"
	_, err := e.ad.Quote(ctx(t), e.acc, in)
	carrierErr(t, "giá trị lạ", err, fulfillment.ClassRejected, "spx_partial_delivery")
	if n := e.srv.Calls(carriertest.OpCreate) + e.srv.Calls(carriertest.OpQuote) + e.srv.Calls(spxtest.OpPickup); n != 0 {
		t.Errorf("ca bị chặn vẫn gọi mạng %d lần", n)
	}
}

// Tin hãng giao một phần (1.3): đơn bật giao một phần, 4001, delivered_item_list ít hơn item_list → bước 4001 là
// partially_delivered (CRM mở "Cần xem", không tự trừ tồn, tiền); giao đủ hay delivered_item_list rỗng → delivered.
func TestPartialDeliveryTrack(t *testing.T) {
	e := newEnv(t)
	cr := createReq(e, "E261130PTRK01")
	cr.Options.PartialDelivery, cr.Items = "allow", partialItems() // tổng 3 món
	res, err := e.ad.CreateShipment(ctx(t), e.acc, cr)
	if err != nil {
		t.Fatal(err)
	}
	e.srv.Push(res.TrackingCode, fulfillment.CarrierEvent{RawStatus: "4001"})
	last := func() fulfillment.Canonical {
		t.Helper()
		tr, err := e.ad.Track(ctx(t), e.acc, res.TrackingCode, "")
		if err != nil || len(tr.Events) == 0 {
			t.Fatalf("Track = %+v %v", tr, err)
		}
		return tr.Events[len(tr.Events)-1].Canonical
	}
	if c := last(); c != fulfillment.CanonDelivered {
		t.Errorf("chưa có delivered_item_list: %s, muốn delivered", c)
	}
	e.srv.SetDelivered(res.TrackingCode, []spxtest.Item{{Name: "Quần âu - Đen / L", Qty: 2}})
	if c := last(); c != fulfillment.CanonPartiallyDelivered {
		t.Errorf("giao 2/3 món: %s, muốn partially_delivered", c)
	}
	e.srv.SetDelivered(res.TrackingCode, []spxtest.Item{{Name: "Áo sơ mi trắng - Trắng / M", Qty: 1}, {Name: "Quần âu - Đen / L", Qty: 2}})
	if c := last(); c != fulfillment.CanonDelivered {
		t.Errorf("giao đủ 3/3: %s, muốn delivered", c)
	}
	// Đơn không bật giao một phần: delivered_item_list (nếu có) không đổi nghĩa 4001.
	plain, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261130PTRK02"))
	if err != nil {
		t.Fatal(err)
	}
	e.srv.Push(plain.TrackingCode, fulfillment.CarrierEvent{RawStatus: "4001"})
	e.srv.SetDelivered(plain.TrackingCode, []spxtest.Item{{Name: "Thời trang", Qty: 0}})
	tr, err := e.ad.Track(ctx(t), e.acc, plain.TrackingCode, "")
	if err != nil || tr.Events[len(tr.Events)-1].Canonical != fulfillment.CanonDelivered {
		t.Errorf("đơn thường: %+v %v", tr, err)
	}
}

// Capabilities khai giao một phần (màn hình chỉ hiện ô mặc định của tài khoản khi hãng có).
func TestPartialDeliveryCapability(t *testing.T) {
	e := newEnv(t)
	if !e.ad.Capabilities().PartialDelivery {
		t.Error("SPX phải khai PartialDelivery")
	}
}
