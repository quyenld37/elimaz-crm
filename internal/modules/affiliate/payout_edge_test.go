package affiliate_test

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/platform/settings"
)

// Ca rìa của kỳ chi trên PostgreSQL thật: hủy kỳ, chuyển khoản không thành, mở khóa kỳ chi (docs/plan/ctv.md việc 10).
// Mỗi ca kiểm cả số dư (GetBalances) lẫn dòng sổ thô (wantMoney).

// orderCommission là hoa hồng 4% của một đơn webOrder: 19.200 + 7.200, hai dòng hoa hồng.
const orderCommission = 26400

// Lúc lập kỳ chi 2027-01 và 2027-02.
var (
	inFeb = time.Date(2027, 2, 2, 3, 0, 0, 0, time.UTC) //nolint:gochecknoglobals // mốc giờ của test
	inMar = time.Date(2027, 3, 2, 3, 0, 0, 0, time.UTC) //nolint:gochecknoglobals // mốc giờ của test
)

// payable dựng n CTV đang hoạt động, mỗi người một đơn đã giao và đã duyệt hoa hồng (26.400), hồ sơ nhận tiền đã duyệt;
// ngưỡng chi 10.000, thuế đã xác nhận, kỳ thử 2027-01 đã đóng: lập được kỳ thật 2027-01 từ inFeb.
func (e *flowEnv) payable(n int) []affiliate.Affiliate {
	e.t.Helper()
	terms := e.open()
	deliveredAt := t0.Add(time.Hour)
	fs := make([]affiliate.Affiliate, 0, n)
	for i := range n {
		f := e.ctv(terms, fmt.Sprintf("wa_%d", i), "Nguyễn Văn Nam", fmt.Sprintf("091234567%d", i))
		o := e.webOrder(map[string]string{"typedCode": f.Code.String}, fmt.Sprintf("090111122%d", i), t0)
		e.deliver(o, deliveredAt)
		e.changeAccount(f.ID, fmt.Sprintf("012345678901%d", i), t0)
		e.verifyProfile(f.ID, t0)
		fs = append(fs, f)
	}
	if got := e.approveDue(deliveredAt.AddDate(0, 0, 14)); got["approved"] != 2*n {
		e.t.Fatalf("duyệt hoa hồng: %v, muốn %d", got, 2*n)
	}
	e.changeSettings(inFeb, func(s *affiliate.Settings) { s.PayoutThreshold = 10000 })
	e.app(func(tx pgx.Tx) error {
		ctx := e.t.Context()
		_, v, err := affiliate.LoadSettings(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err = e.w.ConfirmTax(ctx, tx, v, "kế toán Lan xác nhận 02/02/2027", e.sa, inFeb); err != nil {
			return err //nolint:wrapcheck // test
		}
		r, err := e.w.CreateRun(ctx, tx, "2027-01", affiliate.RunTrial, e.sa, inFeb)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = e.w.CompleteTrial(ctx, tx, r.ID, r.Version, "đã đối chiếu với kế toán", e.sb, inFeb)
		return err //nolint:wrapcheck // test
	})
	return fs
}

// changeSettings sửa cài đặt chương trình bằng change rồi lưu lúc at.
func (e *flowEnv) changeSettings(at time.Time, change func(s *affiliate.Settings)) {
	e.t.Helper()
	s, v := e.settings()
	change(&s)
	e.app(func(tx pgx.Tx) error {
		_, _, err := e.w.SaveSettings(e.t.Context(), tx, s, v, e.sa, at)
		return err //nolint:wrapcheck // test
	})
}

func (e *flowEnv) approveDue(at time.Time) map[string]int {
	e.t.Helper()
	var n map[string]int
	e.app(func(tx pgx.Tx) (err error) {
		n, err = e.w.ApproveDue(e.t.Context(), tx, e.tenant, at)
		return err //nolint:wrapcheck // test
	})
	return n
}

func (e *flowEnv) createRun(period string, at time.Time) affiliate.Run {
	e.t.Helper()
	var r affiliate.Run
	e.app(func(tx pgx.Tx) (err error) {
		r, err = e.w.CreateRun(e.t.Context(), tx, period, affiliate.RunReal, e.sa, at)
		return err //nolint:wrapcheck // test
	})
	return r
}

// approvedRun lập kỳ thật period rồi duyệt bằng người thứ hai.
func (e *flowEnv) approvedRun(period string, at time.Time) affiliate.Run {
	e.t.Helper()
	r := e.createRun(period, at)
	e.app(func(tx pgx.Tx) (err error) {
		r, err = e.w.ApproveRun(e.t.Context(), tx, r.ID, r.Version, e.sb, at)
		return err //nolint:wrapcheck // test
	})
	return r
}

// approvedPair dựng hai CTV chi được (payable) và kỳ 2027-01 đã duyệt với khoản của cả hai.
func (e *flowEnv) approvedPair() ([]affiliate.Affiliate, affiliate.Run, map[uuid.UUID]affiliate.Payout) {
	e.t.Helper()
	fs := e.payable(2)
	r := e.approvedRun("2027-01", inFeb)
	_, ps := e.run(r.ID)
	return fs, r, ps
}

// run đọc lại kỳ id và các khoản của nó theo CTV.
func (e *flowEnv) run(id uuid.UUID) (affiliate.Run, map[uuid.UUID]affiliate.Payout) {
	e.t.Helper()
	var r affiliate.Run
	ps := map[uuid.UUID]affiliate.Payout{}
	e.app(func(tx pgx.Tx) error {
		got, rows, err := affiliate.GetRun(e.t.Context(), tx, id)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		r = got
		for _, p := range rows {
			ps[p.AffiliatePayout.AffiliateID] = p.AffiliatePayout
		}
		return nil
	})
	return r, ps
}

func (e *flowEnv) pay(p affiliate.Payout, at time.Time) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.RecordPaid(e.t.Context(), tx, p.ID, p.Version, "FT27033123456789", at, e.sb, at)
		return err //nolint:wrapcheck // test
	})
}

