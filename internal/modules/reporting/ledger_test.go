package reporting

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func rate(v int) *int { return &v }

// Thuế một dòng: tiền × thuế suất (phần vạn), làm tròn tới đồng, nửa đồng tròn ra xa 0 nên hàng trả trừ đúng bằng lúc bán.
func TestLedger_Tax(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		amount int64
		rate   int
		want   int64
	}{
		{1_000_000, 100, 10_000},
		{1_000_000, 50, 5_000},
		{199_000, 50, 995},
		{199_900, 50, 1_000}, // 999,5 → 1000
		{-199_900, 50, -1_000},
		{199_800, 50, 999},
		{-270_000, 150, -4_050},
		{123_456, 0, 0},
		{0, 100, 0},
	} {
		if got := ledgerTax(c.amount, c.rate); got != c.want {
			t.Errorf("thuế của %d ở %d phần vạn: %d, mong %d", c.amount, c.rate, got, c.want)
		}
	}
}

// Gom dòng, không cần database: thuế tính từng dòng, Tổng là cộng các dòng (tiền hàng, phí ship, từng loại thuế); sổ không
// có ô thuế nào thì thuế bằng 0; không có dòng thì Rows là mảng rỗng, không nil.
func TestLedger_Fold(t *testing.T) {
	t.Parallel()
	sale, back := uuid.New(), uuid.New()
	in := []LedgerRow{
		{ID: sale, Kind: LedgerSale, Code: "DH1", Day: "2026-11-17", Channel: "web", OrderID: sale, Amount: 199_900, Shipping: 30_000},
		{ID: back, Kind: LedgerReturn, Code: "TH1", Day: "2026-11-18", Channel: "web", OrderID: sale, Amount: -99_900},
	}
	got := foldLedger(in, rate(100), rate(50))
	if got.Rows[0].Vat != 1_999 || got.Rows[0].Pit != 1_000 || got.Rows[1].Vat != -999 || got.Rows[1].Pit != -500 {
		t.Errorf("thuế từng dòng: %+v", got.Rows)
	}
	if want := (LedgerTotal{Amount: 100_000, Shipping: 30_000, Vat: 1_000, Pit: 500}); got.Total != want {
		t.Errorf("tổng %+v, mong %+v", got.Total, want)
	}
	plain := foldLedger(in, nil, nil)
	if want := (LedgerTotal{Amount: 100_000, Shipping: 30_000}); plain.Total != want || plain.Rows[0].Vat != 0 || plain.Rows[0].Pit != 0 {
		t.Errorf("sổ không thuế: %+v", plain)
	}
	if in[0].Vat != 0 {
		t.Error("foldLedger sửa dòng của bên gọi")
	}
	if empty := foldLedger(nil, rate(100), nil); empty.Rows == nil || len(empty.Rows) != 0 || empty.Total != (LedgerTotal{}) {
		t.Errorf("rỗng: %+v", empty)
	}
}

// Thiếu người bán, thiếu kỳ, kênh lạ, thuế suất ngoài 0–100% → ErrBadParams, trước khi có câu nào; tham số JSON của lần chạy
// nền cũng kiểm như vậy.
func TestLedger_BadParams(t *testing.T) {
	t.Parallel()
	s := DataScope{TenantID: uuid.New(), SellerID: uuid.New(), AllPages: true}
	period := mustPeriod(t, "2026-11-01", "2026-11-30")
	for name, err := range map[string]error{
		"thiếu người bán":   errOfLedger(SalesLedger(t.Context(), nil, DataScope{AllPages: true}, LedgerParams{Period: period})),
		"thiếu kỳ":          errOfLedger(SalesLedger(t.Context(), nil, s, LedgerParams{})),
		"kênh lạ":           checkLedger(LedgerParams{Period: period, Channels: []string{"tiktok"}}),
		"thuế suất âm":      checkLedger(LedgerParams{Period: period, VatRate: rate(-1)}),
		"thuế suất quá 100": checkLedger(LedgerParams{Period: period, PitRate: rate(10_001)}),
	} {
		if !errors.Is(err, ErrBadParams) {
			t.Errorf("%s: lỗi %v, mong ErrBadParams", name, err)
		}
	}
	for raw, want := range map[string]error{
		`{"from":"2026-11-01","to":"2026-11-30"}`:                                                         nil,
		`{"from":"2026-11-01","to":"2026-11-30","channel":["web","facebook"],"vatRate":100,"pitRate":50}`: nil,
		`{"from":"2026-11-01","to":"2026-11-30","channel":["tiktok"]}`:                                    ErrBadParams,
		`{"from":"2026-11-01","to":"2026-11-30","vatRate":10001}`:                                         ErrBadParams,
		`{"from":"2026-11-01","to":"2026-11-30","groupBy":"day"}`:                                         ErrBadParams,
		`{"from":"2026-11-31","to":"2026-11-30"}`:                                                         ErrBadDate,
	} {
		if _, err := DecodeParams(KeyLedger, json.RawMessage(raw)); !errors.Is(err, want) {
			t.Errorf("%s: lỗi %v, mong %v", raw, err, want)
		}
	}
}

