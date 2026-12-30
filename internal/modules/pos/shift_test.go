package pos_test

import (
	"errors"
	"reflect"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/pos"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

// openedAt là lúc mở ca trong test: 08:00 ngày 30/12/2026 giờ Việt Nam.
var openedAt = time.Date(2026, 12, 30, 1, 0, 0, 0, time.UTC) //nolint:gochecknoglobals // giá trị chỉ đọc

// posEnv: hai cửa hàng, mỗi cửa hàng một nhân viên.
type posEnv struct {
	t     *testing.T
	staff *testkit.Staff
	u     identity.AuthUser
	other identity.AuthUser
}

func newPosEnv(t *testing.T) *posEnv {
	t.Helper()
	e := &posEnv{t: t, staff: testkit.OpenStaff(t)}
	for _, s := range []struct {
		dst         *identity.AuthUser
		name, email string
	}{{&e.u, "A", "thungan@elimaz.test"}, {&e.other, "B", "shopkhac@elimaz.test"}} {
		s.dst.TenantID = e.staff.Tenant(t, s.name)
		s.dst.UserID = e.staff.User(t, s.dst.TenantID, s.email, "active")
	}
	return e
}

func (e *posEnv) as(u identity.AuthUser, fn func(tx pgx.Tx) error) error {
	return tenancy.WithTenant(e.t.Context(), e.staff.App, u.TenantID, fn) //nolint:wrapcheck // test
}

func (e *posEnv) open(u identity.AuthUser, cash int64, now time.Time) (s pos.Shift, err error) {
	err = e.as(u, func(tx pgx.Tx) (err error) {
		s, err = pos.OpenShift(e.t.Context(), tx, u, cash, now)
		return err //nolint:wrapcheck // test
	})
	return s, err
}

func (e *posEnv) mustOpen(u identity.AuthUser, cash int64, now time.Time) pos.Shift {
	e.t.Helper()
	s, err := e.open(u, cash, now)
	if err != nil {
		e.t.Fatalf("mở ca: %v", err)
	}
	return s
}

func (e *posEnv) spend(u identity.AuthUser, id uuid.UUID, amount int64, reason string) (x pos.Expense, err error) {
	err = e.as(u, func(tx pgx.Tx) (err error) {
		x, err = pos.AddExpense(e.t.Context(), tx, u, id, amount, reason, openedAt.Add(time.Hour))
		return err //nolint:wrapcheck // test
	})
	return x, err
}

func (e *posEnv) mustSpend(id uuid.UUID, amount int64) {
	e.t.Helper()
	if _, err := e.spend(e.u, id, amount, "Mua túi"); err != nil {
		e.t.Fatalf("ghi chi phí: %v", err)
	}
}

func (e *posEnv) close(u identity.AuthUser, id uuid.UUID, in pos.CloseInput, now time.Time) (c pos.ClosedShift, err error) {
	err = e.as(u, func(tx pgx.Tx) (err error) {
		c, err = pos.CloseShift(e.t.Context(), tx, u, id, in, now)
		return err //nolint:wrapcheck // test
	})
	return c, err
}

func (e *posEnv) mustClose(id uuid.UUID, in pos.CloseInput, now time.Time) pos.ClosedShift {
	e.t.Helper()
	c, err := e.close(e.u, id, in, now)
	if err != nil {
		e.t.Fatalf("kết ca: %v", err)
	}
	return c
}

func (e *posEnv) current(u identity.AuthUser) (s *pos.Shift) {
	e.t.Helper()
	if err := e.as(u, func(tx pgx.Tx) (err error) {
		s, err = pos.CurrentShift(e.t.Context(), tx)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("đọc ca đang mở: %v", err)
	}
	return s
}

func (e *posEnv) summary(u identity.AuthUser, id uuid.UUID) (s pos.Summary, err error) {
	err = e.as(u, func(tx pgx.Tx) (err error) {
		s, err = pos.GetSummary(e.t.Context(), tx, id)
		return err //nolint:wrapcheck // test
	})
	return s, err
}

func (e *posEnv) list(u identity.AuthUser, f pos.ClosedFilter) (p pos.ClosedPage) {
	e.t.Helper()
	if f.Limit == 0 {
		f.Limit = 50
	}
	if err := e.as(u, func(tx pgx.Tx) (err error) {
		p, err = pos.ListClosed(e.t.Context(), tx, f)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("liệt kê ca đã kết: %v", err)
	}
	return p
}

func wantErr(t *testing.T, name string, err, want error) {
	t.Helper()
	if !errors.Is(err, want) {
		t.Errorf("%s: lỗi %v, muốn %v", name, err, want)
	}
}

// Tiền mặt cuối ca = tiền đầu ca + tiền mặt bán − trả hàng tiền mặt − chi phí; chuyển khoản không tính.
func TestTotals_ClosingCash(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		t       pos.Totals
		opening int64
		want    int64
	}{
		"ca trống": {pos.Totals{}, 500_000, 500_000},
		"đủ khoản": {
			pos.Totals{SaleCount: 3, Revenue: 1_500_000, CashSales: 900_000, BankSales: 600_000, CashRefunds: 200_000, BankRefunds: 50_000, Expenses: 30_000},
			500_000, 1_170_000,
		},
		"chi quá tiền trong ca": {pos.Totals{Expenses: 700_000}, 500_000, -200_000},
	} {
		if got := c.t.ClosingCash(c.opening); got != c.want {
			t.Errorf("%s: %d, muốn %d", name, got, c.want)
		}
	}
}

// Ca cũ đi từ 00:00 giờ Việt Nam (17:00 UTC hôm trước), không theo ngày UTC.
func TestShift_StaleAtMidnightVN(t *testing.T) {
	t.Parallel()
	midnight := time.Date(2026, 12, 29, 17, 0, 0, 0, time.UTC) // 00:00 30/12 giờ Việt Nam
	for name, c := range map[string]struct {
		opened, now time.Time
		want        bool
	}{
		"mở 23:59, còn 23:59":           {midnight.Add(-time.Minute), midnight.Add(-time.Second), false},
		"mở 23:59, vừa sang ngày":       {midnight.Add(-time.Minute), midnight, true},
		"mở đúng 00:00, cùng ngày":      {midnight, midnight.Add(23 * time.Hour), false},
		"mở 06:00, 08:00 đổi ngày UTC":  {midnight.Add(6 * time.Hour), midnight.Add(8 * time.Hour), false},
		"mở 08:00, 00:00 hôm sau":       {midnight.Add(8 * time.Hour), midnight.Add(24 * time.Hour), true},
		"giờ máy ở múi khác, cùng ngày": {midnight, midnight.Add(time.Hour).In(time.FixedZone("X", -9*3600)), false},
	} {
		if got := (pos.Shift{OpenedAt: c.opened}).Stale(c.now); got != c.want {
			t.Errorf("%s: %v, muốn %v", name, got, c.want)
		}
	}
}

// Mở ca trả tên người mở; đang có ca mở thì lần hai bị từ chối; kết xong mở được ca mới; tiền đầu ca âm bị từ chối.
func TestOpen_SecondRefused(t *testing.T) {
	t.Parallel()
	e := newPosEnv(t)
	if s := e.current(e.u); s != nil {
		t.Fatalf("chưa mở ca mà có %+v", s)
	}
	_, err := e.open(e.u, -1, openedAt)
	wantErr(t, "tiền đầu ca âm", err, pos.ErrInvalidInput)
	s := e.mustOpen(e.u, 500_000, openedAt)
	if s.OpenedByName != "thungan@elimaz.test" || s.OpeningCash != 500_000 || !s.OpenedAt.Equal(openedAt) {
		t.Errorf("ca vừa mở: %+v", s)
	}
	_, err = e.open(e.u, 0, openedAt.Add(time.Hour))
	wantErr(t, "mở lần hai", err, pos.ErrShiftAlreadyOpen)
	if got := e.current(e.u); got == nil || got.ID != s.ID {
		t.Errorf("ca đang mở: %+v, muốn %s", got, s.ID)
	}
	e.mustClose(s.ID, pos.CloseInput{CountedCash: 500_000, ExpectedCash: 500_000}, openedAt.Add(2*time.Hour))
	if got := e.current(e.u); got != nil {
		t.Errorf("kết ca rồi vẫn còn ca mở: %+v", got)
	}
	e.mustOpen(e.u, 0, openedAt.Add(3*time.Hour))
}

// Hai máy cùng mở: một bên được, bên kia ErrShiftAlreadyOpen, một ca trong database.
func TestOpen_Parallel(t *testing.T) {
	t.Parallel()
	e := newPosEnv(t)
	results := make(chan error, 2)
	for range cap(results) {
		go func() {
			_, err := e.open(e.u, 100_000, openedAt)
			results <- err
		}()
	}
	opened, refused := 0, 0
	for range cap(results) {
		switch err := <-results; {
		case err == nil:
			opened++
		case errors.Is(err, pos.ErrShiftAlreadyOpen):
			refused++
		default:
			t.Errorf("mở song song: %v", err)
		}
	}
	if opened != 1 || refused != 1 {
		t.Fatalf("mở song song: %d được, %d bị từ chối; muốn 1, 1", opened, refused)
	}
	if n := e.staff.CountIn(t, e.u.TenantID, "SELECT count(*) FROM pos.shifts"); n != 1 {
		t.Errorf("%d ca, muốn 1", n)
	}
}

// Chi phí cộng vào số của ca, kể cả ca mở hôm trước; ca đã kết không nhận thêm; số tiền, lý do sai bị từ chối.
func TestExpense_ClosedShift(t *testing.T) {
	t.Parallel()
	e := newPosEnv(t)
	s := e.mustOpen(e.u, 500_000, openedAt.AddDate(0, 0, -1))
	x, err := e.spend(e.u, s.ID, 30_000, "  Mua túi ")
	if err != nil || x.Amount != 30_000 || x.Reason != "Mua túi" || x.ByName != "thungan@elimaz.test" {
		t.Fatalf("chi phí của ca hôm trước: %+v, %v", x, err)
	}
	e.mustSpend(s.ID, 20_000)
	got, err := e.summary(e.u, s.ID)
	if err != nil || got.Totals != (pos.Totals{Expenses: 50_000}) || len(got.Expenses) != 2 || got.Shift.ID != s.ID {
		t.Fatalf("số của ca: %+v, %v", got, err)
	}
	_, err = e.spend(e.u, s.ID, 0, "Mua túi")
	wantErr(t, "chi phí 0đ", err, pos.ErrInvalidInput)
	_, err = e.spend(e.u, s.ID, 1_000, "  ")
	wantErr(t, "thiếu lý do", err, pos.ErrInvalidInput)
	_, err = e.spend(e.u, uuid.New(), 1_000, "Mua túi")
	wantErr(t, "ca lạ", err, pos.ErrShiftNotFound)
	e.mustClose(s.ID, pos.CloseInput{CountedCash: 450_000, ExpectedCash: 450_000}, openedAt)
	_, err = e.spend(e.u, s.ID, 1_000, "Mua túi")
	wantErr(t, "ca đã kết", err, pos.ErrShiftClosed)
	_, err = e.summary(e.u, s.ID)
	wantErr(t, "số của ca đã kết", err, pos.ErrShiftNotFound)
	if n := e.staff.CountIn(t, e.u.TenantID, "SELECT count(*) FROM pos.shift_expenses"); n != 2 {
		t.Errorf("%d khoản chi, muốn 2", n)
	}
}

// Có chi phí mới sau khi màn hình đọc số → ErrShiftChanged, ca vẫn mở; gửi số mới thì kết được, số chép vào ca.
func TestClose_Changed(t *testing.T) {
	t.Parallel()
	e := newPosEnv(t)
	s := e.mustOpen(e.u, 500_000, openedAt)
	e.mustSpend(s.ID, 30_000)
	_, err := e.close(e.u, s.ID, pos.CloseInput{CountedCash: 500_000, ExpectedCash: 500_000, Note: "Đủ"}, openedAt.Add(time.Hour))
	wantErr(t, "số cũ", err, pos.ErrShiftChanged)
	if e.current(e.u) == nil {
		t.Fatal("kết ca bị từ chối mà ca không còn mở")
	}
	c := e.mustClose(s.ID, pos.CloseInput{CountedCash: 470_000, ExpectedCash: 470_000}, openedAt.Add(time.Hour+time.Nanosecond))
	if c.Shift != s || c.CountedCash != 470_000 || c.Note != "" || c.Totals != (pos.Totals{Expenses: 30_000}) {
		t.Errorf("ca vừa kết: %+v", c)
	}
	if p := e.list(e.u, pos.ClosedFilter{}); len(p.Items) != 1 || !reflect.DeepEqual(utc(p.Items[0]), utc(c)) {
		t.Errorf("ca trong lịch sử %+v khác câu trả lời lúc kết %+v", p.Items, c)
	}
	_, err = e.close(e.u, s.ID, pos.CloseInput{CountedCash: 470_000, ExpectedCash: 470_000}, openedAt.Add(2*time.Hour))
	wantErr(t, "kết lần hai", err, pos.ErrShiftClosed)
	_, err = e.close(e.u, uuid.New(), pos.CloseInput{}, openedAt)
	wantErr(t, "ca lạ", err, pos.ErrShiftNotFound)
}

// utc đưa giờ của ca về UTC để so.
func utc(c pos.ClosedShift) pos.ClosedShift {
	c.Shift.OpenedAt, c.ClosedAt = c.Shift.OpenedAt.UTC(), c.ClosedAt.UTC()
	return c
}

// Tiền lệch, thừa hay thiếu, phải có ghi chú; khoảng trắng không tính là ghi chú.
func TestClose_NoteRequired(t *testing.T) {
	t.Parallel()
	e := newPosEnv(t)
	s := e.mustOpen(e.u, 500_000, openedAt)
	for _, in := range []pos.CloseInput{
		{CountedCash: 490_000, ExpectedCash: 500_000},
		{CountedCash: 510_000, ExpectedCash: 500_000, Note: "  "},
	} {
		_, err := e.close(e.u, s.ID, in, openedAt)
		wantErr(t, "lệch thiếu ghi chú", err, pos.ErrNoteRequired)
	}
	_, err := e.close(e.u, s.ID, pos.CloseInput{CountedCash: -1, ExpectedCash: 500_000, Note: "Âm"}, openedAt)
	wantErr(t, "tiền đếm âm", err, pos.ErrInvalidInput)
	c := e.mustClose(s.ID, pos.CloseInput{CountedCash: 490_000, ExpectedCash: 500_000, Note: " Thối nhầm "}, openedAt)
	if c.Note != "Thối nhầm" {
		t.Errorf("ghi chú %q", c.Note)
	}
	if p := e.list(e.u, pos.ClosedFilter{}); p.Variance != -10_000 {
		t.Errorf("chênh lệch %d, muốn -10000", p.Variance)
	}
}

// Kết ca đúng lúc máy khác ghi chi phí: hoặc chi phí vào trước và kết ca bị từ chối, hoặc ca kết trước và chi phí bị từ
// chối; không có chi phí nào nằm trong ca đã kết mà thiếu trong số kết ca.
func TestClose_RaceWithExpense(t *testing.T) {
	t.Parallel()
	e := newPosEnv(t)
	for i := range 10 {
		s := e.mustOpen(e.u, 500_000, openedAt)
		var spendErr, closeErr error
		var wg sync.WaitGroup
		wg.Go(func() { _, spendErr = e.spend(e.u, s.ID, 10_000, "Mua túi") })
		wg.Go(func() {
			_, closeErr = e.close(e.u, s.ID, pos.CloseInput{CountedCash: 500_000, ExpectedCash: 500_000}, openedAt)
		})
		wg.Wait()
		switch {
		case spendErr == nil && errors.Is(closeErr, pos.ErrShiftChanged):
			e.mustClose(s.ID, pos.CloseInput{CountedCash: 490_000, ExpectedCash: 490_000}, openedAt)
		case closeErr == nil && errors.Is(spendErr, pos.ErrShiftClosed):
		default:
			t.Fatalf("lần %d: chi phí %v, kết ca %v", i, spendErr, closeErr)
		}
	}
	if n := e.staff.CountIn(t, e.u.TenantID, `SELECT count(*) FROM pos.shifts s WHERE s.expenses IS DISTINCT FROM
		(SELECT coalesce(sum(x.amount), 0) FROM pos.shift_expenses x WHERE x.shift_id = s.id)`); n != 0 {
		t.Errorf("%d ca có số chi phí lúc kết khác các khoản chi", n)
	}
}

// Cửa hàng khác không thấy, không ghi được vào ca của cửa hàng này, và mở ca riêng được.
func TestShifts_OtherTenantHidden(t *testing.T) {
	t.Parallel()
	e := newPosEnv(t)
	s := e.mustOpen(e.u, 500_000, openedAt)
	if got := e.current(e.other); got != nil {
		t.Errorf("shop khác thấy ca đang mở: %+v", got)
	}
	_, err := e.summary(e.other, s.ID)
	wantErr(t, "đọc số của ca", err, pos.ErrShiftNotFound)
	_, err = e.spend(e.other, s.ID, 1_000, "Mua túi")
	wantErr(t, "ghi chi phí", err, pos.ErrShiftNotFound)
	_, err = e.close(e.other, s.ID, pos.CloseInput{CountedCash: 500_000, ExpectedCash: 500_000}, openedAt)
	wantErr(t, "kết ca", err, pos.ErrShiftNotFound)
	e.mustOpen(e.other, 0, openedAt)
	e.mustClose(s.ID, pos.CloseInput{CountedCash: 500_000, ExpectedCash: 500_000}, openedAt)
	if p := e.list(e.other, pos.ClosedFilter{}); len(p.Items) != 0 || p.ShiftCount != 0 {
		t.Errorf("shop khác thấy ca đã kết: %+v", p)
	}
}

// Chưa có ca nào đã kết (kể cả khi đang có ca mở): trang rỗng, mọi tổng bằng 0.
func TestListClosed_SummaryEmpty(t *testing.T) {
	t.Parallel()
	e := newPosEnv(t)
	e.mustOpen(e.u, 500_000, openedAt)
	p := e.list(e.u, pos.ClosedFilter{From: &openedAt, To: &openedAt})
	if p.Items == nil || !reflect.DeepEqual(p, pos.ClosedPage{Items: p.Items}) || len(p.Items) != 0 {
		t.Errorf("trang rỗng: %+v", p)
	}
}

// Lọc theo ngày kết ca giờ Việt Nam, tính cả hai đầu; tổng tính trên mọi ca khớp dù trang chỉ có một ca; con trỏ đi hết các
// ca, không lặp.
func TestListClosed_DaysAndPages(t *testing.T) {
	t.Parallel()
	e := newPosEnv(t)
	midnight := time.Date(2026, 12, 29, 17, 0, 0, 0, time.UTC) // 00:00 30/12 giờ Việt Nam
	var ids []uuid.UUID
	for _, at := range []time.Time{midnight.Add(-time.Second), midnight, midnight.Add(24*time.Hour - time.Second), midnight.Add(24 * time.Hour)} {
		s := e.mustOpen(e.u, 100_000, at.Add(-time.Hour))
		e.mustSpend(s.ID, 10_000)
		e.mustClose(s.ID, pos.CloseInput{CountedCash: 91_000, ExpectedCash: 90_000, Note: "Thừa"}, at)
		ids = append(ids, s.ID)
	}
	day := time.Date(2026, 12, 30, 0, 0, 0, 0, time.UTC)
	f := pos.ClosedFilter{From: &day, To: &day, Limit: 1}
	var got []uuid.UUID
	for range 3 {
		p := e.list(e.u, f)
		if p.ShiftCount != 2 || p.Totals != (pos.Totals{Expenses: 20_000}) || p.Variance != 2_000 {
			t.Errorf("tổng của ngày 30/12: %+v", p)
		}
		for _, c := range p.Items {
			got = append(got, c.Shift.ID)
		}
		if f.After = p.Next; f.After == nil {
			break
		}
	}
	if want := []uuid.UUID{ids[2], ids[1]}; !reflect.DeepEqual(got, want) {
		t.Errorf("ca của ngày 30/12: %v, muốn %v", got, want)
	}
	if p := e.list(e.u, pos.ClosedFilter{From: &day}); p.ShiftCount != 3 {
		t.Errorf("từ 30/12 có %d ca, muốn 3", p.ShiftCount)
	}
	if p := e.list(e.u, pos.ClosedFilter{To: &day}); p.ShiftCount != 3 {
		t.Errorf("tới 30/12 có %d ca, muốn 3", p.ShiftCount)
	}
}
