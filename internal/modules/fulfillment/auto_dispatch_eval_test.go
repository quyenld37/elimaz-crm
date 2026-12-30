package fulfillment_test

import (
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/order"
)

// cleanFacts là một đơn web sạch: mọi luật đạt, vào lô.
func cleanFacts() fulfillment.DispatchFacts {
	p, v1 := uuid.New(), uuid.New()
	return fulfillment.DispatchFacts{
		OrderID: uuid.New(), Version: 3, Status: order.StatusNew, Channel: order.ChannelWeb, CarrierKey: "viettelpost",
		OrderType: "ship", GrandTotal: 530000, CODAmount: 530000, Subtotal: 500000, ShippingFeeCharged: 30000,
		Phone: "0912345678", AddressComplete: true, Street: "12 Nguyễn Trãi",
		Items:            []fulfillment.DispatchItem{{ProductID: p, VariantID: v1, Quantity: 1}},
		Customer:         &fulfillment.DispatchCustomer{Delivered: 4, Returned: 0},
		PendingSamePhone: ptr(0), AddressPeersRead: true,
		WarehouseID: uuid.New(), StocktakeOpen: ptr(false), StockHeld: ptr(true), AccountAvailable: ptr(true),
		Quote: &fulfillment.DispatchQuote{Fee: 30000},
	}
}

func evalDefault(f fulfillment.DispatchFacts) fulfillment.DispatchDecision {
	return fulfillment.EvaluateDispatch(fulfillment.DefaultAutoDispatchSettings(), 7, f)
}

func ruleStatus(t *testing.T, d fulfillment.DispatchDecision, code string) string {
	t.Helper()
	r, ok := d.Result(code)
	if !ok {
		t.Fatalf("không có kết quả luật %s", code)
	}
	return r.Status
}

func TestEvaluateDispatchClean(t *testing.T) {
	d := evalDefault(cleanFacts())
	if d.Outcome != fulfillment.OutcomeDispatch || len(d.Reasons()) != 0 || len(d.Warnings()) != 0 {
		t.Fatalf("đơn sạch: %s, lý do %v, cảnh báo %v", d.Outcome, d.Reasons(), d.Warnings())
	}
	if d.SettingsVersion != 7 || d.OrderVersion != 3 || d.HoldMinutes != 45 {
		t.Fatalf("phiên bản/giữ: %+v", d)
	}
	if len(d.Results) != len(fulfillment.RuleCatalog()) {
		t.Fatalf("số kết quả %d, danh mục %d", len(d.Results), len(fulfillment.RuleCatalog()))
	}
	for i, def := range fulfillment.RuleCatalog() {
		if d.Results[i].Code != def.Code {
			t.Fatalf("thứ tự kết quả %d: %s, muốn %s", i, d.Results[i].Code, def.Code)
		}
	}
}