func (e *flowEnv) fail(p affiliate.Payout, reason string, at time.Time) affiliate.Payout {
	e.t.Helper()
	var out affiliate.Payout
	e.app(func(tx pgx.Tx) (err error) {
		out, err = e.w.MarkFailed(e.t.Context(), tx, p.ID, p.Version, reason, e.sb, at)
		return err //nolint:wrapcheck // test
	})
	return out
}

// refused đòi fn trả lỗi want, rồi vẫn commit: hàm đã ghi gì trước khi từ chối thì các bước kiểm sau thấy ngay.
func (e *flowEnv) refused(label string, want error, fn func(tx pgx.Tx) error) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		if err := fn(tx); !errors.Is(err, want) {
			e.t.Fatalf("%s: lỗi %v, muốn %v", label, err, want)
		}
		return nil
	})
}

// refusedField như refused với lỗi nhập ở trường field.
func (e *flowEnv) refusedField(label, field string, fn func(tx pgx.Tx) error) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		err := fn(tx)
		if in, ok := errors.AsType[*affiliate.InputError](err); !ok || in.Field != field {
			e.t.Fatalf("%s: lỗi %v, muốn lỗi trường %s", label, err, field)
		}
		return nil
	})
}

// wantMoney kiểm số dư của CTV id rồi cộng thẳng các dòng sổ: từng ngăn khớp số dư, ngăn accrued là vế đối của bốn ngăn
// kia (tổng sổ bằng 0), và sổ có đúng entries dòng (không ghi thừa, không ghi hai lần).
func (e *flowEnv) wantMoney(label string, id uuid.UUID, want affiliate.Balances, entries int) {
	e.t.Helper()
	e.wantBalances(label, id, want)
	var accrued, total int64
	var got affiliate.Balances
	var n int
	e.app(func(tx pgx.Tx) error {
		err := tx.QueryRow(e.t.Context(), `
			SELECT coalesce(sum(amount) FILTER (WHERE account = 'accrued'), 0)::bigint,
			       coalesce(sum(amount) FILTER (WHERE account = 'pending'), 0)::bigint,
			       coalesce(sum(amount) FILTER (WHERE account = 'approved'), 0)::bigint,
			       coalesce(sum(amount) FILTER (WHERE account = 'paid'), 0)::bigint,
			       coalesce(sum(amount) FILTER (WHERE account = 'tax_withheld'), 0)::bigint,
			       coalesce(sum(amount), 0)::bigint, count(*)::int
			FROM affiliate.affiliate_ledger_entries WHERE affiliate_id = $1`, id).
			Scan(&accrued, &got.Pending, &got.Approved, &got.Paid, &got.TaxWithheld, &total, &n)
		return err //nolint:wrapcheck // test
	})
	got.Estimated = want.Estimated // dự kiến chưa vào sổ
	if got != want || accrued != -(want.Pending+want.Approved+want.Paid+want.TaxWithheld) || total != 0 || n != entries {
		e.t.Fatalf("%s: dòng sổ %+v, accrued %d, tổng %d, %d dòng; muốn %+v, %d dòng", label, got, accrued, total, n, want, entries)
	}
}

