package promotion_test

// Sổ điểm và số dư điểm của khách (plan tich-diem-may-chu, TD-3).

import (
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

func (e *env) adjust(cust uuid.UUID, points int) (balance int, err error) {
	return e.adjustWith(promotion.AdjustInput{CustomerID: cust, Points: points, Reason: "khách quen", ActorID: e.user})
}

func (e *env) adjustWith(in promotion.AdjustInput) (balance int, err error) {
	err = e.app(func(tx pgx.Tx) (err error) {
		balance, err = promotion.AdjustPoints(e.t.Context(), tx, in)
		return err //nolint:wrapcheck // test
	})
	return balance, err
}

// give tặng points điểm; lỗi làm test dừng.
func (e *env) give(cust uuid.UUID, points int) {
	e.t.Helper()
	if _, err := e.adjust(cust, points); err != nil {
		e.t.Fatal(err)
	}
}

// debit trừ points điểm của nhóm members theo đơn orderID (dòng earn_reversal).
func (e *env) debit(members []uuid.UUID, orderID uuid.UUID, points int, allowShortfall bool) (applied int, err error) {
	err = e.app(func(tx pgx.Tx) (err error) {
		applied, err = promotion.DebitPoints(e.t.Context(), tx, members,
			promotion.PointMove{Kind: promotion.PointsEarnReversal, Points: points, OrderID: orderID}, allowShortfall)
		return err //nolint:wrapcheck // test
	})
	return applied, err
}

func (e *env) wantPoints(what string, cust uuid.UUID, want int) {
	e.t.Helper()
	var got int
	if err := e.app(func(tx pgx.Tx) (err error) {
		got, err = promotion.Balance(e.t.Context(), tx, cust)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	if got != want {
		e.t.Fatalf("%s: %d điểm, mong %d", what, got, want)
	}
}

// own là số dư của riêng một hồ sơ (không cộng nhóm).
func (e *env) own(cust uuid.UUID) int {
	e.t.Helper()
	return e.count(`SELECT coalesce(sum(balance), 0) FROM promotion.point_accounts WHERE customer_id = $1`, cust)
}

func (e *env) entries(cust uuid.UUID, after *uuid.UUID, limit int) ([]promotion.PointEntry, *uuid.UUID) {
	e.t.Helper()
	var out []promotion.PointEntry
	var next *uuid.UUID
	if err := e.app(func(tx pgx.Tx) (err error) {
		out, next, err = promotion.ListPointEntries(e.t.Context(), tx, cust, after, limit)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return out, next
}

// changes gọn các dòng sổ (mới nhất trước) thành "points/shortfall=balance".
func changes(entries []promotion.PointEntry) string {
	out := make([]string, len(entries))
	for i, p := range entries {
		out[i] = fmt.Sprintf("%d/%d=%d", p.Points, p.Shortfall, p.Balance)
	}
	return strings.Join(out, " ")
}

// Tặng rồi trừ về đúng 0; mỗi lần một dòng sổ kèm lý do (đã bỏ khoảng trắng hai đầu) và người làm. Chương trình đang tắt
// (chưa lưu cài đặt) vẫn làm được.
func TestAdjust_GiveThenTake(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	c := e.customer()
	e.wantPoints("khách mới", c, 0)
	if got, err := e.adjustWith(promotion.AdjustInput{CustomerID: c, Points: 200, Reason: "  khách quen ", ActorID: e.user}); err != nil || got != 200 {
		t.Fatalf("tặng: %d, %v", got, err)
	}
	if got, err := e.adjust(c, -200); err != nil || got != 0 {
		t.Fatalf("trừ về 0: %d, %v", got, err)
	}
	list, next := e.entries(c, nil, 10)
	if got := changes(list); got != "-200/0=0 200/0=200" || next != nil {
		t.Fatalf("sổ: %s, next %v", got, next)
	}
	first := list[1]
	if first.Kind != promotion.PointsAdjust || first.Reason != "khách quen" || first.ActorID == nil ||
		*first.ActorID != e.user || first.OrderID != nil || first.CreatedAt.IsZero() {
		t.Errorf("dòng tặng: %+v", first)
	}
}

// Trừ quá số đang có: từ chối kèm số đang có, không ghi gì (kể cả khách chưa có dòng nào).
func TestAdjust_TakeTooMuch(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	c := e.customer()
	take := func(points, have int) {
		t.Helper()
		_, err := e.adjust(c, -points)
		short, ok := errors.AsType[*promotion.PointsInsufficientError](err)
		if !ok || short.Balance != have || !errors.Is(err, promotion.ErrPointsInsufficient) {
			t.Fatalf("trừ %d khi có %d: %v", points, have, err)
		}
	}
	take(1, 0)
	e.give(c, 40)
	take(41, 40)
	e.wantPoints("sau khi bị từ chối", c, 40)
	if list, _ := e.entries(c, nil, 10); len(list) != 1 {
		t.Errorf("lần bị từ chối vẫn ghi sổ: %s", changes(list))
	}
}

// Lý do trống, quá 200 ký tự, có ký tự điều khiển, thiếu người làm, khách không có hay đã xóa: từ chối.
func TestAdjust_ReasonRequired(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	c := e.customer()
	for _, reason := range []string{"", " \n ", strings.Repeat("đ", 201), "a\x00b", "a\xffb"} {
		if _, err := e.adjustWith(promotion.AdjustInput{CustomerID: c, Points: 1, Reason: reason, ActorID: e.user}); !errors.Is(err, promotion.ErrInvalidInput) {
			t.Errorf("lý do %q: %v", reason, err)
		}
	}
	if _, err := e.adjustWith(promotion.AdjustInput{CustomerID: c, Points: 1, Reason: "x"}); !errors.Is(err, promotion.ErrInvalidInput) {
		t.Errorf("thiếu người làm: %v", err)
	}
	if _, err := e.adjustWith(promotion.AdjustInput{CustomerID: c, Points: 1, Reason: strings.Repeat("đ", 200), ActorID: e.user}); err != nil {
		t.Errorf("đúng 200 ký tự: %v", err)
	}
	if _, err := e.adjust(uuid.New(), 1); !errors.Is(err, customer.ErrNotFound) {
		t.Errorf("khách không có: %v", err)
	}
	e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customers SET deleted_at = now() WHERE id = $1`, c)
	if _, err := e.adjust(c, 1); !errors.Is(err, customer.ErrNotFound) {
		t.Errorf("khách đã xóa: %v", err)
	}
	e.wantPoints("chỉ lần hợp lệ được ghi", c, 1)
}

// Một lần tối đa 100.000 điểm, khác 0.
func TestAdjust_Cap(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	c := e.customer()
	for _, points := range []int{0, 100_001, -100_001} {
		if _, err := e.adjust(c, points); !errors.Is(err, promotion.ErrInvalidInput) {
			t.Errorf("%d điểm: %v", points, err)
		}
	}
	for _, points := range []int{100_000, -100_000} {
		if _, err := e.adjust(c, points); err != nil {
			t.Errorf("%d điểm phải nhận: %v", points, err)
		}
	}
	e.wantPoints("sau hai lần ở trần", c, 0)
}

// Năm lệnh trừ 30 cùng lúc trên khách có 100 điểm: đúng ba lệnh thành công, còn 10, số dư chạy của sổ không âm.
func TestAdjust_Parallel(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	c := e.customer()
	e.give(c, 100)
	errs := make([]error, 5)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() { _, errs[i] = e.adjust(c, -30) })
	}
	wg.Wait()
	done := 0
	for _, err := range errs {
		switch {
		case err == nil:
			done++
		case !errors.Is(err, promotion.ErrPointsInsufficient):
			t.Errorf("lỗi lạ: %v", err)
		}
	}
	if done != 3 {
		t.Errorf("%d lệnh thành công, mong 3", done)
	}
	e.wantPoints("còn lại", c, 10)
	if list, _ := e.entries(c, nil, 10); changes(list) != "-30/0=10 -30/0=40 -30/0=70 100/0=100" {
		t.Errorf("sổ: %s", changes(list))
	}
}

// Tặng, trừ hai hồ sơ chạy cùng lúc với gộp hai hồ sơ đó: không deadlock, không mất điểm.
func TestAdjust_NoDeadlockWithMerge(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	a, b := e.customer(), e.customer()
	e.give(a, 50)
	e.give(b, 50)
	errs := make([]error, 9)
	var wg sync.WaitGroup
	for i := range errs[1:] {
		cust, points := a, 10
		if i%2 == 1 {
			cust, points = b, -10
		}
		wg.Go(func() { _, errs[i+1] = e.adjust(cust, points) })
	}
	wg.Go(func() {
		errs[0] = e.app(func(tx pgx.Tx) error {
			_, err := e.customerWriter().MergeCustomers(t.Context(), tx, a, b, customer.MatchedByStaff,
				customer.Actor{Type: customer.ActorStaff, ID: e.user}, time.Now())
			return err //nolint:wrapcheck // test
		})
	})
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Errorf("việc %d: %v", i, err)
		}
	}
	e.wantPoints("tổng của nhóm", a, 100)
}

// Hai hồ sơ gộp dùng chung điểm: đọc từ hồ sơ nào cũng ra tổng, sổ gộp cả hai; khách khác không lẫn vào.
func TestBalance_Group(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	a, b, other := e.customer(), e.customer(), e.customer()
	e.give(a, 100)
	e.give(b, 50)
	e.give(other, 7)
	e.merge(a, b)
	e.wantPoints("hồ sơ gốc", a, 150)
	e.wantPoints("hồ sơ con", b, 150)
	if err := e.app(func(tx pgx.Tx) error {
		got, err := promotion.Balances(t.Context(), tx, []uuid.UUID{a, b, other, uuid.New()})
		if len(got) != 3 || got[a] != 150 || got[b] != 150 || got[other] != 7 {
			t.Errorf("Balances: %v", got)
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	for _, c := range []uuid.UUID{a, b} {
		if list, _ := e.entries(c, nil, 10); changes(list) != "50/0=150 100/0=100" {
			t.Errorf("sổ của nhóm: %s", changes(list))
		}
	}
}

// Gộp, trừ chung quá số dư của một hồ sơ, rồi bỏ gộp: mỗi hồ sơ giữ phần còn lại của mình, không hồ sơ nào âm.
func TestBalance_AfterUndoMerge(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	a, b := e.customer(), e.customer()
	e.give(a, 100)
	e.give(b, 50)
	m := e.merge(a, b)
	if got, err := e.adjust(a, -120); err != nil || got != 30 {
		t.Fatalf("trừ chung: %d, %v", got, err)
	}
	e.undoMerge(m)
	e.wantPoints("A sau bỏ gộp", a, 0)
	e.wantPoints("B sau bỏ gộp", b, 30)
	if list, _ := e.entries(b, nil, 10); changes(list) != "-20/0=30 50/0=50" {
		t.Errorf("sổ của B: %s", changes(list))
	}
}

// Trừ hồ sơ của chính đơn trước, thiếu mới tới hồ sơ khác của nhóm; mỗi hồ sơ bị trừ một dòng.
func TestDebit_SpreadsOverMembers(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	a, b, c := e.customer(), e.customer(), e.customer()
	e.give(a, 100)
	e.give(b, 30)
	e.give(c, 40)
	o := e.order(b)
	members := []uuid.UUID{b, a, c}
	if got, err := e.debit(members, o, 20, false); err != nil || got != 20 {
		t.Fatalf("trừ trong một hồ sơ: %d, %v", got, err)
	}
	if e.own(b) != 10 || e.own(a) != 100 {
		t.Fatalf("hồ sơ của đơn phải bị trừ trước: B %d, A %d", e.own(b), e.own(a))
	}
	if got, err := e.debit(members, o, 60, false); err != nil || got != 60 {
		t.Fatalf("trừ qua hai hồ sơ: %d, %v", got, err)
	}
	if e.own(b) != 0 || e.own(a) != 50 || e.own(c) != 40 {
		t.Errorf("sau khi trừ: B %d, A %d, C %d", e.own(b), e.own(a), e.own(c))
	}
	if n := e.count(`SELECT count(*) FROM promotion.point_entries WHERE order_id = $1`, o); n != 3 {
		t.Errorf("%d dòng sổ của đơn, mong 3", n)
	}
}

// Khách không đủ điểm mà vẫn phải trừ (trả hàng, hoàn): số dư về 0, phần thiếu ghi vào dòng của hồ sơ đơn. Không cho
// thiếu thì từ chối, không ghi gì.
func TestDebit_Shortfall(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	c := e.customer()
	e.give(c, 40)
	o := e.order(c)
	if _, err := e.debit([]uuid.UUID{c}, o, 90, false); !errors.Is(err, promotion.ErrPointsInsufficient) {
		t.Fatalf("không cho thiếu: %v", err)
	}
	if got, err := e.debit([]uuid.UUID{c}, o, 90, true); err != nil || got != 40 {
		t.Fatalf("trừ được %d, %v; mong 40", got, err)
	}
	if got, err := e.debit([]uuid.UUID{c}, o, 5, true); err != nil || got != 0 {
		t.Fatalf("hết điểm mà trừ được %d, %v", got, err)
	}
	e.wantPoints("sau khi trừ thiếu", c, 0)
	list, _ := e.entries(c, nil, 10)
	if changes(list) != "-5/5=0 -90/50=0 40/0=40" {
		t.Fatalf("sổ: %s", changes(list))
	}
	if list[1].OrderID == nil || *list[1].OrderID != o || list[1].ActorID != nil {
		t.Errorf("dòng trừ theo đơn: %+v", list[1])
	}
	never := e.customer() // chưa có dòng số dư nào
	if got, err := e.debit([]uuid.UUID{never}, o, 3, true); err != nil || got != 0 {
		t.Errorf("khách chưa có điểm: %d, %v", got, err)
	}
}

// Số dư sau mỗi dòng đúng cả khi sổ hơn một trang; các trang không lặp, không mất dòng.
func TestEntries_RunningBalance(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	c := e.customer()
	if list, next := e.entries(c, nil, 2); len(list) != 0 || next != nil {
		t.Fatalf("khách chưa có dòng nào: %v, %v", list, next)
	}
	for _, p := range []int{10, 20, -5, 40, -65} {
		if _, err := e.adjust(c, p); err != nil {
			t.Fatal(err)
		}
	}
	var pages []string
	var after *uuid.UUID
	for {
		list, next := e.entries(c, after, 2)
		pages = append(pages, changes(list))
		if after = next; after == nil {
			break
		}
	}
	if got := strings.Join(pages, " | "); got != "-65/0=0 40/0=65 | -5/0=25 20/0=30 | 10/0=10" {
		t.Errorf("các trang: %s", got)
	}
}

// Sổ chỉ ghi thêm: crm_app và cả chủ bảng đều không sửa, xóa được.
func TestEntries_AppendOnly(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	c := e.customer()
	e.give(c, 10)
	qs := []string{"UPDATE promotion.point_entries SET points = 99", "DELETE FROM promotion.point_entries"}
	for _, q := range qs {
		err := e.app(func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), q)
			return err //nolint:wrapcheck // test
		})
		if pgCode(err) != "42501" {
			t.Errorf("crm_app %q: %v", q, err)
		}
	}
	e.staff.CheckOwnerAppendOnly(t, e.tenant, qs...)
	if err := e.staff.TryExec(t.Context(), e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE promotion.point_accounts SET balance = -1`)
		return err //nolint:wrapcheck // test
	}); pgCode(err) != "23514" {
		t.Errorf("số dư âm: %v", err)
	}
}

func TestPoints_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	c := e.customer()
	e.give(c, 10)
	b := e.staff.Tenant(t, "B")
	in := func(fn func(tx pgx.Tx) error) error {
		return tenancy.WithTenant(t.Context(), e.staff.App, b, fn)
	}
	for name, fn := range map[string]func(tx pgx.Tx) error{
		"Balance": func(tx pgx.Tx) error {
			_, err := promotion.Balance(t.Context(), tx, c)
			return err //nolint:wrapcheck // test
		},
		"ListPointEntries": func(tx pgx.Tx) error {
			_, _, err := promotion.ListPointEntries(t.Context(), tx, c, nil, 10)
			return err //nolint:wrapcheck // test
		},
		"AdjustPoints": func(tx pgx.Tx) error {
			_, err := promotion.AdjustPoints(t.Context(), tx,
				promotion.AdjustInput{CustomerID: c, Points: 5, Reason: "x", ActorID: e.user})
			return err //nolint:wrapcheck // test
		},
	} {
		if err := in(fn); !errors.Is(err, customer.ErrNotFound) {
			t.Errorf("%s ở tenant B: %v", name, err)
		}
	}
	for _, table := range []string{"point_accounts", "point_entries"} {
		var n int
		if err := in(func(tx pgx.Tx) error {
			return tx.QueryRow(t.Context(), "SELECT count(*) FROM promotion."+table).Scan(&n)
		}); err != nil || n != 0 {
			t.Errorf("tenant B đọc %s: %d dòng, %v", table, n, err)
		}
	}
	e.wantPoints("tenant A không đổi", c, 10)
}

// pointsModel chạy các bước ngẫu nhiên trên nhóm hai hồ sơ và nhớ số điểm phải có của nhóm.
type pointsModel struct {
	*env
	rt      *rapid.T
	members []uuid.UUID
	order   uuid.UUID
	total   int
}

// step tặng, trừ tay hay trừ theo đơn (cho thiếu) một số điểm ngẫu nhiên, bắt đầu từ một hồ sơ ngẫu nhiên.
func (m *pointsModel) step() {
	points := rapid.IntRange(1, 60).Draw(m.rt, "points")
	who := rapid.IntRange(0, 1).Draw(m.rt, "member")
	own := []uuid.UUID{m.members[who], m.members[1-who]}
	switch rapid.SampledFrom([]string{"give", "take", "force"}).Draw(m.rt, "op") {
	case "give":
		if _, err := m.adjust(own[0], points); err != nil {
			m.rt.Fatal(err)
		}
		m.total += points
	case "take":
		_, err := m.adjust(own[0], -points)
		if (err == nil) != (points <= m.total) {
			m.rt.Fatalf("trừ %d khi có %d: %v", points, m.total, err)
		}
		if err == nil {
			m.total -= points
		}
	case "force":
		got, err := m.debit(own, m.order, points, true)
		if err != nil || got != min(points, m.total) {
			m.rt.Fatalf("trừ thiếu %d khi có %d: %d, %v", points, m.total, got, err)
		}
		m.total -= got
	}
}

// check: số dư mỗi hồ sơ bằng tổng (points + shortfall) của sổ và không âm; cả nhóm khớp mô hình.
func (m *pointsModel) check() {
	sum := 0
	for _, id := range m.members {
		have := m.own(id)
		ledger := m.count(`SELECT coalesce(sum(points + shortfall), 0) FROM promotion.point_entries WHERE customer_id = $1`, id)
		if have < 0 || have != ledger {
			m.rt.Fatalf("số dư %d, sổ %d", have, ledger)
		}
		sum += have
	}
	if sum != m.total {
		m.rt.Fatalf("nhóm có %d, mô hình %d", sum, m.total)
	}
}

// TestPoints_Invariants (rapid): chuỗi cộng, trừ, trừ thiếu ngẫu nhiên → bất biến của check đúng sau mỗi bước.
func TestPoints_Invariants(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	rapid.Check(t, func(rt *rapid.T) {
		m := &pointsModel{env: e, rt: rt, members: []uuid.UUID{e.customer(), e.customer()}}
		m.order = e.order(m.members[0])
		e.merge(m.members[0], m.members[1])
		for range rapid.IntRange(1, 8).Draw(rt, "steps") {
			m.step()
			m.check()
		}
	})
}

// Bước cộng theo đơn chụp tỷ lệ tích và hệ số vào dòng sổ (TD-4 đọc lại khi trả hàng).
func TestCredit_KeepsSnapshot(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	c := e.customer()
	if err := e.app(func(tx pgx.Tx) error {
		return promotion.CreditPoints(t.Context(), tx, c, promotion.PointMove{
			Kind: promotion.PointsEarn, Points: 90, OrderID: e.order(c),
			Snap: &promotion.EarnSnapshot{EarnUnit: 10_000, MultiplierPct: 200},
		})
	}); err != nil {
		t.Fatal(err)
	}
	if n := e.count(`SELECT count(*) FROM promotion.point_entries
		WHERE kind = 'earn' AND points = 90 AND earn_unit = 10000 AND multiplier_pct = 200`); n != 1 {
		t.Errorf("%d dòng có đủ tỷ lệ và hệ số, mong 1", n)
	}
	e.wantPoints("sau khi cộng", c, 90)
}