// Bảng ca mục 5 của đề xuất (đúng/sai biên): mỗi ca sửa đơn sạch, kiểm trạng thái luật và kết luận.
func TestEvaluateDispatchBoundaries(t *testing.T) {
	cust, cod, both := withCustomer, withCOD, allOf
	prod := uuid.New()
	items := func(qtys ...int) func(*fulfillment.DispatchFacts) { return withItems(prod, qtys...) }
	cases := []struct {
		name   string
		mod    func(*fulfillment.DispatchFacts)
		code   string
		status string
	}{
		{"K1 hoàn 1/5 (20%) đạt", cust(4, 1, 1), "K1", fulfillment.RuleStatusPass},
		{"K1 hoàn 2/5 (40%) chặn", cust(3, 2, 0), "K1", fulfillment.RuleStatusBlock},
		{"K1 đúng 25% (1/4) chặn", cust(3, 1, 0), "K1", fulfillment.RuleStatusBlock},
		{"K1 1/1 (100%) N=1 không xét", cust(0, 1, 0), "K1", fulfillment.RuleStatusPass},
		{"K2 2/5 (40%) đạt", cust(3, 2, 0), "K2", fulfillment.RuleStatusPass},
		{"K2 đúng 50% (2/4) chặn", cust(2, 2, 0), "K2", fulfillment.RuleStatusBlock},
		{"K4 2 lần hoàn/180 ngày đạt", cust(20, 2, 2), "K4", fulfillment.RuleStatusPass},
		{"K4 3 lần chặn", cust(20, 3, 3), "K4", fulfillment.RuleStatusBlock},
		{"K5 khách mới COD 700.000đ đạt", both(cust(0, 0, 0), cod(700000)), "K5", fulfillment.RuleStatusPass},
		{"K5 khách mới COD 700.001đ chặn", both(cust(0, 0, 0), cod(700001)), "K5", fulfillment.RuleStatusBlock},
		{"K5 khách có 1 đơn đã giao không còn mới", both(cust(1, 0, 0), cod(900000)), "K5", fulfillment.RuleStatusPass},
		{"K5 khách chỉ có 1 đơn hoàn vẫn là mới (QĐ-581-2)", both(cust(0, 1, 0), cod(900000)), "K5", fulfillment.RuleStatusBlock},
		{"K6 1 đơn khác/24h đạt", func(f *fulfillment.DispatchFacts) { f.PendingSamePhone = ptr(1) }, "K6", fulfillment.RuleStatusPass},
		{"K6 2 đơn khác chặn", func(f *fulfillment.DispatchFacts) { f.PendingSamePhone = ptr(2) }, "K6", fulfillment.RuleStatusBlock},
		{"K6 nghi trùng chặn", func(f *fulfillment.DispatchFacts) { f.DuplicateSuspect = true }, "K6", fulfillment.RuleStatusBlock},
		{"K7 0912345678 đạt", func(f *fulfillment.DispatchFacts) { f.Phone = "0912345678" }, "K7", fulfillment.RuleStatusPass},
		{"K7 thiếu số chặn", func(f *fulfillment.DispatchFacts) { f.Phone = "091234567" }, "K7", fulfillment.RuleStatusBlock},
		{"K7 cố định 02 chặn", func(f *fulfillment.DispatchFacts) { f.Phone = "0212345678" }, "K7", fulfillment.RuleStatusBlock},
		{"K7 +84 chuẩn hóa đạt", func(f *fulfillment.DispatchFacts) { f.Phone = "+84912345678" }, "K7", fulfillment.RuleStatusPass},
		{"D1 COD 1.500.000đ đạt", both(cust(5, 0, 0), cod(1500000)), "D1", fulfillment.RuleStatusPass},
		{"D1 COD 1.500.001đ chặn", both(cust(5, 0, 0), cod(1500001)), "D1", fulfillment.RuleStatusBlock},
		{"D1 P1 thanh toán đủ bỏ qua", func(f *fulfillment.DispatchFacts) {
			f.GrandTotal, f.PrepaidTotal, f.CODAmount = 2000000, 2000000, 0
		}, "D1", fulfillment.RuleStatusSkipped},
		{"D2 5 món, 2 size cùng mẫu đạt", items(3, 2), "D2", fulfillment.RuleStatusPass},
		{"D2 6 món chặn", items(6), "D2", fulfillment.RuleStatusBlock},
		{"D2 3 size cùng mẫu chặn", items(1, 1, 1), "D2", fulfillment.RuleStatusBlock},
		{"D2 3 màu khác mẫu đạt", func(f *fulfillment.DispatchFacts) {
			f.Items = []fulfillment.DispatchItem{
				{ProductID: uuid.New(), VariantID: uuid.New(), Quantity: 1},
				{ProductID: uuid.New(), VariantID: uuid.New(), Quantity: 1},
				{ProductID: uuid.New(), VariantID: uuid.New(), Quantity: 1},
			}
		}, "D2", fulfillment.RuleStatusPass},
		{"D6 giảm 49,9% đạt", func(f *fulfillment.DispatchFacts) { f.Subtotal, f.DiscountTotal = 1000000, 499000 }, "D6", fulfillment.RuleStatusPass},
		{"D6 giảm 50% chặn", func(f *fulfillment.DispatchFacts) { f.Subtotal, f.DiscountTotal = 1000000, 500000 }, "D6", fulfillment.RuleStatusBlock},
		{"A1 đủ số nhà đạt", func(f *fulfillment.DispatchFacts) { f.Street = "Số 5 ngõ 12 Nguyễn Trãi" }, "A1", fulfillment.RuleStatusPass},
		{"A1 thiếu số nhà chặn", func(f *fulfillment.DispatchFacts) { f.Street = "Nguyễn Trãi" }, "A1", fulfillment.RuleStatusBlock},
		{"A1 chỉ 'ngõ 12' chặn", func(f *fulfillment.DispatchFacts) { f.Street = "ngõ 12" }, "A1", fulfillment.RuleStatusBlock},
		{"A1 địa chỉ chưa đủ chặn", func(f *fulfillment.DispatchFacts) { f.AddressComplete = false }, "A1", fulfillment.RuleStatusBlock},
		{"H1 đủ hàng đạt", func(f *fulfillment.DispatchFacts) { f.StockHeld = ptr(true) }, "H1", fulfillment.RuleStatusPass},
		{"H1 thiếu 1 chặn", func(f *fulfillment.DispatchFacts) { f.StockHeld = ptr(false) }, "H1", fulfillment.RuleStatusBlock},
		{"Thiếu dữ liệu: lỗi đọc tỷ lệ hoàn chặn", func(f *fulfillment.DispatchFacts) { f.Customer = nil }, "K1", fulfillment.RuleStatusMissing},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := cleanFacts()
			c.mod(&f)
			checkRuleCase(t, evalDefault(f), c.code, c.status)
		})
	}
}

// checkRuleCase: luật code có trạng thái status; chặn/thiếu dữ liệu thì kết luận "Cần duyệt"; ca đạt thì chỉ luật khác
// (vd K1 cùng tỷ lệ) được chặn, luật đang xét không có trong lý do.
func checkRuleCase(t *testing.T, d fulfillment.DispatchDecision, code, status string) {
	t.Helper()
	if got := ruleStatus(t, d, code); got != status {
		t.Fatalf("%s: %s, muốn %s (lý do %v)", code, got, status, d.Reasons())
	}
	blocked := status == fulfillment.RuleStatusBlock || status == fulfillment.RuleStatusMissing
	if blocked {
		if d.Outcome != fulfillment.OutcomeReview {
			t.Fatalf("kết luận %s với luật %s %s", d.Outcome, code, status)
		}
		return
	}
	for _, r := range d.Reasons() {
		if strings.HasPrefix(r, code+":") {
			t.Fatalf("luật %s đạt mà có lý do %q", code, r)
		}
	}
}