// wantItems kiểm kỳ runID đang giữ đúng n dòng sổ, không dòng nào hai lần, tổng sum.
func (e *flowEnv) wantItems(label string, runID uuid.UUID, n int, sum int64) {
	e.t.Helper()
	var rows, distinct int
	var got int64
	e.app(func(tx pgx.Tx) error {
		err := tx.QueryRow(e.t.Context(), `
			SELECT count(*)::int, count(DISTINCT i.ledger_entry_id)::int, coalesce(sum(i.amount), 0)::bigint
			FROM affiliate.payout_items AS i
			JOIN affiliate.payouts AS p ON p.tenant_id = i.tenant_id AND p.id = i.payout_id
			WHERE p.run_id = $1 AND i.released_at IS NULL`, runID).Scan(&rows, &distinct, &got)
		return err //nolint:wrapcheck // test
	})
	if rows != n || distinct != n || got != sum {
		e.t.Fatalf("%s: kỳ giữ %d dòng (%d khác nhau) tổng %d, muốn %d dòng tổng %d", label, rows, distinct, got, n, sum)
	}
}

func (e *flowEnv) cancelRun(id uuid.UUID, version int64) func(tx pgx.Tx) error {
	return func(tx pgx.Tx) error {
		_, err := e.w.CancelRun(e.t.Context(), tx, id, version, e.sb, inFeb)
		return err //nolint:wrapcheck // test
	}
}

func (e *flowEnv) markFailed(p affiliate.Payout, reason string) func(tx pgx.Tx) error {
	return func(tx pgx.Tx) error {
		_, err := e.w.MarkFailed(e.t.Context(), tx, p.ID, p.Version, reason, e.sb, inFeb)
		return err //nolint:wrapcheck // test
	}
}