func errOfLedger(_ Ledger, err error) error { return err }

// Loại sổ phải khớp thuế suất và ngành nghề: S1a không thuế, không ngành nghề; S2a đủ GTGT và TNCN; S2b chỉ GTGT; sổ có thuế
// phải có ngành nghề (tối đa 200 ký tự). Sai → ErrBadParams, kỳ sai giữ lỗi của kỳ.
func TestSavedLedger_Check(t *testing.T) {
	t.Parallel()
	in := func(kind string, vat, pit *int, industry string) SaveLedgerInput {
		return SaveLedgerInput{
			Kind:     kind,
			Params:   LedgerReportParams{PeriodParams: PeriodParams{From: "2026-11-01", To: "2026-11-30"}, VatRate: vat, PitRate: pit},
			Industry: industry,
		}
	}
	one := new(100)
	for name, c := range map[string]struct {
		in   SaveLedgerInput
		want error
	}{
		"S1a":                  {in(LedgerS1a, nil, nil, ""), nil},
		"S2a":                  {in(LedgerS2a, one, new(50), "Hàng hóa"), nil},
		"S2b":                  {in(LedgerS2b, one, nil, "Hàng hóa"), nil},
		"S2b thuế 0%":          {in(LedgerS2b, new(0), nil, "Hàng hóa"), nil},
		"sổ lạ":                {in("s2c", nil, nil, ""), ErrBadParams},
		"S1a có thuế":          {in(LedgerS1a, one, nil, ""), ErrBadParams},
		"S1a có ngành nghề":    {in(LedgerS1a, nil, nil, "Hàng hóa"), ErrBadParams},
		"S2a thiếu TNCN":       {in(LedgerS2a, one, nil, "Hàng hóa"), ErrBadParams},
		"S2a thiếu GTGT":       {in(LedgerS2a, nil, one, "Hàng hóa"), ErrBadParams},
		"S2b thừa TNCN":        {in(LedgerS2b, one, one, "Hàng hóa"), ErrBadParams},
		"S2b thiếu ngành nghề": {in(LedgerS2b, one, nil, ""), ErrBadParams},
		"ngành nghề 201 ký tự": {in(LedgerS2b, one, nil, strings.Repeat("ế", 201)), ErrBadParams},
		"ngành nghề 200 ký tự": {in(LedgerS2b, one, nil, strings.Repeat("ế", 200)), nil},
		"thuế suất quá 100%":   {in(LedgerS2b, new(10_001), nil, "Hàng hóa"), ErrBadParams},
		"kỳ ngược":             {SaveLedgerInput{Kind: LedgerS1a, Params: LedgerReportParams{PeriodParams: PeriodParams{From: "2026-11-30", To: "2026-11-01"}}}, ErrFromAfterTo},
	} {
		period, err := checkSavedLedger(c.in)
		if !errors.Is(err, c.want) || (c.want == nil && (err != nil || period.FromDay != "2026-11-01")) {
			t.Errorf("%s: kỳ %+v, lỗi %v; mong %v", name, period, err, c.want)
		}
	}
}