func withCustomer(delivered, returned, recent int) func(*fulfillment.DispatchFacts) {
	return func(f *fulfillment.DispatchFacts) {
		f.Customer = &fulfillment.DispatchCustomer{Delivered: delivered, Returned: returned, RecentReturns: recent}
	}
}

func withCOD(v int64) func(*fulfillment.DispatchFacts) {
	return func(f *fulfillment.DispatchFacts) { f.CODAmount, f.GrandTotal = v, v }
}

func allOf(fs ...func(*fulfillment.DispatchFacts)) func(*fulfillment.DispatchFacts) {
	return func(f *fulfillment.DispatchFacts) {
		for _, fn := range fs {
			fn(f)
		}
	}
}

// withItems thay dòng đơn bằng các dòng cùng mẫu prod, mỗi dòng một biến thể (size) với số lượng qtys.
func withItems(prod uuid.UUID, qtys ...int) func(*fulfillment.DispatchFacts) {
	return func(f *fulfillment.DispatchFacts) {
		f.Items = nil
		for _, q := range qtys {
			f.Items = append(f.Items, fulfillment.DispatchItem{ProductID: prod, VariantID: uuid.New(), Quantity: q})
		}
	}
}

// Mã quà sinh nhật cộng giảm chiến dịch: D6 tính trên tổng giảm (discount_total gồm giảm dòng, giảm đơn, mã).
func TestEvaluateDispatchD6Total(t *testing.T) {
	f := cleanFacts()
	f.Subtotal = 1000000
	f.DiscountTotal = 300000 + 200000 // chiến dịch (giảm dòng) + mã quà sinh nhật
	d := evalDefault(f)
	r, _ := d.Result("D6")
	if r.Status != fulfillment.RuleStatusBlock || r.Value != "50%" {
		t.Fatalf("D6: %+v", r)
	}
}

func TestEvaluateDispatchReasonsText(t *testing.T) {
	f := cleanFacts()
	f.Customer = &fulfillment.DispatchCustomer{Delivered: 3, Returned: 2, Tags: []string{"bom HÀNG"}}
	f.CODAmount, f.GrandTotal = 2100000, 2100000
	f.CustomerNotes = 1
	f.EditedFields = []string{order.EditFieldShipAddress, order.EditFieldCarrierNote, order.EditFieldLines}
	f.OpenRequests = []string{"cancel"}
	f.PendingSamePhone = ptr(2)
	d := evalDefault(f)
	want := []string{
		"K1: Khách hoàn 2/5 đơn (40%)",
		"K3: Khách có thẻ bom HÀNG",
		"K6: SĐT có 3 đơn trong 24 giờ — có thể trùng/gộp",
		"D1: COD 2.100.000đ vượt 1.500.000đ",
		"D3: Có 1 ghi chú của khách — đọc trước khi gửi",
		"D4: Đơn đã sửa: món, địa chỉ",
		"D8: Khách đang yêu cầu hủy",
	}
	if got := d.Reasons(); !slices.Equal(got, want) {
		t.Fatalf("lý do:\n%v\nmuốn:\n%v", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	for _, r := range d.Results {
		if strings.Contains(r.Reason, "0912345678") || strings.Contains(r.Reason, "Nguyễn Trãi") {
			t.Fatalf("lý do lộ dữ liệu cá nhân: %+v", r)
		}
	}
}

func TestEvaluateDispatchExclusions(t *testing.T) {
	cases := []struct {
		name string
		mod  func(*fulfillment.DispatchFacts, *fulfillment.AutoDispatchSettings)
		want string
	}{
		{"đã có vận đơn", func(f *fulfillment.DispatchFacts, _ *fulfillment.AutoDispatchSettings) { f.HasShipment = true }, fulfillment.ExcludeStatus},
		{"đã hủy", func(f *fulfillment.DispatchFacts, _ *fulfillment.AutoDispatchSettings) {
			f.Status = order.StatusCancelled
		}, fulfillment.ExcludeStatus},
		{"chờ khách", func(f *fulfillment.DispatchFacts, _ *fulfillment.AutoDispatchSettings) {
			f.PendingReason = order.PendingAwaitingCustomer
		}, fulfillment.ExcludeStatus},
		{"hết hàng", func(f *fulfillment.DispatchFacts, _ *fulfillment.AutoDispatchSettings) {
			f.PendingReason = order.PendingOutOfStock
		}, fulfillment.ExcludeStatus},
		{"chờ chuyển khoản", func(f *fulfillment.DispatchFacts, _ *fulfillment.AutoDispatchSettings) {
			f.PendingReason = order.PendingAwaitingPayment
		}, fulfillment.ExcludeStatus},
		{"kênh chat", func(f *fulfillment.DispatchFacts, _ *fulfillment.AutoDispatchSettings) {
			f.Channel = order.ChannelFacebook
		}, fulfillment.ExcludeChannel},
		{"kênh web tắt", func(_ *fulfillment.DispatchFacts, s *fulfillment.AutoDispatchSettings) { s.Channels["web"] = false }, fulfillment.ExcludeChannel},
		{"hãng chưa có API", func(f *fulfillment.DispatchFacts, _ *fulfillment.AutoDispatchSettings) { f.CarrierKey = "spx" }, fulfillment.ExcludeCarrier},
		{"chưa rõ hãng", func(f *fulfillment.DispatchFacts, _ *fulfillment.AutoDispatchSettings) { f.CarrierKey = "" }, fulfillment.ExcludeCarrier},
		{"Viettel Post tắt", func(_ *fulfillment.DispatchFacts, s *fulfillment.AutoDispatchSettings) {
			s.Carriers["viettelpost"] = false
		}, fulfillment.ExcludeCarrier},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f, s := cleanFacts(), fulfillment.DefaultAutoDispatchSettings()
			c.mod(&f, &s)
			d := fulfillment.EvaluateDispatch(s, 1, f)
			if d.Outcome != fulfillment.OutcomeExcluded || d.Exclude != c.want || len(d.Results) != 0 {
				t.Fatalf("%+v, muốn loại %s", d, c.want)
			}
		})
	}
	// Chờ duyệt giảm giá không loại: D5 chặn. Đơn confirmed chưa có vận đơn vào lô.
	f := cleanFacts()
	f.PendingReason = order.PendingDiscountApproval
	if d := evalDefault(f); d.Outcome != fulfillment.OutcomeReview || ruleStatus(t, d, "D5") != fulfillment.RuleStatusBlock {
		t.Fatalf("chờ duyệt giảm giá: %+v", d)
	}
	f = cleanFacts()
	f.Status = order.StatusConfirmed
	if d := evalDefault(f); d.Outcome != fulfillment.OutcomeDispatch {
		t.Fatalf("confirmed: %v", d.Reasons())
	}
}

