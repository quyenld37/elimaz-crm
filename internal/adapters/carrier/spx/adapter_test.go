package spx_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/logging"
)

const (
	testAppID      = 100123
	testAppSecret  = "spx-app-secret-thu"
	testUserID     = 277447632848309
	testUserSecret = "a51ca7b9-0000-4000-8000-000000000000"
	// Địa chỉ mẫu dùng để quét rò rỉ (cùng SĐT mẫu của carriertest).
	samplePickupLine = "1 Hàng Bài"
)

// sample đọc trường "reply" của testdata/<name> (mẫu chép từ tài liệu SPX, phải có dòng nguồn "_source").
func sample(t *testing.T, name string) json.RawMessage {
	t.Helper()
	var f map[string]json.RawMessage
	b, err := os.ReadFile(filepath.Join("testdata", name))
	if err == nil {
		err = json.Unmarshal(b, &f)
	}
	if err != nil || len(f["_source"]) <= len(`""`) || len(f["reply"]) == 0 {
		t.Fatalf("testdata/%s: thiếu _source hay reply (%v)", name, err)
	}
	return f["reply"]
}

// locMap là bảng đổi mã địa giới CRM → tên SPX của test (SPX nhận tên: carrier_code = tên).
type locMap map[string]string

func (m locMap) Carrier(level, our string) (string, bool) {
	c, ok := m[level+":"+our]
	return c, ok
}

// Mã CRM của carriertest (01/00004, 01/00070) và ca Hà Nội → TP. Hồ Chí Minh (79/26734) đổi sang tên SPX bộ 2025.
func testLocations() locMap {
	return locMap{
		"province:01": "Hà Nội", "ward:00004": "Phường Ba Đình", "ward:00070": "Phường Hoàn Kiếm",
		"province:79": "Hồ Chí Minh", "ward:26734": "Phường Sài Gòn",
	}
}

