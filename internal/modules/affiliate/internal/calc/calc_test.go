package calc_test

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/calc"
)

func TestCommission(t *testing.T) {
	for _, c := range []struct {
		eligible int64
		rate     int
		want     int64
	}{
		{480000, 400, 19200},
		{180000, 400, 7200},
		{500025, 400, 20001},
		{12345, 400, 494}, // 493,8
		{12, 1250, 2},     // 1,5 → nửa lên
		{0, 400, 0},
		{100000, 0, 0},
	} {
		if got, err := calc.Commission(c.eligible, c.rate); err != nil || got != c.want {
			t.Errorf("Commission(%d, %d) = %d, %v; muốn %d", c.eligible, c.rate, got, err, c.want)
		}
	}
	for _, bad := range [][3]int64{{-1, 1, 1}, {1, -1, 1}, {1, 1, 0}, {1 << 60, 1 << 60, 1}, {1 << 53, 1, 1}} {
		if _, err := calc.MulDivRound(bad[0], bad[1], bad[2]); !errors.Is(err, calc.ErrAmountOverflow) {
			t.Errorf("MulDivRound%v: muốn ErrAmountOverflow, có %v", bad, err)
		}
	}
}

func TestCumulativeReversal(t *testing.T) {
	for _, c := range []struct {
		amount int64
		n      int
		want   []int64
	}{{20001, 2, []int64{10001, 20001}}, {10000, 3, []int64{3333, 6667, 10000}}, {1, 4, []int64{0, 1, 1, 1}}} {
		for i, want := range c.want {
			if got, err := calc.CumulativeReversal(c.amount, i+1, c.n); err != nil || got != want {
				t.Errorf("amount %d, trả %d/%d: %d, %v; muốn %d", c.amount, i+1, c.n, got, err, want)
			}
		}
	}
}

// Trả bao nhiêu lần, chia thế nào thì tổng đảo vẫn đúng bằng hoa hồng (CT05).
func TestCumulativeReversal_Property(t *testing.T) {
	rapid.Check(t, func(rt *rapid.T) {
		amount := rapid.Int64Range(0, 1e12).Draw(rt, "amount")
		n := rapid.IntRange(1, 50).Draw(rt, "n")
		var total int64
		for k := 0; k < n; {
			k = rapid.IntRange(k+1, n).Draw(rt, "k")
			target, err := calc.CumulativeReversal(amount, k, n)
			if err != nil || target < total || target > amount {
				rt.Fatalf("đảo tới %d/%d: %d sau %d, %v", k, n, target, total, err)
			}
			total = target
		}
		if total != amount {
			rt.Fatalf("trả đủ: đảo %d, hoa hồng %d", total, amount)
		}
	})
}

func TestPickRule(t *testing.T) {
	t0 := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	day := func(n int) time.Time { return t0.AddDate(0, 0, n) }
	a1, a2, p1, p3, cat := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	to := func(v time.Time) *time.Time { return &v }
	rules := []calc.Rule{
		{ID: uuid.New(), Scope: calc.ScopeDefault, RateBP: 300, ValidFrom: t0},
		{ID: uuid.New(), Scope: calc.ScopeTier, Tier: "ctv", RateBP: 400, ValidFrom: t0, ValidTo: to(day(10))},
		{ID: uuid.New(), Scope: calc.ScopeTier, Tier: "ctv", RateBP: 450, ValidFrom: day(10)},
		{ID: uuid.New(), Scope: calc.ScopeTier, Tier: "koc", RateBP: 500, ValidFrom: t0},
		{ID: uuid.New(), Scope: calc.ScopeProduct, CategoryID: &cat, RateBP: 600, ValidFrom: t0},
		{ID: uuid.New(), Scope: calc.ScopeProduct, ProductID: &p3, Tier: "ctv", RateBP: 800, ValidFrom: t0},
		{ID: uuid.New(), Scope: calc.ScopeAffiliate, AffiliateID: &a1, RateBP: 1000, ValidFrom: day(20), ValidTo: to(day(30))},
		{ID: uuid.New(), Scope: calc.ScopeAffiliate, AffiliateID: &a1, ProductID: &p3, RateBP: 1200, ValidFrom: day(20), ValidTo: to(day(30))},
	}
	for _, c := range []struct {
		name string
		t    calc.Target
		want int
	}{
		{"nhóm ctv", calc.Target{AffiliateID: a1, ProductID: p1, Tier: "ctv", At: day(1)}, 400},
		{"phiên bản sau, đúng lúc đổi", calc.Target{AffiliateID: a1, ProductID: p1, Tier: "ctv", At: day(10)}, 450},
		{"nhóm koc", calc.Target{AffiliateID: a2, ProductID: p1, Tier: "koc", At: day(1)}, 500},
		{"mặc định", calc.Target{AffiliateID: a2, ProductID: p1, Tier: "strategic", At: day(1)}, 300},
		{"sản phẩm của nhóm", calc.Target{AffiliateID: a1, ProductID: p3, Tier: "ctv", At: day(1)}, 800},
		{"sản phẩm của nhóm khác", calc.Target{AffiliateID: a2, ProductID: p3, Tier: "koc", At: day(1)}, 500},
		{"danh mục", calc.Target{AffiliateID: a2, ProductID: p1, CategoryID: &cat, Tier: "koc", At: day(1)}, 600},
		{"riêng CTV", calc.Target{AffiliateID: a1, ProductID: p1, Tier: "ctv", At: day(20)}, 1000},
		{"riêng CTV và sản phẩm", calc.Target{AffiliateID: a1, ProductID: p3, Tier: "ctv", At: day(29)}, 1200},
		{"hết chiến dịch", calc.Target{AffiliateID: a1, ProductID: p1, Tier: "ctv", At: day(30)}, 450},
	} {
		if r, ok := calc.PickRule(rules, c.t); !ok || r.RateBP != c.want {
			t.Errorf("%s: %d, %v; muốn %d", c.name, r.RateBP, ok, c.want)
		}
	}
	if _, ok := calc.PickRule(rules, calc.Target{Tier: "ctv", At: t0.Add(-time.Second)}); ok {
		t.Error("trước ngày hiệu lực: muốn không quy tắc nào")
	}
}

func TestTaxAndCarry(t *testing.T) {
	p := calc.TaxPolicy{RateBP: 1000, Threshold: 5000000}
	for _, c := range []struct {
		gross      int64
		commitment bool
		want       int64
	}{{5200000, false, 520000}, {4999999, false, 0}, {5000000, false, 500000}, {5000005, false, 500000}, {9000000, true, 0}, {-1, false, 0}} {
		if got, err := calc.Tax(c.gross, p, c.commitment); err != nil || got != c.want {
			t.Errorf("Tax(%d, %v) = %d, %v; muốn %d", c.gross, c.commitment, got, err, c.want)
		}
	}
	for sum, want := range map[int64]string{
		-7200: calc.CarryNegativeBalance, 0: calc.CarryZero, 199999: calc.CarryBelowThreshold, 200000: "",
	} {
		if got := calc.CarryReason(sum, 200000); got != want {
			t.Errorf("CarryReason(%d) = %q, muốn %q", sum, got, want)
		}
	}
}