func TestEvaluateDispatchPriorities(t *testing.T) {
	// P1: bỏ qua K1, K5, D1, D2 nhưng không K2, K3; giữ 15 phút.
	f := cleanFacts()
	f.GrandTotal, f.PrepaidTotal, f.CODAmount = 3000000, 3000000, 0
	f.Customer = &fulfillment.DispatchCustomer{Delivered: 3, Returned: 2}
	f.Items = []fulfillment.DispatchItem{{ProductID: uuid.New(), VariantID: uuid.New(), Quantity: 9}}
	d := evalDefault(f)
	for _, c := range []string{"K1", "K5", "D1", "D2"} {
		if ruleStatus(t, d, c) != fulfillment.RuleStatusSkipped {
			t.Fatalf("P1 phải bỏ qua %s: %s", c, ruleStatus(t, d, c))
		}
	}
	if ruleStatus(t, d, "P1") != fulfillment.RuleStatusApplied || d.Outcome != fulfillment.OutcomeDispatch || d.HoldMinutes != 15 {
		t.Fatalf("P1: %+v lý do %v", d, d.Reasons())
	}
	f.Customer.Returned = 3 // 3/6 = 50%: K2 vẫn chặn
	if d := evalDefault(f); ruleStatus(t, d, "K2") != fulfillment.RuleStatusBlock {
		t.Fatalf("P1 không bỏ K2")
	}
	// P1 tắt: giữ 45 phút, D1 chặn lại.
	s := fulfillment.DefaultAutoDispatchSettings()
	s.Rules["P1"] = fulfillment.RuleSetting{Enabled: false, Params: map[string]int{}}
	f.Customer.Returned = 0
	f.CODAmount = 1600000
	f.PrepaidTotal = 1400000
	if d := fulfillment.EvaluateDispatch(s, 1, f); d.HoldMinutes != 45 || ruleStatus(t, d, "D1") != fulfillment.RuleStatusBlock {
		t.Fatalf("P1 tắt: %+v", d)
	}

	// P2: cọc 30% bỏ qua K1, không bỏ K2; cọc 29% không.
	f = cleanFacts()
	f.GrandTotal, f.PrepaidTotal, f.CODAmount = 1000000, 300000, 700000
	f.Customer = &fulfillment.DispatchCustomer{Delivered: 3, Returned: 2}
	if d := evalDefault(f); ruleStatus(t, d, "K1") != fulfillment.RuleStatusSkipped || ruleStatus(t, d, "P2") != fulfillment.RuleStatusApplied {
		t.Fatalf("P2 30%%: %v", d.Results)
	}
	f.PrepaidTotal, f.CODAmount = 299999, 700001
	if d := evalDefault(f); ruleStatus(t, d, "K1") != fulfillment.RuleStatusBlock {
		t.Fatalf("P2 dưới 30%% vẫn bỏ K1")
	}

	// K9: thẻ Khách quen bỏ qua K5, D1; không bỏ K1.
	f = cleanFacts()
	f.Customer = &fulfillment.DispatchCustomer{Tags: []string{"khách quen"}}
	f.CODAmount, f.GrandTotal = 2500000, 2500000
	d = evalDefault(f)
	if ruleStatus(t, d, "K5") != fulfillment.RuleStatusSkipped || ruleStatus(t, d, "D1") != fulfillment.RuleStatusSkipped ||
		d.Outcome != fulfillment.OutcomeDispatch {
		t.Fatalf("K9: %v", d.Reasons())
	}
	// Thẻ chặn và thẻ ưu tiên không tồn tại ở shop: không khách nào có.
	s = fulfillment.DefaultAutoDispatchSettings()
	s.TrustTags = []string{"VIP cũ"}
	if d := fulfillment.EvaluateDispatch(s, 1, f); ruleStatus(t, d, "K9") != fulfillment.RuleStatusPass || d.Outcome != fulfillment.OutcomeReview {
		t.Fatalf("thẻ ưu tiên không khớp: %+v", d)
	}
}