// Hủy kỳ (đang nháp, rồi đã duyệt) trả mọi dòng hoa hồng về; kỳ lập lại gom mỗi dòng đúng một lần, tổng như cũ.
func TestCancelRun_CommissionsReturnOnce(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs := e.payable(2)
	for _, c := range []struct {
		name string
		make func(period string, at time.Time) affiliate.Run
	}{{"kỳ nháp", e.createRun}, {"kỳ đã duyệt", e.approvedRun}} {
		r := c.make("2027-01", inFeb)
		e.wantItems(c.name+" trước hủy", r.ID, 4, 2*orderCommission)
		e.app(e.cancelRun(r.ID, r.Version))
		got, ps := e.run(r.ID)
		if got.Status != affiliate.RunCancelled || got.ClosedAt == nil || !got.ClosedAt.Equal(inFeb) || len(ps) != 0 {
			t.Fatalf("%s sau hủy: %+v, còn %d khoản", c.name, got, len(ps))
		}
		e.wantItems(c.name+" sau hủy", r.ID, 0, 0)
		for _, f := range fs {
			e.wantMoney(c.name+" sau hủy", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
		}
	}
	r := e.createRun("2027-01", inFeb)
	e.wantItems("kỳ lập lại", r.ID, 4, 2*orderCommission)
	_, ps := e.run(r.ID)
	for _, f := range fs {
		if p := ps[f.ID]; p.Status != affiliate.PayoutDraft || p.Gross != orderCommission || p.Net != orderCommission {
			t.Fatalf("khoản lập lại của %s: %+v", f.Code.String, p)
		}
		e.wantMoney("kỳ lập lại", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
	}
	e.reconcileOK("cuối")
}

// listedRun đọc kỳ id ở danh sách kỳ chi (kèm số khoản, tổng tiền).
func (e *flowEnv) listedRun(id uuid.UUID) affiliate.RunRow {
	e.t.Helper()
	var rows []affiliate.RunRow
	e.app(func(tx pgx.Tx) (err error) {
		rows, err = affiliate.ListRuns(e.t.Context(), tx)
		return err //nolint:wrapcheck // test
	})
	for _, r := range rows {
		if r.AffiliatePayoutRun.ID == id {
			return r
		}
	}
	e.t.Fatalf("danh sách thiếu kỳ %s", id)
	return affiliate.RunRow{}
}

// Hủy kỳ đã duyệt: khoản chuyển lỗi còn nguyên cùng lý do, khoản kia được dọn; kỳ lập lại gom đủ cả hai, mỗi dòng sổ một
// lần, và trả được.
func TestCancelRun_KeepsFailed(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs, r, ps := e.approvedPair()
	failed := e.fail(ps[fs[0].ID], "ngân hàng trả lại: sai số tài khoản", inFeb)
	r, _ = e.run(r.ID)
	e.app(e.cancelRun(r.ID, r.Version))

	wantKept := func(label string) {
		t.Helper()
		got, ps := e.run(r.ID)
		p := ps[fs[0].ID]
		if got.Status != affiliate.RunCancelled || len(ps) != 1 || p.ID != failed.ID || p.Status != affiliate.PayoutFailed ||
			p.FailedReason != failed.FailedReason || p.Gross != orderCommission || p.Version != failed.Version {
			t.Fatalf("%s: kỳ %+v, khoản %+v", label, got, ps)
		}
		e.wantItems(label, r.ID, 0, 0)
	}
	wantKept("sau hủy")
	if l := e.listedRun(r.ID); l.Payable != 0 || l.PaidCount != 0 || l.NetTotal != 0 || l.BlockedCount != 0 {
		t.Fatalf("khoản lỗi không tính vào số khoản phải trả của kỳ đã hủy: %+v", l)
	}
	for _, f := range fs {
		e.wantMoney("sau hủy", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
	}

	again := e.approvedRun("2027-01", inFeb)
	e.wantItems("kỳ lập lại", again.ID, 4, 2*orderCommission)
	_, ps = e.run(again.ID)
	for _, f := range fs {
		if p := ps[f.ID]; p.Status != affiliate.PayoutApproved || p.Gross != orderCommission {
			t.Fatalf("khoản lập lại của %s: %+v", f.Code.String, p)
		}
		e.wantMoney("kỳ lập lại", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
		e.pay(ps[f.ID], inFeb)
		e.wantMoney("đã trả", f.ID, affiliate.Balances{Paid: orderCommission}, 10)
	}
	wantKept("sau khi kỳ lập lại đã trả")
	e.reconcileOK("cuối")
}

// Kỳ có một khoản đã trả thì không hủy được, và không gì đổi.
func TestCancelRun_HasPaid(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs, r, ps := e.approvedPair()
	e.pay(ps[fs[0].ID], inFeb)
	r, _ = e.run(r.ID)
	e.refused("hủy kỳ đã trả một khoản", affiliate.ErrInvalidTransition, e.cancelRun(r.ID, r.Version))

	got, ps := e.run(r.ID)
	if got.Status != affiliate.RunApproved || got.ClosedAt != nil || got.Version != r.Version {
		t.Fatalf("kỳ bị đổi: %+v", got)
	}
	if ps[fs[0].ID].Status != affiliate.PayoutPaid || ps[fs[1].ID].Status != affiliate.PayoutApproved {
		t.Fatalf("khoản bị đổi: %+v", ps)
	}
	e.wantItems("sau từ chối", r.ID, 4, 2*orderCommission)
	e.wantMoney("đã trả", fs[0].ID, affiliate.Balances{Paid: orderCommission}, 10)
	e.wantMoney("chưa trả", fs[1].ID, affiliate.Balances{Approved: orderCommission}, 8)
	e.reconcileOK("cuối")
}

func TestCancelRun_ClosedOrCancelled(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.payable(1)[0]
	r := e.createRun("2027-01", inFeb)
	e.app(e.cancelRun(r.ID, r.Version))
	r, _ = e.run(r.ID)
	e.refused("hủy lần hai", affiliate.ErrInvalidTransition, e.cancelRun(r.ID, r.Version))
	if got, _ := e.run(r.ID); got.Status != affiliate.RunCancelled || got.Version != r.Version {
		t.Fatalf("kỳ đã hủy bị đổi: %+v", got)
	}
	e.wantMoney("đã hủy", f.ID, affiliate.Balances{Approved: orderCommission}, 8)

	r = e.approvedRun("2027-01", inFeb)
	_, ps := e.run(r.ID)
	e.pay(ps[f.ID], inFeb)
	r, _ = e.run(r.ID)
	if r.Status != affiliate.RunClosed {
		t.Fatalf("trả khoản duy nhất thì kỳ đóng, có %s", r.Status)
	}
	e.refused("hủy kỳ đã đóng", affiliate.ErrInvalidTransition, e.cancelRun(r.ID, r.Version))
	got, ps := e.run(r.ID)
	if got.Status != affiliate.RunClosed || got.Version != r.Version || ps[f.ID].Status != affiliate.PayoutPaid {
		t.Fatalf("kỳ đã đóng bị đổi: %+v %+v", got, ps)
	}
	e.wantItems("đã đóng", r.ID, 2, orderCommission)
	e.wantMoney("đã đóng", f.ID, affiliate.Balances{Paid: orderCommission}, 10)
	e.reconcileOK("cuối")
}

func TestCancelRun_Conflict(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.payable(1)[0]
	draft := e.createRun("2027-01", inFeb)
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.ApproveRun(e.t.Context(), tx, draft.ID, draft.Version, e.sb, inFeb)
		return err //nolint:wrapcheck // test
	})
	// Màn hình còn giữ bản nháp trong khi người khác vừa duyệt kỳ.
	e.refused("hủy bằng version cũ", affiliate.ErrVersionConflict, e.cancelRun(draft.ID, draft.Version))
	got, ps := e.run(draft.ID)
	if got.Status != affiliate.RunApproved || got.Version != draft.Version+1 || ps[f.ID].Status != affiliate.PayoutApproved {
		t.Fatalf("kỳ bị đổi: %+v %+v", got, ps)
	}
	e.wantItems("sau xung đột", draft.ID, 2, orderCommission)
	e.wantMoney("sau xung đột", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
	e.reconcileOK("cuối")
}

// Lý do ghi khoản lỗi: 3 tới 500 ký tự, bỏ khoảng trắng hai đầu.
func TestMarkFailed_Reason(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs, r, ps := e.approvedPair()
	p := ps[fs[0].ID]
	for name, reason := range map[string]string{
		"rỗng": "", "2 ký tự": "ab", "2 ký tự có dấu": "l\u1ed7", "2 ký tự và khoảng trắng": "  ab  ",
		"501 ký tự": strings.Repeat("a", 501), "501 ký tự có dấu": strings.Repeat("\u1ed1", 501),
	} {
		e.refusedField(name, "reason", e.markFailed(p, reason))
	}
	if _, now := e.run(r.ID); now[p.AffiliateID].Status != affiliate.PayoutApproved || now[p.AffiliateID].Version != p.Version {
		t.Fatalf("khoản bị đổi khi lý do sai: %+v", now[p.AffiliateID])
	}
	e.wantItems("lý do sai", r.ID, 4, 2*orderCommission)

	if out := e.fail(p, " sai ", inFeb); out.Status != affiliate.PayoutFailed || out.FailedReason != "sai" {
		t.Fatalf("lý do 3 ký tự: %+v", out)
	}
	longest := strings.Repeat("\u1ed1", 500)
	if out := e.fail(ps[fs[1].ID], longest, inFeb); out.Status != affiliate.PayoutFailed || out.FailedReason != longest {
		t.Fatalf("lý do 500 ký tự có dấu: %+v", out)
	}
	for _, f := range fs {
		e.wantMoney("sau ghi lỗi", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
	}
	e.reconcileOK("cuối")
}

// Khoản lỗi nhả dòng hoa hồng: sổ không đổi, kỳ sau gom lại đúng một lần và trả được.
func TestMarkFailed_ReleasesCommissions(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.payable(1)[0]
	jan := e.approvedRun("2027-01", inFeb)
	_, ps := e.run(jan.ID)
	const reason = "ngân hàng trả lại: sai số tài khoản"
	if out := e.fail(ps[f.ID], reason, inFeb); out.Status != affiliate.PayoutFailed || out.FailedReason != reason || out.PaidAt != nil {
		t.Fatalf("khoản lỗi: %+v", out)
	}
	e.wantItems("kỳ có khoản lỗi", jan.ID, 0, 0)
	e.wantMoney("sau lỗi", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
	e.wantCommissions("sau lỗi", f.ID, "approved")
	e.reconcileOK("sau lỗi")

	feb := e.approvedRun("2027-02", inMar)
	e.wantItems("kỳ sau", feb.ID, 2, orderCommission)
	_, ps = e.run(feb.ID)
	if p := ps[f.ID]; p.Status != affiliate.PayoutApproved || p.Gross != orderCommission {
		t.Fatalf("khoản kỳ sau: %+v", p)
	}
	e.pay(ps[f.ID], inMar)
	e.wantMoney("kỳ sau đã trả", f.ID, affiliate.Balances{Paid: orderCommission}, 10)
	e.wantCommissions("kỳ sau đã trả", f.ID, "paid")
	e.reconcileOK("cuối")
}

// wantCommissions: CTV id có đúng hai hoa hồng (một đơn webOrder), đều ở trạng thái status.
func (e *flowEnv) wantCommissions(label string, id uuid.UUID, status string) {
	e.t.Helper()
	var rows []affiliate.CommissionRow
	e.app(func(tx pgx.Tx) (err error) {
		rows, err = affiliate.ListCommissions(e.t.Context(), tx, affiliate.CommissionFilter{AffiliateID: &id, Limit: 10})
		return err //nolint:wrapcheck // test
	})
	if len(rows) != 2 {
		e.t.Fatalf("%s: có %d hoa hồng, muốn 2", label, len(rows))
	}
	for _, r := range rows {
		if r.AffiliateCommission.Status != status {
			e.t.Fatalf("%s: hoa hồng %s, muốn %s", label, r.AffiliateCommission.Status, status)
		}
	}
}

func TestMarkFailed_LastOneClosesRun(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs, r, ps := e.approvedPair()
	e.pay(ps[fs[0].ID], inFeb)
	if got, _ := e.run(r.ID); got.Status != affiliate.RunApproved {
		t.Fatalf("còn một khoản mở, kỳ phải mở: %s", got.Status)
	}
	closedAt := inFeb.Add(time.Hour)
	e.fail(ps[fs[1].ID], "tài khoản đã đóng", closedAt)
	if got, _ := e.run(r.ID); got.Status != affiliate.RunClosed || got.ClosedAt == nil || !got.ClosedAt.Equal(closedAt) {
		t.Fatalf("khoản mở cuối cùng lỗi thì kỳ đóng: %+v", got)
	}
	e.wantItems("kỳ đóng", r.ID, 2, orderCommission)
	e.wantMoney("đã trả", fs[0].ID, affiliate.Balances{Paid: orderCommission}, 10)
	e.wantMoney("lỗi", fs[1].ID, affiliate.Balances{Approved: orderCommission}, 8)
	e.reconcileOK("cuối")
}

func TestMarkFailed_OthersKeepRunOpen(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs, r, ps := e.approvedPair()
	e.fail(ps[fs[0].ID], "tài khoản đã đóng", inFeb)
	got, now := e.run(r.ID)
	if got.Status != affiliate.RunApproved || got.ClosedAt != nil || now[fs[1].ID].Status != affiliate.PayoutApproved {
		t.Fatalf("còn khoản đã duyệt thì kỳ vẫn mở: %+v %+v", got, now)
	}
	e.wantItems("còn khoản mở", r.ID, 2, orderCommission)
	e.wantMoney("lỗi", fs[0].ID, affiliate.Balances{Approved: orderCommission}, 8)

	e.pay(now[fs[1].ID], inFeb)
	if got, _ = e.run(r.ID); got.Status != affiliate.RunClosed {
		t.Fatalf("trả nốt khoản còn lại thì kỳ đóng: %+v", got)
	}
	e.wantMoney("trả nốt", fs[1].ID, affiliate.Balances{Paid: orderCommission}, 10)
	e.reconcileOK("cuối")
}

// Chỉ khoản đã duyệt ghi lỗi được: nháp, đã trả, đã lỗi đều từ chối và không gì đổi.
func TestMarkFailed_WrongStatus(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs := e.payable(3)
	paid, failed, open := fs[0].ID, fs[1].ID, fs[2].ID
	r := e.createRun("2027-01", inFeb)
	_, ps := e.run(r.ID)
	e.refused("khoản nháp", affiliate.ErrInvalidTransition, e.markFailed(ps[open], "tài khoản đã đóng"))
	if _, now := e.run(r.ID); now[open].Status != affiliate.PayoutDraft {
		t.Fatalf("khoản nháp bị đổi: %+v", now[open])
	}
	e.wantItems("khoản nháp", r.ID, 6, 3*orderCommission)

	e.app(func(tx pgx.Tx) error {
		_, err := e.w.ApproveRun(e.t.Context(), tx, r.ID, r.Version, e.sb, inFeb)
		return err //nolint:wrapcheck // test
	})
	_, ps = e.run(r.ID)
	e.pay(ps[paid], inFeb)
	e.fail(ps[failed], "tài khoản đã đóng", inFeb)
	// Khoản thứ ba còn mở nên kỳ vẫn mở: bị chặn vì trạng thái của khoản, không phải của kỳ.
	_, ps = e.run(r.ID)
	e.refused("khoản đã trả", affiliate.ErrInvalidTransition, e.markFailed(ps[paid], "tài khoản đã đóng"))
	e.refused("khoản đã lỗi", affiliate.ErrInvalidTransition, e.markFailed(ps[failed], "tài khoản đã đóng"))
	got, now := e.run(r.ID)
	if got.Status != affiliate.RunApproved || now[paid].Status != affiliate.PayoutPaid || now[failed].Status != affiliate.PayoutFailed ||
		now[open].Status != affiliate.PayoutApproved {
		t.Fatalf("khoản bị đổi: %+v %+v", got, now)
	}
	e.wantItems("sau từ chối", r.ID, 4, 2*orderCommission)
	e.wantMoney("đã trả", paid, affiliate.Balances{Paid: orderCommission}, 10)
	e.wantMoney("đã lỗi", failed, affiliate.Balances{Approved: orderCommission}, 8)
	e.wantMoney("còn mở", open, affiliate.Balances{Approved: orderCommission}, 8)
	e.reconcileOK("cuối")
}

func (e *flowEnv) settings() (affiliate.Settings, int64) {
	e.t.Helper()
	var s affiliate.Settings
	var v int64
	e.app(func(tx pgx.Tx) (err error) {
		s, v, err = affiliate.LoadSettings(e.t.Context(), tx)
		return err //nolint:wrapcheck // test
	})
	return s, v
}

// skew làm lệch (rồi sửa lại) phần đã đảo của một hoa hồng của CTV id so với sổ, để đối soát thấy C4.
func (e *flowEnv) skew(id uuid.UUID, reversed int64) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.tenant, `UPDATE affiliate.commissions SET reversed_amount = $2
		WHERE id = (SELECT id FROM affiliate.commissions WHERE affiliate_id = $1 ORDER BY id LIMIT 1)`, id, reversed)
}

func (e *flowEnv) reconcile(at time.Time, wantOK bool) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		r, err := e.w.Reconcile(e.t.Context(), tx, e.tenant, at)
		if err == nil && r.Ok != wantOK {
			e.t.Fatalf("đối soát: khớp %t, muốn %t: %+v", r.Ok, wantOK, r.Findings)
		}
		return err //nolint:wrapcheck // test
	})
}

