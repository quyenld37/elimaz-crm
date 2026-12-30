package affiliate_test

import (
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Khoản trừ đi cùng kỳ với khoản cộng của chính nó (chủ shop 30/12/2026): kỳ 2027-01 hết lúc 00:00 01/02 giờ Việt Nam.
var (
	beforeCutoff = time.Date(2027, 1, 30, 3, 0, 0, 0, time.UTC) //nolint:gochecknoglobals // mốc giờ của test
	afterCutoff  = time.Date(2027, 2, 1, 3, 0, 0, 0, time.UTC)  //nolint:gochecknoglobals // mốc giờ của test
)

// approvedOrder thêm cho CTV f một đơn có hoa hồng (26.400) được duyệt lúc at.
func (e *flowEnv) approvedOrder(f affiliate.Affiliate, at time.Time) order.Order {
	e.t.Helper()
	o := e.webOrder(map[string]string{"typedCode": f.Code.String}, "0907778889", t0)
	e.deliver(o, at.AddDate(0, 0, -14))
	if n := e.approveDue(at); n["approved"] != 2 {
		e.t.Fatalf("duyệt đơn thêm lúc %s: %v", at, n)
	}
	return o
}

func (e *flowEnv) wantGross(label string, r affiliate.Run, f affiliate.Affiliate, status string, gross int64) {
	e.t.Helper()
	_, ps := e.run(r.ID)
	if p := ps[f.ID]; p.Status != status || p.Gross != gross {
		e.t.Fatalf("%s: khoản %s %d, muốn %s %d", label, p.Status, p.Gross, status, gross)
	}
}

// Đơn duyệt rồi khách trả, trước hay sau ngày cuối kỳ: kỳ này trả bao nhiêu, kỳ sau bao nhiêu. Dòng 1 của đơn là 2 chiếc,
// 19.200; dòng 2 là 1 chiếc, 7.200. Trả hết dòng 1 trong một lần hay từng chiếc đều như nhau.
func TestPayoutRun_DeductionFollowsItsCredit(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name       string
		approvedAt time.Time
		returns    []int // số chiếc trả của dòng 1, mỗi lần một phiếu
		jan, feb   int64
	}{
		{"cộng và trừ đều sau ngày cuối kỳ", afterCutoff, []int{2}, orderCommission, 7200},
		{"trả từng chiếc sau ngày cuối kỳ", afterCutoff, []int{1, 1}, orderCommission, 7200},
		{"trả một phần sau ngày cuối kỳ", afterCutoff, []int{1}, orderCommission, 16800},
		{"cộng trong kỳ, trừ sau ngày cuối kỳ: trừ ngay", beforeCutoff, []int{2}, orderCommission + 7200, 0},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			e := newFlowEnv(t)
			f := e.payable(1)[0]
			e.changeSettings(inFeb, func(s *affiliate.Settings) { s.PayoutThreshold = 1000 })
			o := e.approvedOrder(f, c.approvedAt)
			for i, qty := range c.returns {
				e.ret(o, 0, qty, afterCutoff.Add(time.Duration(i+1)*time.Hour))
			}

			jan := e.approvedRun("2027-01", inFeb)
			e.wantGross("kỳ 01", jan, f, affiliate.PayoutApproved, c.jan)
			_, ps := e.run(jan.ID)
			e.pay(ps[f.ID], inFeb)

			feb := e.createRun("2027-02", inMar)
			if c.feb == 0 {
				if _, ps := e.run(feb.ID); len(ps) != 0 {
					t.Fatalf("kỳ 02 không còn gì để chi, có %d khoản", len(ps))
				}
			} else {
				e.wantGross("kỳ 02", feb, f, affiliate.PayoutDraft, c.feb)
			}
			if got := e.balances(f.ID); got.Approved != c.feb || got.Paid != c.jan {
				t.Fatalf("số dư: %+v, muốn được duyệt %d, đã trả %d", got, c.feb, c.jan)
			}
			e.reconcileOK("cuối")
		})
	}
}

// Kỳ đang nháp mà có khoản trừ mới: của đơn thuộc kỳ sau thì vẫn duyệt được, của đơn nằm trong kỳ thì phải Làm mới.
func TestApproveRun_NewDeduction(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name       string
		approvedAt time.Time
		draft      int64
		stale      bool
	}{
		{"đơn của kỳ sau", afterCutoff, orderCommission, false},
		{"đơn trong kỳ", beforeCutoff, 2 * orderCommission, true},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			e := newFlowEnv(t)
			f := e.payable(1)[0]
			o := e.approvedOrder(f, c.approvedAt)
			r := e.createRun("2027-01", inFeb)
			e.wantGross("kỳ nháp", r, f, affiliate.PayoutDraft, c.draft)
			e.ret(o, 0, 2, inFeb.Add(time.Hour))
			err := e.try(func(tx pgx.Tx) error {
				_, err := e.w.ApproveRun(t.Context(), tx, r.ID, r.Version, e.sb, inFeb.Add(2*time.Hour))
				return err //nolint:wrapcheck // test
			})
			if c.stale != errors.Is(err, affiliate.ErrPayoutStale) || !c.stale && err != nil {
				t.Fatalf("duyệt kỳ: %v, muốn báo kỳ đã cũ = %v", err, c.stale)
			}
		})
	}
}

// Khoản trừ gõ tay không gắn đơn nào: vẫn trừ ngay ở kỳ đang lập.
func TestPayoutRun_ManualDeductionTakenNow(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.payable(1)[0]
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.Adjust(t.Context(), tx, f.ID, -5000, "trừ tiền mẫu chưa trả lại", "adj-tru", e.sa, afterCutoff)
		return err //nolint:wrapcheck // test
	})
	e.wantGross("kỳ 01", e.createRun("2027-01", inFeb), f, affiliate.PayoutDraft, orderCommission-5000)
}