func TestEvaluateDispatchDisabledRule(t *testing.T) {
	s := fulfillment.DefaultAutoDispatchSettings()
	r := s.Rules["D1"]
	r.Enabled = false
	s.Rules["D1"] = r
	f := cleanFacts()
	f.Customer = &fulfillment.DispatchCustomer{Delivered: 5}
	f.CODAmount, f.GrandTotal = 9000000, 9000000
	d := fulfillment.EvaluateDispatch(s, 1, f)
	if ruleStatus(t, d, "D1") != fulfillment.RuleStatusDisabled || d.Outcome != fulfillment.OutcomeDispatch {
		t.Fatalf("D1 tắt: %+v", d)
	}
	// Ngưỡng sửa trong cài đặt được dùng.
	s = fulfillment.DefaultAutoDispatchSettings()
	s.Rules["D1"].Params["codAmount"] = 10000000
	if d := fulfillment.EvaluateDispatch(s, 1, f); ruleStatus(t, d, "D1") != fulfillment.RuleStatusPass {
		t.Fatalf("ngưỡng D1 mới")
	}
	// Cài đặt thiếu luật (bản cũ) → mặc định, không đụng map của bên gọi.
	s = fulfillment.AutoDispatchSettings{Channels: map[string]bool{"web": true}, Carriers: map[string]bool{"viettelpost": true}}
	if d := fulfillment.EvaluateDispatch(s, 1, f); ruleStatus(t, d, "D1") != fulfillment.RuleStatusBlock || s.Rules != nil {
		t.Fatalf("cài đặt thiếu luật: %+v, rules %v", d, s.Rules)
	}
}

func TestEvaluateDispatchSameAddress(t *testing.T) {
	peer := func(returned bool, c *fulfillment.DispatchCustomer) fulfillment.DispatchAddressPeer {
		return fulfillment.DispatchAddressPeer{CustomerID: uuid.New(), Returned: returned, Customer: c}
	}
	cases := []struct {
		name   string
		peers  []fulfillment.DispatchAddressPeer
		status string
	}{
		{"không ai khác", nil, fulfillment.RuleStatusPass},
		{"khách khác không hoàn", []fulfillment.DispatchAddressPeer{peer(false, &fulfillment.DispatchCustomer{Delivered: 2})}, fulfillment.RuleStatusPass},
		{"khách khác có hoàn", []fulfillment.DispatchAddressPeer{peer(true, &fulfillment.DispatchCustomer{Delivered: 5, Returned: 1})}, fulfillment.RuleStatusWarn},
		{"khách khác hoàn bị K1", []fulfillment.DispatchAddressPeer{peer(true, &fulfillment.DispatchCustomer{Delivered: 1, Returned: 1})}, fulfillment.RuleStatusBlock},
		{"khách khác có thẻ chặn", []fulfillment.DispatchAddressPeer{
			peer(true, &fulfillment.DispatchCustomer{Delivered: 9, Returned: 1}),
			peer(false, &fulfillment.DispatchCustomer{Tags: []string{"Không gửi tự động"}}),
		}, fulfillment.RuleStatusBlock},
		{"không đọc được khách khác", []fulfillment.DispatchAddressPeer{peer(true, nil)}, fulfillment.RuleStatusMissing},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := cleanFacts()
			f.AddressPeers = c.peers
			d := evalDefault(f)
			if got := ruleStatus(t, d, "K8"); got != c.status {
				t.Fatalf("K8 %s, muốn %s", got, c.status)
			}
			wantOutcome := fulfillment.OutcomeDispatch
			if c.status == fulfillment.RuleStatusBlock || c.status == fulfillment.RuleStatusMissing {
				wantOutcome = fulfillment.OutcomeReview
			}
			if d.Outcome != wantOutcome {
				t.Fatalf("kết luận %s", d.Outcome)
			}
		})
	}
	f := cleanFacts()
	f.AddressPeersRead = false
	if d := evalDefault(f); ruleStatus(t, d, "K8") != fulfillment.RuleStatusMissing {
		t.Fatalf("chưa đọc đơn cùng địa chỉ phải thiếu dữ liệu")
	}
}