func (e *flowEnv) unlock(tx pgx.Tx) error {
	_, v, err := affiliate.LoadSettings(e.t.Context(), tx)
	if err != nil {
		return err //nolint:wrapcheck // test
	}
	_, err = e.w.UnlockPayouts(e.t.Context(), tx, v, e.sb)
	return err //nolint:wrapcheck // test
}

func TestUnlockPayouts_AfterMatch(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.payable(1)[0]
	e.skew(f.ID, 1)
	e.reconcile(inFeb, false)
	before, _ := e.settings()
	if !before.PayoutsLocked {
		t.Fatal("sổ lệch phải khóa kỳ chi")
	}
	createRun := func(tx pgx.Tx) error {
		_, err := e.w.CreateRun(e.t.Context(), tx, "2027-01", affiliate.RunReal, e.sa, inFeb)
		return err //nolint:wrapcheck // test
	}
	e.refused("lập kỳ khi đang khóa", affiliate.ErrPayoutsLocked, createRun)

	// Sổ khớp lại không tự mở khóa; nhân viên mở thì lập được kỳ.
	e.skew(f.ID, 0)
	e.reconcile(inFeb.Add(time.Hour), true)
	if s, _ := e.settings(); !s.PayoutsLocked {
		t.Fatal("đối soát khớp không được tự mở khóa")
	}
	e.app(e.unlock)
	after, _ := e.settings()
	if after.PayoutsLocked || after.PayoutThreshold != before.PayoutThreshold || after.Mode != before.Mode || after.Tax.ConfirmedAt == nil {
		t.Fatalf("mở khóa chỉ đổi cờ khóa: trước %+v, sau %+v", before, after)
	}
	e.app(createRun)
	e.wantMoney("sau mở khóa", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
}

func TestUnlockPayouts_Refused(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.payable(1)[0]
	stillLocked := func(label string) {
		t.Helper()
		if s, _ := e.settings(); !s.PayoutsLocked {
			t.Fatalf("%s: từ chối mà vẫn mở khóa", label)
		}
	}

	// Đang khóa mà chưa có lần đối soát nào (đối soát là đường khóa duy nhất, nên đặt cờ thẳng vào cài đặt).
	e.app(func(tx pgx.Tx) error {
		s, v, err := affiliate.LoadSettings(e.t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		s.PayoutsLocked = true
		return settings.Put(e.t.Context(), tx, "affiliate", v, s, "")
	})
	e.refused("chưa đối soát lần nào", affiliate.ErrInvalidTransition, e.unlock)
	stillLocked("chưa đối soát lần nào")

	// Lần trước khớp, lần gần nhất lệch.
	e.reconcile(inFeb, true)
	e.skew(f.ID, 1)
	e.reconcile(inFeb.Add(time.Hour), false)
	e.refused("lần gần nhất lệch", affiliate.ErrInvalidTransition, e.unlock)
	stillLocked("lần gần nhất lệch")

	// Đối soát khớp nhưng kỳ chi không khóa.
	e.skew(f.ID, 0)
	e.reconcile(inFeb.Add(2*time.Hour), true)
	e.app(e.unlock)
	_, version := e.settings()
	e.refused("không khóa", affiliate.ErrInvalidTransition, e.unlock)
	if s, v := e.settings(); s.PayoutsLocked || v != version {
		t.Fatalf("không khóa: cài đặt bị đổi, version %d → %d", version, v)
	}
	e.wantMoney("cuối", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
}

// wantTotals đòi danh sách kỳ và chi tiết kỳ id cùng ra want, và tổng trước thuế trừ thuế bằng thực nhận.
func (e *flowEnv) wantTotals(label string, id uuid.UUID, want affiliate.RunTotals) {
	e.t.Helper()
	l := e.listedRun(id)
	listed := affiliate.RunTotals{Payable: l.Payable, Paid: l.PaidCount, Gross: l.GrossTotal, Tax: l.TaxTotal, Net: l.NetTotal}
	var detail affiliate.RunTotals
	e.app(func(tx pgx.Tx) error {
		_, ps, err := affiliate.GetRun(e.t.Context(), tx, id)
		detail = affiliate.SumPayouts(ps)
		return err //nolint:wrapcheck // test
	})
	if listed != want || detail != want || want.Gross-want.Tax != want.Net {
		e.t.Fatalf("%s: danh sách %+v, chi tiết %+v, muốn %+v", label, listed, detail, want)
	}
}

// Tổng trước thuế, thuế, thực nhận của kỳ qua mọi trạng thái, một CTV chịu thuế 10%, một CTV có cam kết (không thuế), một
// CTV bị chặn: chỉ cộng khoản nháp, đã duyệt, đã trả.
func TestRunTotals(t *testing.T) {
	t.Parallel()
	const tax = orderCommission / 10
	e := newFlowEnv(t)
	fs := e.payable(3)
	taxed, exempt, blocked := fs[0].ID, fs[1].ID, fs[2].ID
	e.changeSettings(inFeb, func(s *affiliate.Settings) { s.Tax.RateBP, s.Tax.Threshold = 1000, 10000 })
	_, v := e.settings()
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.ConfirmTax(t.Context(), tx, v, "kế toán Lan xác nhận mức mới", e.sa, inFeb)
		return err //nolint:wrapcheck // test
	})
	e.putHolder(exempt, "NGUYEN VAN NAM", true, inFeb)
	e.verifyProfile(exempt, inFeb)
	e.changeAccount(blocked, "0999888777666", inFeb) // chưa duyệt lại: khoản bị chặn

	both := affiliate.RunTotals{Payable: 2, Gross: 2 * orderCommission, Tax: tax, Net: 2*orderCommission - tax}
	r := e.createRun("2027-01", inFeb)
	e.wantTotals("nháp", r.ID, both)
	e.app(func(tx pgx.Tx) (err error) {
		r, err = e.w.ApproveRun(t.Context(), tx, r.ID, r.Version, e.sb, inFeb)
		return err //nolint:wrapcheck // test
	})
	e.wantTotals("đã duyệt", r.ID, both)
	_, ps := e.run(r.ID)
	if p := ps[blocked]; p.Status != affiliate.PayoutBlocked || p.Gross != orderCommission {
		t.Fatalf("khoản bị chặn: %+v", p)
	}
	e.fail(ps[exempt], "ngân hàng trả lại: sai số tài khoản", inFeb)
	e.wantTotals("một khoản lỗi", r.ID, affiliate.RunTotals{Payable: 1, Gross: orderCommission, Tax: tax, Net: orderCommission - tax})
	e.pay(ps[taxed], inFeb)
	if got, _ := e.run(r.ID); got.Status != affiliate.RunClosed {
		t.Fatalf("kỳ chưa đóng: %+v", got)
	}
	closed := affiliate.RunTotals{Payable: 1, Paid: 1, Gross: orderCommission, Tax: tax, Net: orderCommission - tax}
	e.wantTotals("đã đóng", r.ID, closed)

	// Kỳ sau: khoản lỗi (không thuế) và khoản từng bị chặn (chịu thuế) gom lại; kỳ thử cũng tính như vậy.
	e.verifyProfile(blocked, inMar)
	var trial affiliate.Run
	e.app(func(tx pgx.Tx) (err error) {
		trial, err = e.w.CreateRun(t.Context(), tx, "2027-02", affiliate.RunTrial, e.sa, inMar)
		return err //nolint:wrapcheck // test
	})
	e.wantTotals("kỳ thử", trial.ID, both)
	next := e.approvedRun("2027-02", inMar)
	e.wantTotals("kỳ sau", next.ID, both)
	_, ps = e.run(next.ID)
	e.fail(ps[blocked], "ngân hàng trả lại: tài khoản đóng", inMar)
	next, _ = e.run(next.ID)
	e.app(e.cancelRun(next.ID, next.Version))
	if _, ps = e.run(next.ID); len(ps) != 1 {
		t.Fatalf("kỳ hủy phải còn khoản lỗi: %+v", ps)
	}
	e.wantTotals("đã hủy, còn khoản lỗi", next.ID, affiliate.RunTotals{})
	e.wantTotals("kỳ trước không đổi", r.ID, closed)
}