// addressXLSX dựng tệp địa chỉ .xlsx (trang đầu, dòng 1 tiêu đề).
func addressXLSX(t *testing.T, header []string, rows ...[]string) []byte {
	t.Helper()
	f := excelize.NewFile()
	t.Cleanup(func() { _ = f.Close() })
	sheet := f.GetSheetName(0)
	for i, r := range append([][]string{header}, rows...) {
		for j, v := range r {
			name, _ := excelize.CoordinatesToCellName(j+1, i+1)
			if v != "" && f.SetCellStr(sheet, name, v) != nil {
				t.Fatalf("ô %s", name)
			}
		}
	}
	buf, err := f.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func sampleAddressFile(t *testing.T) []byte {
	return addressXLSX(t, []string{"State", "Ward", "Longitude", "Latitude"},
		[]string{"Hà Nội", "Phường Ba Đình", "105.8", "21.0"},
		[]string{"Hà Nội", "Phường Hoàn Kiếm", "", ""},
		[]string{"Hồ Chí Minh", "Phường Sài Gòn", "", ""},
		[]string{"Hà Nội", "Phường Ba Đình", "", ""}, // trùng: bỏ
		[]string{" Ninh Bình ", " Xã Trực Ninh ", "", ""},
	)
}

type env struct {
	srv *spxtest.Server
	hs  *httptest.Server
	ad  *spx.Adapter
	acc fulfillment.Account
}

type envOpt func(*spx.Config, *spxtest.Options)

// withInstantOff là cấu hình mặc định của máy chủ thật: chưa đặt SPX_INSTANT_ENABLED (Task 631).
func withInstantOff(c *spx.Config, _ *spxtest.Options) { c.InstantEnabled = false }

func newEnv(t *testing.T, opts ...envOpt) *env {
	t.Helper()
	so := spxtest.Options{
		AppID: testAppID, AppSecret: testAppSecret, UserID: testUserID, UserSecret: testUserSecret,
		Quote: sample(t, "quote.json"), PickupTime: sample(t, "pickup_time.json"), CreateOrd: sample(t, "create_order.json"),
		AddressFile: sampleAddressFile(t), Hang: 2 * time.Second,
	}
	// Hỏa tốc bật sẵn trong test (Task 625/629 kiểm đường hỏa tốc); withInstantOff kiểm mặc định thật (Task 631).
	cfg := spx.Config{AppID: testAppID, AppSecret: logging.Secret(testAppSecret), InstantEnabled: true}
	for _, o := range opts {
		o(&cfg, &so)
	}
	srv := spxtest.New(so)
	hs := httptest.NewServer(srv)
	t.Cleanup(hs.Close)
	cfg.BaseURL, cfg.HTTPClient = hs.URL, hs.Client()
	e := &env{srv: srv, hs: hs, ad: spx.New(cfg)}
	e.acc.ID, e.acc.CarrierKey, e.acc.Environment = uuid.New(), spx.Key, "sandbox"
	e.acc.ExternalAccountRef, e.acc.RouteKey = "spx-1", "rk-spx-1"
	e.acc.Creds = fulfillment.Credentials{"user_id": "277447632848309", "user_secret": testUserSecret}
	e.acc.Pickup.Name, e.acc.Pickup.Phone, e.acc.Pickup.Line = "Kho MAIN", carriertest.SamplePhone, samplePickupLine
	e.acc.Pickup.ProvinceCode, e.acc.Pickup.WardCode = "01", "00070"
	e.acc.Locations = testLocations()
	return e
}

func ctx(t *testing.T) context.Context {
	c, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	t.Cleanup(cancel)
	return c
}

func carrierErr(t *testing.T, what string, err error, class fulfillment.ErrorClass, code string) {
	t.Helper()
	ce, ok := errors.AsType[*fulfillment.CarrierError](err)
	if !ok || ce.Class != class || (code != "" && ce.Code != code) {
		t.Errorf("%s: lỗi = %v, muốn lớp %s mã %q", what, err, class, code)
	}
	if err != nil && (strings.Contains(err.Error(), carriertest.SamplePhone) || strings.Contains(err.Error(), samplePickupLine) ||
		strings.Contains(err.Error(), testUserSecret) || strings.Contains(err.Error(), testAppSecret)) {
		t.Errorf("%s: lỗi lộ SĐT, địa chỉ hay khóa: %v", what, err)
	}
}

// hanoiToHCM là đơn mẫu Hà Nội → TP. Hồ Chí Minh, 900 g, COD 630.000, giá trị khai 630.000 (màn gửi hàng điền sẵn tổng đơn).
func hanoiToHCM(e *env) fulfillment.QuoteInput {
	return fulfillment.QuoteInput{
		From:   e.acc.Pickup,
		To:     fulfillment.Address{Name: "Khách Thử", Phone: "0987654321", Line: "5 Lê Lợi", ProvinceCode: "79", WardCode: "26734"},
		Parcel: fulfillment.Parcel{WeightGrams: 900, LengthCm: 20, WidthCm: 15, HeightCm: 8, ItemCount: 1, DeclaredValue: 630000},
		COD:    630000, Options: fulfillment.Options{Payer: "shop"},
	}
}

func createReq(e *env, code string) fulfillment.CreateRequest {
	q := hanoiToHCM(e)
	return fulfillment.CreateRequest{
		Code: code, CODAmount: q.COD, ReceiverName: q.To.Name, ReceiverPhone: q.To.Phone, Address: q.To.Line,
		From: q.From, To: q.To, Parcel: q.Parcel, Options: fulfillment.Options{Payer: "shop", Pickup: true, Note: "Gọi trước"},
	}
}

// Mọi yêu cầu có đủ header ký theo tài liệu, chữ ký đúng trên đúng byte thân (máy chủ giả kiểm HMAC), timestamp là
// giây gần hiện tại, random-num là int64; app-secret sai → 1007 → lỗi auth.
func TestSignedHeaders(t *testing.T) {
	e := newEnv(t)
	if _, err := e.ad.CheckConnection(ctx(t), e.acc); err != nil {
		t.Fatal(err)
	}
	r := e.srv.Requests(spxtest.OpVerify)[0]
	if r.AppID != "100123" || r.CheckSign == "" || r.RandomNum == "" || !strings.HasPrefix(r.ContentType, "application/json") {
		t.Fatalf("header = %+v", r)
	}
	if n := len(r.Timestamp); n != 10 {
		t.Errorf("timestamp %q không phải giây (10 chữ số)", r.Timestamp)
	}
	if spxtest.Sign(testAppID, testAppSecret, r.Timestamp, r.RandomNum, r.Body) != r.CheckSign {
		t.Error("chữ ký không khớp thân gửi đi")
	}
	bad := newEnv(t, func(c *spx.Config, _ *spxtest.Options) { c.AppSecret = "sai-bi-mat" })
	_, err := bad.ad.CheckConnection(ctx(t), bad.acc)
	carrierErr(t, "app-secret sai", err, fulfillment.ClassAuth, "spx_1007")
}

// CheckConnection (3.2): khóa đúng → OK; user_secret sai → match_result false → Health{OK:false} + auth; thiếu khóa
// hay user_id không phải số → auth spx_no_credentials, không gọi mạng.
func TestCheckConnection(t *testing.T) {
	e := newEnv(t)
	h, err := e.ad.CheckConnection(ctx(t), e.acc)
	if err != nil || !h.OK {
		t.Fatalf("khóa đúng: %+v %v", h, err)
	}
	wrong := e.acc
	wrong.Creds = fulfillment.Credentials{"user_id": "277447632848309", "user_secret": "sai"}
	h, err = e.ad.CheckConnection(ctx(t), wrong)
	if h.OK || h.Detail != "spx_credentials" {
		t.Errorf("khóa sai: %+v", h)
	}
	carrierErr(t, "khóa sai", err, fulfillment.ClassAuth, "spx_credentials")
	before := e.srv.Calls(spxtest.OpVerify)
	for _, c := range []fulfillment.Credentials{{}, {"user_id": "abc", "user_secret": "x"}, {"user_id": "1"}} {
		acc := e.acc
		acc.Creds = c
		h, err = e.ad.CheckConnection(ctx(t), acc)
		if h.OK {
			t.Errorf("thiếu khóa: OK")
		}
		carrierErr(t, "thiếu khóa", err, fulfillment.ClassAuth, "spx_no_credentials")
	}
	if e.srv.Calls(spxtest.OpVerify) != before {
		t.Error("thiếu khóa mà vẫn gọi mạng")
	}
}

type quoteBody struct {
	UserID     int64            `json:"user_id"`
	UserSecret string           `json:"user_secret"`
	Orders     []quoteBodyOrder `json:"orders"`
}

// quoteBodyOrder là một đơn trong thân 2.1, 1.2 đã gửi.
type quoteBodyOrder struct {
	BaseInfo   map[string]any `json:"base_info"`
	SenderInfo map[string]any `json:"sender_info"`
	Fulfil     map[string]any `json:"fulfillment_info"`
	Deliver    map[string]any `json:"deliver_info"`
	Parcel     map[string]any `json:"parcel_info"`
	Vas        map[string]any `json:"vas_info"`
	OrderID    string         `json:"order_id"`
}

func lastBody(t *testing.T, e *env, op string) quoteBody {
	t.Helper()
	rs := e.srv.Requests(op)
	if len(rs) == 0 {
		t.Fatalf("máy chủ không nhận %s", op)
	}
	var b quoteBody
	if err := json.Unmarshal(rs[len(rs)-1].Body, &b); err != nil || len(b.Orders) != 1 {
		t.Fatalf("thân %s: %v %s", op, err, rs[len(rs)-1].Body)
	}
	return b
}

// Báo phí đơn mẫu (Hà Nội → TP. Hồ Chí Minh, 900 g, COD 630.000) trả Total đúng số mẫu (phản hồi có trường ngoài tài
// liệu và null); thân gửi đi dùng địa chỉ 2 cấp (version 2, tỉnh + phường, không district), bảo hiểm bắt buộc của VN.
func TestQuoteSample(t *testing.T) {
	e := newEnv(t)
	qs, err := e.ad.Quote(ctx(t), e.acc, hanoiToHCM(e))
	if err != nil || len(qs) != 1 {
		t.Fatalf("Quote = %+v %v", qs, err)
	}
	q := qs[0]
	if q.Service != "1" || q.Total != 32400 || q.Breakdown["basic"] != 25000 || q.Breakdown["cod"] != 3150 ||
		q.Breakdown["high_value"] != 2250 || q.Breakdown["vat"] != 2000 {
		t.Errorf("báo phí = %+v", q)
	}
	b := lastBody(t, e, carriertest.OpQuote)
	o := b.Orders[0]
	if b.UserID != testUserID || b.UserSecret != testUserSecret {
		t.Errorf("khóa tài khoản trong thân: %d", b.UserID)
	}
	if o.SenderInfo["sender_state"] != "Hà Nội" || o.SenderInfo["sender_city"] != "Phường Hoàn Kiếm" ||
		o.SenderInfo["sender_address_version"] != 2.0 || o.SenderInfo["sender_district"] != nil {
		t.Errorf("sender_info = %v", o.SenderInfo)
	}
	if o.Deliver["deliver_state"] != "Hồ Chí Minh" || o.Deliver["deliver_city"] != "Phường Sài Gòn" ||
		o.Deliver["deliver_address_version"] != 2.0 || o.Deliver["deliver_district"] != nil || o.Deliver["deliver_phone"] != nil {
		t.Errorf("deliver_info = %v (báo phí không gửi SĐT)", o.Deliver)
	}
	if o.Fulfil["cod_collection"] != 1.0 || o.Fulfil["cod_amount"] != 630000.0 || o.Fulfil["high_value_processing_collection"] != 1.0 {
		t.Errorf("fulfillment_info = %v", o.Fulfil)
	}
	// Bảo hiểm theo giá trị khai của kiện (QĐ-618-2); khối lượng kg từ gam.
	if o.Parcel["parcel_weight"] != 0.9 || o.Parcel["express_insured_value"] != 630000.0 || o.BaseInfo["service_type"] != 1.0 {
		t.Errorf("parcel_info = %v base = %v", o.Parcel, o.BaseInfo)
	}
	// Có khai giá trị → bảo hiểm theo giá trị khai; tùy chọn thử hàng, phí khi không nhận.
	in := hanoiToHCM(e)
	in.Parcel.DeclaredValue = 450000
	in.Options.Inspection, in.Options.FeeOnRefuse = "try", 30000
	if _, err := e.ad.Quote(ctx(t), e.acc, in); err != nil {
		t.Fatal(err)
	}
	o = lastBody(t, e, carriertest.OpQuote).Orders[0]
	if o.Parcel["express_insured_value"] != 450000.0 || o.Fulfil["allow_try_on"] != 1.0 ||
		o.Vas["collect_fee_amount"] != 30000.0 || !slices.Equal(toStrings(o.Vas["vas_types"]), []string{"1"}) {
		t.Errorf("tùy chọn: parcel %v fulfil %v vas %v", o.Parcel, o.Fulfil, o.Vas)
	}
	if _, sent := o.Fulfil["allow_mutual_check"]; sent {
		t.Errorf("allow_mutual_check không được gửi (QĐ-618-1): %v", o.Fulfil)
	}
	in.Service = "3"
	_, err = e.ad.Quote(ctx(t), e.acc, in)
	carrierErr(t, "dịch vụ lạ", err, fulfillment.ClassRejected, "spx_service")
}

// Cho xem hàng: tài liệu chỉ có "allow mutual check" (không nói là cho xem) → không hỗ trợ, chặn trước mạng cả báo phí
// và tạo (QĐ-618-1); không khai giá trị hàng (0, âm) → chặn, không khai 0, không lấy COD (QĐ-618-2).
func TestOptionsRejectedBeforeNetwork(t *testing.T) {
	e := newEnv(t)
	in := hanoiToHCM(e)
	in.Options.Inspection = "view"
	_, err := e.ad.Quote(ctx(t), e.acc, in)
	carrierErr(t, "cho xem hàng", err, fulfillment.ClassRejected, "spx_inspection_view")
	if err == nil || !strings.Contains(err.Error(), "cho thử hàng") {
		t.Errorf("lỗi cho xem hàng phải nói rõ: %v", err)
	}
	cr := createReq(e, "E261130VIEW01")
	cr.Options.Inspection = "view"
	_, err = e.ad.CreateShipment(ctx(t), e.acc, cr)
	carrierErr(t, "tạo, cho xem hàng", err, fulfillment.ClassRejected, "spx_inspection_view")
	in.Options.Inspection = ""
	for _, v := range []int64{0, -1} {
		in.Parcel.DeclaredValue = v
		_, err = e.ad.Quote(ctx(t), e.acc, in)
		carrierErr(t, "không khai giá trị", err, fulfillment.ClassRejected, "spx_declared_value_required")
		if err == nil || !strings.Contains(err.Error(), "giá trị") {
			t.Errorf("lỗi không khai giá trị phải nói rõ: %v", err)
		}
	}
	cr = createReq(e, "E261130DECL01")
	cr.Parcel.DeclaredValue = 0
	_, err = e.ad.CreateShipment(ctx(t), e.acc, cr)
	carrierErr(t, "tạo, không khai giá trị (có COD)", err, fulfillment.ClassRejected, "spx_declared_value_required")
	if n := e.srv.Calls(carriertest.OpQuote) + e.srv.Calls(carriertest.OpCreate) + e.srv.Calls(spxtest.OpPickup); n != 0 {
		t.Errorf("ca bị chặn vẫn gọi mạng %d lần", n)
	}
}

func toStrings(v any) []string {
	xs, _ := v.([]any)
	out := make([]string, 0, len(xs))
	for _, x := range xs {
		s, _ := x.(string)
		out = append(out, s)
	}
	return out
}

// Địa chỉ chưa có tên SPX → address_unmapped (bọc ErrAddressUnmapped) trước khi gọi mạng, cả báo phí và tạo vận đơn.
func TestUnmappedBeforeNetwork(t *testing.T) {
	e := newEnv(t)
	in := hanoiToHCM(e)
	in.To.WardCode = "99999"
	_, err := e.ad.Quote(ctx(t), e.acc, in)
	carrierErr(t, "báo phí", err, fulfillment.ClassRejected, "address_unmapped")
	if !errors.Is(err, fulfillment.ErrAddressUnmapped) {
		t.Errorf("lỗi không bọc ErrAddressUnmapped: %v", err)
	}
	r := createReq(e, "E261118ABC999")
	r.To.ProvinceCode = "48"
	_, err = e.ad.CreateShipment(ctx(t), e.acc, r)
	carrierErr(t, "tạo", err, fulfillment.ClassRejected, "address_unmapped")
	noLoc := e.acc
	noLoc.Locations = nil
	_, err = e.ad.Quote(ctx(t), noLoc, hanoiToHCM(e))
	carrierErr(t, "không bảng địa giới", err, fulfillment.ClassRejected, "address_unmapped")
	if n := e.srv.Calls(carriertest.OpQuote) + e.srv.Calls(carriertest.OpCreate) + e.srv.Calls(spxtest.OpPickup); n != 0 {
		t.Errorf("gọi mạng %d lần", n)
	}
}

// Giới hạn VN của tài liệu chặn trước khi gọi mạng, lỗi rõ (tiếng Việt), không lộ SĐT.
func TestLimitsBeforeNetwork(t *testing.T) {
	e := newEnv(t)
	cases := []struct {
		name string
		set  func(*fulfillment.CreateRequest)
		code string
		msg  string
	}{
		{"khối lượng 0", func(r *fulfillment.CreateRequest) { r.Parcel.WeightGrams = 0 }, "spx_weight_limit", "15 kg"},
		{"khối lượng 15,001 kg", func(r *fulfillment.CreateRequest) { r.Parcel.WeightGrams = 15001 }, "spx_weight_limit", "15 kg"},
		{"cạnh 61 cm", func(r *fulfillment.CreateRequest) { r.Parcel.LengthCm = 61 }, "spx_size_limit", "60 cm"},
		{"thể tích 90 001", func(r *fulfillment.CreateRequest) {
			r.Parcel.LengthCm, r.Parcel.WidthCm, r.Parcel.HeightCm = 60, 50, 31
		}, "spx_size_limit", "90.000"},
		{"COD 20 000 001", func(r *fulfillment.CreateRequest) { r.CODAmount = 20_000_001 }, "spx_cod_limit", "20.000.000"},
		{"bảo hiểm 20 000 000", func(r *fulfillment.CreateRequest) { r.Parcel.DeclaredValue = 20_000_000 }, "spx_insured_limit", "20.000.000"},
		{"SĐT nhận 9 số", func(r *fulfillment.CreateRequest) { r.To.Phone, r.ReceiverPhone = "091234567", "091234567" }, "spx_phone_invalid", "điện thoại"},
		{"SĐT nhận 84 10 số", func(r *fulfillment.CreateRequest) { r.To.Phone = "8491234567" }, "spx_phone_invalid", "điện thoại"},
		{"SĐT gửi có chữ", func(r *fulfillment.CreateRequest) { r.From.Phone = "09x2345678" }, "spx_phone_invalid", "điện thoại"},
		{"mã đơn 33 ký tự", func(r *fulfillment.CreateRequest) { r.Code = strings.Repeat("E", 33) }, "spx_order_id_too_long", "32"},
	}
	for _, c := range cases {
		r := createReq(e, "E261118LIM001")
		c.set(&r)
		_, err := e.ad.CreateShipment(ctx(t), e.acc, r)
		carrierErr(t, c.name, err, fulfillment.ClassRejected, c.code)
		if err == nil || !strings.Contains(err.Error(), c.msg) || !errors.Is(err, fulfillment.ErrRejected) {
			t.Errorf("%s: lỗi %v phải nói %q và bọc ErrRejected", c.name, err, c.msg)
		}
	}
	q := hanoiToHCM(e)
	q.Parcel.WeightGrams = 16000
	_, err := e.ad.Quote(ctx(t), e.acc, q)
	carrierErr(t, "báo phí quá cân", err, fulfillment.ClassRejected, "spx_weight_limit")
	if n := e.srv.Calls(carriertest.OpQuote) + e.srv.Calls(carriertest.OpCreate) + e.srv.Calls(spxtest.OpPickup); n != 0 {
		t.Errorf("gọi mạng %d lần", n)
	}
	// SĐT hợp lệ theo tài liệu: 0 + 9–10 số, 84 + 9–10 số, +84, 1900 8 số, 1800 10 số.
	for _, p := range []logging.Phone{"0912345678", "01234567890", "84912345678", "+84912345678", "19001234", "1800123456"} {
		r := createReq(e, "E2611180P"+strings.TrimPrefix(string(p), "+")[:4])
		r.To.Phone, r.ReceiverPhone = p, p
		if _, err := e.ad.CreateShipment(ctx(t), e.acc, r); err != nil {
			t.Errorf("SĐT %s bị chặn: %v", p, err)
		}
	}
}

// Tạo vận đơn với ShipmentCode = E261118ABC123 → máy chủ nhận order_id đúng mã đó, khung lấy hàng sớm nhất của 1.1
// (collect_type 1); trả mã SPX và phí. Không hãng tới lấy → drop off (2), không gọi 1.1.
func TestCreateWithRef(t *testing.T) {
	e := newEnv(t)
	res, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261118ABC123"))
	if err != nil || !strings.HasPrefix(res.TrackingCode, "SPXVN") || res.Fee != 25000 || !res.FeeKnown {
		t.Fatalf("CreateShipment = %+v %v", res, err)
	}
	if want := (fulfillment.SortCodes{Sort: "674", Zone: "n-33"}); res.Sort != want {
		t.Errorf("mã chia lúc tạo = %+v, muốn %+v", res.Sort, want)
	}
	if !e.srv.Has("E261118ABC123") {
		t.Error("máy chủ không có đơn E261118ABC123")
	}
	o := lastBody(t, e, carriertest.OpCreate).Orders[0]
	if o.OrderID != "E261118ABC123" || o.Fulfil["collect_type"] != 1.0 || o.Fulfil["pickup_time"] != 1659690000.0 ||
		o.Fulfil["pickup_time_range_id"] != 1.0 || o.Fulfil["payment_role"] != 1.0 {
		t.Errorf("thân tạo: id %q fulfil %v", o.OrderID, o.Fulfil)
	}
	if o.SenderInfo["sender_name"] != "Kho MAIN" || o.SenderInfo["sender_phone"] != carriertest.SamplePhone ||
		o.SenderInfo["sender_detail_address"] != samplePickupLine || o.Deliver["deliver_phone"] != "0987654321" ||
		o.Deliver["deliver_instruction"] != "Gọi trước" || o.Parcel["parcel_item_name"] != "Thời trang" {
		t.Errorf("người gửi, nhận: %v %v %v", o.SenderInfo, o.Deliver, o.Parcel)
	}
	r := createReq(e, "E261118ABC124")
	r.Options.Pickup, r.Options.DropOff, r.Options.Payer = false, true, "receiver"
	pickups := e.srv.Calls(spxtest.OpPickup)
	if _, err := e.ad.CreateShipment(ctx(t), e.acc, r); err != nil {
		t.Fatal(err)
	}
	if o = lastBody(t, e, carriertest.OpCreate).Orders[0]; o.Fulfil["collect_type"] != 2.0 || o.Fulfil["pickup_time"] != nil ||
		o.Fulfil["payment_role"] != 2.0 || e.srv.Calls(spxtest.OpPickup) != pickups {
		t.Errorf("drop off: %v, gọi 1.1 thêm %d", o.Fulfil, e.srv.Calls(spxtest.OpPickup)-pickups)
	}
}

// Quá giờ sau khi SPX đã tạo → lỗi không rõ; LookupByCode theo order_id → Found đúng mã; gửi lại cùng mã → 13103 →
// adapter tra lại và trả đúng vận đơn cũ (không tạo thứ hai). Mã chưa tạo → chắc chắn không có.
func TestTimeoutThenLookup(t *testing.T) {
	e := newEnv(t)
	e.srv.SetMode(carriertest.OpCreate, carriertest.ModeTimeoutAfterCreate)
	c, cancel := context.WithTimeout(t.Context(), 300*time.Millisecond)
	_, err := e.ad.CreateShipment(c, e.acc, createReq(e, "E261118ABC200"))
	cancel()
	carrierErr(t, "quá giờ", err, fulfillment.ClassUnknownOutcome, "")
	e.srv.SetMode(carriertest.OpCreate, carriertest.ModeOK)
	lk, err := e.ad.LookupByCode(ctx(t), e.acc, "E261118ABC200")
	if err != nil || !lk.Found || !strings.HasPrefix(lk.TrackingCode, "SPXVN") || lk.RawStatus != "1001" || lk.Inconclusive {
		t.Fatalf("LookupByCode = %+v %v", lk, err)
	}
	res, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261118ABC200"))
	if err != nil || res.TrackingCode != lk.TrackingCode {
		t.Fatalf("gửi lại cùng mã = %+v %v, muốn %s", res, err, lk.TrackingCode)
	}
	if n := e.srv.Calls(carriertest.OpCreate); n != 2 {
		t.Errorf("Calls(create) = %d, muốn 2", n)
	}
	lk, err = e.ad.LookupByCode(ctx(t), e.acc, "E261118NONE01")
	if err != nil || lk.Found || lk.Inconclusive {
		t.Errorf("mã chưa tạo = %+v %v", lk, err)
	}
	// 13103 mà tra không thấy (hãng chưa đồng bộ) → không rõ, chờ người.
	e.srv.SetRet(carriertest.OpCreate, 13103, true)
	_, err = e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261118ABC201"))
	carrierErr(t, "13103 tra không thấy", err, fulfillment.ClassUnknownOutcome, "spx_13103_duplicate")
	// 13103 ở ret_code của cả lô (một đơn mỗi lô) cũng là "mã đã dùng": tra lại, trả vận đơn cũ.
	e.srv.SetMode(carriertest.OpCreate, carriertest.ModeOK)
	first, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261118ABC202"))
	if err != nil {
		t.Fatal(err)
	}
	e.srv.SetRet(carriertest.OpCreate, 13103, false)
	again, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261118ABC202"))
	if err != nil || again.TrackingCode != first.TrackingCode {
		t.Errorf("13103 cấp lô = %+v %v, muốn %s", again, err, first.TrackingCode)
	}
}

// Bảng mã lỗi của tài liệu → lớp lỗi (docs/carriers/spx.md mục Mã lỗi).
func TestErrorCodes(t *testing.T) {
	e := newEnv(t)
	cases := []struct {
		op     string
		code   int
		inFail bool
		class  fulfillment.ErrorClass
	}{
		{carriertest.OpCreate, 13051, true, fulfillment.ClassRejected},
		{carriertest.OpCreate, 10080, true, fulfillment.ClassNotSentRetry},
		{carriertest.OpCreate, 99001, true, fulfillment.ClassUnknownOutcome},
		{carriertest.OpCreate, 12345, true, fulfillment.ClassRejected},
		{carriertest.OpCreate, 12051, false, fulfillment.ClassAuth},
		{carriertest.OpCreate, 1005, false, fulfillment.ClassAuth},
		{carriertest.OpCreate, 1009, false, fulfillment.ClassNotSentRetry},
		{carriertest.OpCreate, 1002, false, fulfillment.ClassUnknownOutcome},
		{carriertest.OpCreate, 99001, false, fulfillment.ClassUnknownOutcome},
		{carriertest.OpCreate, 99004, false, fulfillment.ClassNotSentRetry},
		{carriertest.OpCreate, 1006, false, fulfillment.ClassPermanent},
		{carriertest.OpCreate, 11001, false, fulfillment.ClassRejected},
		{carriertest.OpQuote, 99001, false, fulfillment.ClassNotSentRetry},
		{carriertest.OpQuote, 1002, false, fulfillment.ClassNotSentRetry},
		{carriertest.OpQuote, 13051, true, fulfillment.ClassRejected},
	}
	for i, c := range cases {
		e.srv.Reset()
		e.srv.SetRet(c.op, c.code, c.inFail)
		var err error
		if c.op == carriertest.OpCreate {
			_, err = e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261118ERR"+string(rune('A'+i))))
		} else {
			_, err = e.ad.Quote(ctx(t), e.acc, hanoiToHCM(e))
		}
		carrierErr(t, c.op+" "+string(rune('0'+i%10)), err, c.class, "")
		if ce, ok := errors.AsType[*fulfillment.CarrierError](err); ok && !strings.Contains(ce.Code, "spx_") {
			t.Errorf("mã %d: Code = %q", c.code, ce.Code)
		}
	}
	// Lỗi khi lấy khung giờ (1.1) trước khi tạo: yêu cầu tạo chưa đi → chưa gửi, không bao giờ không rõ.
	e.srv.Reset()
	e.srv.SetRet(spxtest.OpPickup, 99001, false)
	_, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261118PICK1"))
	carrierErr(t, "1.1 lỗi", err, fulfillment.ClassNotSentRetry, "")
	if e.srv.Calls(carriertest.OpCreate) != 0 {
		t.Error("1.1 lỗi mà vẫn gửi tạo")
	}
}

// Mọi mã trạng thái trong testdata/statuses.json (chép từ tài liệu) ra đúng Canonical; mã mơ hồ (3001, 5001, 6002)
// và mã lạ → unknown false.
func TestStatuses(t *testing.T) {
	var raw map[string]json.RawMessage
	var m map[string]fulfillment.Canonical
	b, err := os.ReadFile(filepath.Join("testdata", "statuses.json"))
	if err == nil && json.Unmarshal(b, &raw) == nil {
		err = json.Unmarshal(raw["map"], &m)
	}
	if err != nil || len(m) != 12 || len(raw["_source"]) == 0 {
		t.Fatalf("statuses.json: %d mã, %v", len(m), err)
	}
	ad := spx.New(spx.Config{})
	for code, want := range m {
		got, ok := ad.MapCanonical(code)
		if got != want || ok != (want != fulfillment.CanonUnknown) {
			t.Errorf("MapCanonical(%s) = %s %v, muốn %s", code, got, ok, want)
		}
	}
	if got, ok := ad.MapCanonical("9999"); ok || got != fulfillment.CanonUnknown {
		t.Errorf("mã lạ = %s %v", got, ok)
	}
}

// Locations qua 5.1: tỉnh không trùng, phường theo tên tỉnh cha (tên SPX = mã hãng); tải một lần cho cả lượt đồng bộ;
// tỉnh lạ → từ chối; cấp lạ → ErrNotSupported.
func TestLocationsDownload(t *testing.T) {
	e := newEnv(t)
	ps, err := e.ad.Locations(ctx(t), e.acc, "province", "")
	if err != nil {
		t.Fatal(err)
	}
	names := make([]string, len(ps))
	for i := range ps {
		names[i] = ps[i].Name
		if want := (fulfillment.Location{Level: "province", CarrierCode: names[i], Name: names[i]}); ps[i] != want {
			t.Errorf("tỉnh sai: %+v", ps[i])
		}
	}
	if want := []string{"Hà Nội", "Hồ Chí Minh", "Ninh Bình"}; !slices.Equal(names, want) {
		t.Errorf("tỉnh = %v, muốn %v", names, want)
	}
	ws, err := e.ad.Locations(ctx(t), e.acc, "ward", "Hà Nội")
	if err != nil || len(ws) != 2 || ws[0].Name != "Phường Ba Đình" || ws[0].CarrierCode != "Phường Ba Đình" ||
		ws[0].ParentCarrierCode != "Hà Nội" || ws[0].Level != "ward" {
		t.Fatalf("phường Hà Nội = %+v %v", ws, err)
	}
	if _, err := e.ad.Locations(ctx(t), e.acc, "ward", "Ninh Bình"); err != nil {
		t.Fatal(err)
	}
	if n := e.srv.Calls(spxtest.OpDownload); n != 1 {
		t.Errorf("tải tệp %d lần, muốn 1 (giữ trong bộ nhớ)", n)
	}
	_, err = e.ad.Locations(ctx(t), e.acc, "ward", "Nam Định")
	carrierErr(t, "tỉnh lạ", err, fulfillment.ClassRejected, "no_parent")
	if _, err := e.ad.Locations(ctx(t), e.acc, "district", ""); !errors.Is(err, fulfillment.ErrNotSupported) {
		t.Errorf("cấp lạ: %v", err)
	}
}

// Tệp địa chỉ tự lập trong repo (go run ./tools/adminunits -spx-out) đọc được bằng đúng bộ đọc của adapter, đủ mọi xã.
func TestLocationsShippedFile(t *testing.T) {
	e := newEnv(t, func(c *spx.Config, _ *spxtest.Options) {
		c.AddressFile = "../../../../data/admin-units/spx-2026-12-27.xlsx"
	})
	ps, err := e.ad.Locations(ctx(t), e.acc, "province", "")
	if err != nil || len(ps) != 34 {
		t.Fatalf("%d tỉnh, %v; muốn 34", len(ps), err)
	}
	total := 0
	for _, p := range ps {
		ws, err := e.ad.Locations(ctx(t), e.acc, "ward", p.CarrierCode)
		if err != nil || len(ws) == 0 {
			t.Fatalf("xã của %s: %d, %v", p.Name, len(ws), err)
		}
		total += len(ws)
	}
	if total != 3321 {
		t.Fatalf("%d xã, muốn 3321", total)
	}
}

// Tải lỗi (403 như môi trường thử), tệp địa giới cũ 3 cấp (cột District), tệp thiếu cột → lỗi rõ, không ghép đoán.
func TestLocationsFileErrors(t *testing.T) {
	e := newEnv(t)
	e.srv.SetMode(spxtest.OpDownload, spxtest.ModeForbidden)
	_, err := e.ad.Locations(ctx(t), e.acc, "province", "")
	carrierErr(t, "tải 403", err, fulfillment.ClassRejected, "spx_address_download")
	old := newEnv(t, func(_ *spx.Config, o *spxtest.Options) {
		o.AddressFile = addressXLSX(t, []string{"State", "District", "Ward"}, []string{"Nam Định", "Huyện Trực Ninh", "Xã Trực Tuấn"})
	})
	_, err = old.ad.Locations(ctx(t), old.acc, "province", "")
	carrierErr(t, "tệp 3 cấp", err, fulfillment.ClassRejected, "spx_address_file_v0")
	noCol := newEnv(t, func(_ *spx.Config, o *spxtest.Options) {
		o.AddressFile = addressXLSX(t, []string{"Province", "Ward"}, []string{"Hà Nội", "Phường Ba Đình"})
	})
	_, err = noCol.ad.Locations(ctx(t), noCol.acc, "province", "")
	carrierErr(t, "thiếu cột State", err, fulfillment.ClassRejected, "spx_address_file")
	junk := newEnv(t, func(_ *spx.Config, o *spxtest.Options) { o.AddressFile = []byte("không phải xlsx") })
	_, err = junk.ad.Locations(ctx(t), junk.acc, "province", "")
	carrierErr(t, "tệp hỏng", err, fulfillment.ClassRejected, "spx_address_file")
}

// Link tải trả chuyển hướng (302, kể cả về đường khác cùng máy) → không đi theo (chống SSRF qua redirect), lỗi rõ.
func TestLocationsNoRedirect(t *testing.T) {
	e := newEnv(t)
	e.srv.SetMode(spxtest.OpDownload, spxtest.ModeRedirect)
	_, err := e.ad.Locations(ctx(t), e.acc, "province", "")
	carrierErr(t, "302", err, fulfillment.ClassRejected, "spx_address_download")
	if n := e.srv.Calls(spxtest.OpRedirected); n != 0 {
		t.Errorf("adapter đi theo chuyển hướng %d lần", n)
	}
}

// SPX_ADDRESS_FILE: đọc tệp trên đĩa, không gọi 5.1 hay tải; tệp không có → lỗi rõ.
func TestLocationsLocalFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "spx-address.xlsx")
	if err := os.WriteFile(path, sampleAddressFile(t), 0o600); err != nil {
		t.Fatal(err)
	}
	e := newEnv(t, func(c *spx.Config, _ *spxtest.Options) { c.AddressFile = path })
	ws, err := e.ad.Locations(ctx(t), e.acc, "ward", "Ninh Bình")
	if err != nil || len(ws) != 1 || ws[0].Name != "Xã Trực Ninh" {
		t.Fatalf("phường Ninh Bình = %+v %v", ws, err)
	}
	if e.srv.Calls(spxtest.OpAddress)+e.srv.Calls(spxtest.OpDownload) != 0 {
		t.Error("đặt tệp trên đĩa mà vẫn gọi SPX")
	}
	missing := newEnv(t, func(c *spx.Config, _ *spxtest.Options) { c.AddressFile = path + ".khong-co" })
	_, err = missing.ad.Locations(ctx(t), missing.acc, "province", "")
	carrierErr(t, "tệp không có", err, fulfillment.ClassRejected, "spx_address_file")
}