func TestEvaluateDispatchCarrierAndStock(t *testing.T) {
	cases := []struct {
		name  string
		mod   func(*fulfillment.DispatchFacts)
		codes map[string]string
	}{
		{"chưa báo phí", func(f *fulfillment.DispatchFacts) { f.Quote = nil }, map[string]string{
			"A2": fulfillment.RuleStatusMissing, "A3": fulfillment.RuleStatusMissing, "A6": fulfillment.RuleStatusMissing,
		}},
		{"hãng quá hạn", func(f *fulfillment.DispatchFacts) {
			f.Quote = &fulfillment.DispatchQuote{ErrorCode: fulfillment.QuoteErrTimeout}
		}, map[string]string{"A2": fulfillment.RuleStatusMissing, "A3": fulfillment.RuleStatusMissing}},
		{"xã chưa khớp", func(f *fulfillment.DispatchFacts) {
			f.Quote = &fulfillment.DispatchQuote{ErrorCode: fulfillment.QuoteErrAddressUnmapped}
		}, map[string]string{"A2": fulfillment.RuleStatusBlock, "A3": fulfillment.RuleStatusMissing}},
		{"hãng không nhận tuyến", func(f *fulfillment.DispatchFacts) {
			f.Quote = &fulfillment.DispatchQuote{ErrorCode: fulfillment.QuoteErrRejected}
		}, map[string]string{"A2": fulfillment.RuleStatusPass, "A3": fulfillment.RuleStatusBlock}},
		{"dịch vụ web tắt", func(f *fulfillment.DispatchFacts) { f.AccountAvailable = ptr(false) }, map[string]string{
			"A4": fulfillment.RuleStatusBlock,
		}},
		{"dịch vụ web còn", func(f *fulfillment.DispatchFacts) { f.AccountAvailable = ptr(true) }, map[string]string{
			"A4": fulfillment.RuleStatusPass,
		}},
		{"phí lệch 15.000đ đạt", func(f *fulfillment.DispatchFacts) { f.Quote.Fee = 45000 }, map[string]string{
			"A6": fulfillment.RuleStatusPass,
		}},
		{"phí lệch 15.001đ cảnh báo", func(f *fulfillment.DispatchFacts) { f.Quote.Fee = 45001 }, map[string]string{
			"A6": fulfillment.RuleStatusWarn,
		}},
		{"kho đang kiểm", func(f *fulfillment.DispatchFacts) { f.StocktakeOpen = ptr(true) }, map[string]string{
			"H2": fulfillment.RuleStatusBlock,
		}},
		{"chưa biết phiên kiểm kho", func(f *fulfillment.DispatchFacts) { f.StocktakeOpen = nil }, map[string]string{
			"H2": fulfillment.RuleStatusMissing,
		}},
		{"chưa kiểm hàng giữ", func(f *fulfillment.DispatchFacts) { f.StockHeld = nil }, map[string]string{
			"H1": fulfillment.RuleStatusMissing,
		}},
		{"chưa có kho", func(f *fulfillment.DispatchFacts) { f.WarehouseID = uuid.Nil }, map[string]string{
			"H3": fulfillment.RuleStatusMissing,
		}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := cleanFacts()
			c.mod(&f)
			d := evalDefault(f)
			blocked := false
			for code, want := range c.codes {
				got := ruleStatus(t, d, code)
				if got != want {
					t.Fatalf("%s: %s, muốn %s", code, got, want)
				}
				blocked = blocked || got == fulfillment.RuleStatusBlock || got == fulfillment.RuleStatusMissing
			}
			if blocked != (d.Outcome == fulfillment.OutcomeReview) {
				t.Fatalf("kết luận %s (lý do %v)", d.Outcome, d.Reasons())
			}
		})
	}
}

func TestDispatchQuoteFrom(t *testing.T) {
	fq := fulfillment.FeeQuote{Results: []fulfillment.QuoteResult{{Service: "VCN", Total: 32000}, {Service: "VHT", Total: 45000}}}
	if q := fulfillment.DispatchQuoteFrom(fq, "VHT"); q.ErrorCode != "" || q.Fee != 45000 {
		t.Fatalf("dịch vụ VHT: %+v", q)
	}
	if q := fulfillment.DispatchQuoteFrom(fq, ""); q.Fee != 32000 {
		t.Fatalf("dịch vụ đầu: %+v", q)
	}
	if q := fulfillment.DispatchQuoteFrom(fq, "XYZ"); q.ErrorCode != fulfillment.QuoteErrRejected {
		t.Fatalf("dịch vụ không có: %+v", q)
	}
	if q := fulfillment.DispatchQuoteFrom(fulfillment.FeeQuote{ErrorCode: fulfillment.QuoteErrAuth}, ""); q.ErrorCode != fulfillment.QuoteErrAuth {
		t.Fatalf("lỗi: %+v", q)
	}
}

// Task 631: tự gửi không chọn dịch vụ thì không lấy dòng hỏa tốc (Express) làm phí: nếu hãng trả hỏa tốc rẻ nhất, phí
// chấm phải là của dịch vụ đầu không phải hỏa tốc (đơn sẽ được gửi bằng dịch vụ mặc định của hãng).
func TestDispatchQuoteFrom_SkipsExpress(t *testing.T) {
	fq := fulfillment.FeeQuote{Results: []fulfillment.QuoteResult{
		{Service: "2", Total: 15000, Express: true}, {Service: "1", Total: 32000},
	}}
	if q := fulfillment.DispatchQuoteFrom(fq, ""); q.ErrorCode != "" || q.Fee != 32000 {
		t.Fatalf("không chọn dịch vụ: %+v, muốn phí 32000 của dịch vụ không hỏa tốc", q)
	}
	only := fulfillment.FeeQuote{Results: []fulfillment.QuoteResult{{Service: "2", Total: 15000, Express: true}}}
	if q := fulfillment.DispatchQuoteFrom(only, ""); q.ErrorCode != fulfillment.QuoteErrRejected {
		t.Fatalf("chỉ có hỏa tốc: %+v, muốn rejected", q)
	}
}

func TestRecheckDispatch(t *testing.T) {
	s := fulfillment.DefaultAutoDispatchSettings()
	f := cleanFacts()
	d := fulfillment.RecheckDispatch(s, 1, f.Version, f)
	if d.Outcome != fulfillment.OutcomeDispatch || len(d.Results) != 3 {
		t.Fatalf("kiểm lại đơn sạch: %+v", d)
	}
	// Nhân viên sửa đơn khi đơn đang trong lô: version đổi → chấm lại.
	if d := fulfillment.RecheckDispatch(s, 1, f.Version-1, f); d.Outcome != fulfillment.OutcomeStale {
		t.Fatalf("version đổi: %+v", d)
	}
	// Hàng bị đơn khác giữ trong lúc chờ lô → chặn ở kiểm lại.
	f.StockHeld = ptr(false)
	if d := fulfillment.RecheckDispatch(s, 1, f.Version, f); d.Outcome != fulfillment.OutcomeReview || ruleStatus(t, d, "H1") != fulfillment.RuleStatusBlock {
		t.Fatalf("H1 kiểm lại: %+v", d)
	}
	f = cleanFacts()
	f.OpenRequests = []string{"cancel"}
	if d := fulfillment.RecheckDispatch(s, 1, f.Version, f); ruleStatus(t, d, "D8") != fulfillment.RuleStatusBlock {
		t.Fatalf("D8 kiểm lại")
	}
	f = cleanFacts()
	f.Status = order.StatusCancelled // khách hủy trong lúc chờ lô
	if d := fulfillment.RecheckDispatch(s, 1, f.Version, f); d.Outcome != fulfillment.OutcomeExcluded {
		t.Fatalf("hủy trong lô: %+v", d)
	}
	f = cleanFacts()
	f.CODAmount = 99000000 // D1 không thuộc kiểm lại
	if d := fulfillment.RecheckDispatch(s, 1, f.Version, f); d.Outcome != fulfillment.OutcomeDispatch {
		t.Fatalf("kiểm lại chỉ D8, H1, A4: %+v", d)
	}
}

func TestIsVNMobile(t *testing.T) {
	ok := []string{
		"0912345678", "+84912345678", "84912345678", "091 234 5678", "0912.345.678", "0312345678",
		"0512345678", "0712345678", "0812345678",
	}
	bad := []string{
		"", "091234567", "09123456789", "0212345678", "0612345678", "+85912345678", "1912345678",
		"09123456a8", "+840912345678", "0912+345678",
	}
	for _, s := range ok {
		if !fulfillment.IsVNMobile(s) {
			t.Errorf("%q phải hợp lệ", s)
		}
	}
	for _, s := range bad {
		if fulfillment.IsVNMobile(s) {
			t.Errorf("%q phải sai", s)
		}
	}
}

func TestHasHouseNumber(t *testing.T) {
	ok := []string{
		"12 Nguyễn Trãi", "Số 5 ngõ 12 Nguyễn Trãi", "12/3 Lê Lợi", "Lô A5 khu đô thị Văn Phú", "Ngõ 12, số 7",
		"số nhà 45, thôn 3", "123A Trần Hưng Đạo",
	}
	bad := []string{"", "Nguyễn Trãi", "ngõ 12", "Ngõ12 Nguyễn Trãi", "Thôn 3", "Tổ 5, phường 2", "hẻm 45 kiệt 7"}
	for _, s := range ok {
		if !fulfillment.HasHouseNumber(s) {
			t.Errorf("%q phải có số nhà", s)
		}
	}
	for _, s := range bad {
		if fulfillment.HasHouseNumber(s) {
			t.Errorf("%q phải thiếu số nhà", s)
		}
	}
}

func TestAddressKey(t *testing.T) {
	a := fulfillment.AddressKey("01", "00004", "Số 12, Ngõ 5  Nguyễn Trãi.")
	b := fulfillment.AddressKey("01", "00004", "so 12 ngo 5 nguyen trai")
	if a == "" || a != b {
		t.Fatalf("khóa: %q, %q", a, b)
	}
	if fulfillment.AddressKey("01", "00005", "so 12 ngo 5 nguyen trai") == a {
		t.Fatal("khác xã phải khác khóa")
	}
	if fulfillment.AddressKey("01", "", "12 Lê Lợi") != "" || fulfillment.AddressKey("01", "00004", " , ") != "" {
		t.Fatal("thiếu xã hay dòng địa chỉ phải rỗng")
	}
}

// genFacts sinh dữ kiện ngẫu nhiên của một đơn không bị LOẠI.
func genFacts(t *rapid.T) fulfillment.DispatchFacts {
	f := cleanFacts()
	f.Status = rapid.SampledFrom([]string{order.StatusNew, order.StatusConfirmed}).Draw(t, "status")
	f.GrandTotal = rapid.Int64Range(0, 5_000_000).Draw(t, "grand")
	f.PrepaidTotal = rapid.Int64Range(0, f.GrandTotal).Draw(t, "prepaid")
	f.CODAmount = f.GrandTotal - f.PrepaidTotal
	f.Subtotal = rapid.Int64Range(0, 5_000_000).Draw(t, "subtotal")
	f.DiscountTotal = rapid.Int64Range(0, f.Subtotal).Draw(t, "discount")
	f.Customer = &fulfillment.DispatchCustomer{
		Delivered: rapid.IntRange(0, 10).Draw(t, "delivered"), Returned: rapid.IntRange(0, 10).Draw(t, "returned"),
		RecentReturns: rapid.IntRange(0, 5).Draw(t, "recent"),
	}
	f.CustomerNotes = rapid.IntRange(0, 2).Draw(t, "notes")
	f.PendingSamePhone = ptr(rapid.IntRange(0, 4).Draw(t, "samePhone"))
	f.Items = nil
	for i := range rapid.IntRange(1, 4).Draw(t, "lines") {
		f.Items = append(f.Items, fulfillment.DispatchItem{
			ProductID: uuid.NewSHA1(uuid.Nil, []byte{rapid.ByteRange(0, 2).Draw(t, "product")}),
			VariantID: uuid.NewSHA1(uuid.Nil, []byte{10, byte(i)}), Quantity: rapid.IntRange(1, 4).Draw(t, "qty"),
		})
	}
	f.Quote = &fulfillment.DispatchQuote{Fee: rapid.Int64Range(0, 80000).Draw(t, "fee")}
	return f
}

// Quy luật của bộ chấm (ADR-25): (a) mọi luật có đúng một kết quả, theo thứ tự danh mục; (b) đơn có kết quả "missing"
// hay "block" thì là "Cần duyệt", không thì vào lô; (c) đơn điệu: làm dữ kiện xấu hơn (thêm hoàn, tăng COD, thêm ghi
// chú, thêm yêu cầu mở) không bao giờ đổi "Cần duyệt" thành "vào lô"; (d) bỏ bất kỳ nhóm dữ kiện nào → không bao giờ
// "vào lô" khi luật cần nó đang bật.
func TestDispatchRulesProperty(t *testing.T) {
	rapid.Check(t, func(t *rapid.T) {
		f := genFacts(t)
		d := evalDefault(f)
		if len(d.Results) != len(fulfillment.RuleCatalog()) {
			t.Fatalf("số kết quả %d", len(d.Results))
		}
		blocked := slices.ContainsFunc(d.Results, func(r fulfillment.RuleResult) bool {
			return r.Status == fulfillment.RuleStatusBlock || r.Status == fulfillment.RuleStatusMissing
		})
		if blocked != (d.Outcome == fulfillment.OutcomeReview) {
			t.Fatalf("kết luận %s với chặn=%v", d.Outcome, blocked)
		}
		if worse := worsenFacts(t, f); d.Outcome == fulfillment.OutcomeReview &&
			evalDefault(worse).Outcome != fulfillment.OutcomeReview {
			t.Fatalf("dữ kiện xấu hơn mà thành vào lô: %+v", worse)
		}
		checkMissingFact(t, f)
	})
}

// worsenFacts làm dữ kiện của f xấu hơn: thêm hoàn, tăng COD, thêm ghi chú, có thể thêm yêu cầu mở.
func worsenFacts(t *rapid.T, f fulfillment.DispatchFacts) fulfillment.DispatchFacts {
	worse := f
	c := *f.Customer
	c.Returned += rapid.IntRange(0, 3).Draw(t, "moreReturns")
	c.RecentReturns += rapid.IntRange(0, 3).Draw(t, "moreRecent")
	worse.Customer = &c
	extraCOD := rapid.Int64Range(0, 2_000_000).Draw(t, "moreCOD")
	worse.CODAmount += extraCOD
	worse.GrandTotal += extraCOD
	worse.CustomerNotes += rapid.IntRange(0, 1).Draw(t, "moreNotes")
	if rapid.Bool().Draw(t, "request") {
		worse.OpenRequests = []string{"question"}
	}
	return worse
}

// checkMissingFact bỏ một nhóm dữ kiện của f: đơn không được vào lô, trừ khi mọi luật cần nhóm đó đều bị ưu tiên bỏ
// qua (dòng đơn khi P1 trả đủ: D2 bị bỏ qua).
func checkMissingFact(t *rapid.T, f fulfillment.DispatchFacts) {
	drop := rapid.SampledFrom([]string{
		"customer", "items", "samePhone", "peers", "quote", "stocktake", "stock",
		"warehouse", "account",
	}).Draw(t, "drop")
	got := evalDefault(dropFact(f, drop))
	if got.Outcome != fulfillment.OutcomeDispatch {
		return
	}
	paidInFull := f.CODAmount == 0 && f.PrepaidTotal >= f.GrandTotal
	if drop != "items" || !paidInFull {
		t.Fatalf("thiếu %s mà vẫn vào lô: %v", drop, got.Results)
	}
}

func dropFact(f fulfillment.DispatchFacts, drop string) fulfillment.DispatchFacts {
	switch drop {
	case "customer":
		f.Customer = nil
	case "items":
		f.Items = nil
	case "samePhone":
		f.PendingSamePhone = nil
	case "peers":
		f.AddressPeersRead = false
	case "quote":
		f.Quote = nil
	case "stocktake":
		f.StocktakeOpen = nil
	case "stock":
		f.StockHeld = nil
	case "warehouse":
		f.WarehouseID = uuid.Nil
	case "account":
		f.AccountAvailable = nil
	}
	return f
}
