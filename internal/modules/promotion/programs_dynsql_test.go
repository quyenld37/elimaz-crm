package promotion_test

import (
	"cmp"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/textnorm"
	"elimaz.com.vn/crm/internal/testkit"
)

func ict(y int, m time.Month, d, h, minute int) time.Time {
	return time.Date(y, m, d, h, minute, 0, 0, time.FixedZone("ICT", 7*3600))
}

func (e *env) programs(f promotion.ProgramFilter) ([]promotion.Program, string) {
	e.t.Helper()
	var ps []promotion.Program
	var next string
	if err := e.app(func(tx pgx.Tx) (err error) {
		ps, next, err = promotion.ListPrograms(e.t.Context(), tx, f)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return ps, next
}

func (e *env) programCounts(now time.Time) promotion.ProgramCounts {
	e.t.Helper()
	var c promotion.ProgramCounts
	if err := e.app(func(tx pgx.Tx) (err error) {
		c, err = promotion.CountPrograms(e.t.Context(), tx, now)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return c
}

func (e *env) program(kind string, id uuid.UUID, now time.Time) promotion.ProgramDetail {
	e.t.Helper()
	var d promotion.ProgramDetail
	if err := e.app(func(tx pgx.Tx) (err error) {
		d, err = promotion.GetProgram(e.t.Context(), tx, kind, id, now)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return d
}

func programNames(ps []promotion.Program) []string {
	out := make([]string, 0, len(ps))
	for _, p := range ps {
		out = append(out, p.Name)
	}
	slices.Sort(out)
	return out
}

// newBatch tạo đợt name có các mã codes, mỗi mã dùng 2 lần, hạn [from, to).
func (e *env) newBatch(name string, from, to time.Time, codes ...string) promotion.Batch {
	e.t.Helper()
	tpl := template()
	tpl.Name, tpl.ValidFrom, tpl.ValidTo, tpl.MaxUses = name, from, to, ptr(int32(2))
	b, err := e.batch(promotion.BatchInput{Name: name, Codes: codes, Template: tpl})
	if err != nil {
		e.t.Fatal(err)
	}
	return b
}

func (e *env) newCoupon(name, code string, from, to time.Time, status string) promotion.Coupon {
	e.t.Helper()
	in := sale10(code)
	in.Name, in.ValidFrom, in.ValidTo, in.Status = name, from, to, status
	c, err := e.create(in)
	if err != nil {
		e.t.Fatal(err)
	}
	return c
}

func (e *env) spend(used int, codes ...string) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.tenant, `UPDATE promotion.coupons SET used_count = $1 WHERE code::text = ANY ($2::text[])`, used, codes)
}

// Bốn tab, đối theo dòng thật của Nhanh 25/12: hết hạn hôm nay lúc 23:59 vẫn đang chạy, sang 0 giờ là ngừng; đang tắt
// thì ở "Chưa kích hoạt" dù hết hạn; đợt chỉ ngừng khi mọi mã hết lượt. Số đếm khớp số dòng của từng tab.
func TestPrograms_States(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	now := ict(2026, 12, 25, 23, 59)
	midnight := ict(2026, 12, 26, 0, 0)
	start, later := ict(2026, 12, 1, 0, 0), ict(2027, 1, 31, 0, 0)
	on, off := promotion.StatusActive, promotion.StatusDisabled

	e.newCoupon("mã chạy", "CHAY", start, later, on)
	e.newCoupon("mã hết hạn hôm nay", "HOMNAY", start, midnight, on)
	e.newCoupon("mã sắp", "SAP", midnight, later, on)
	e.newCoupon("mã tắt", "TAT", start, later, off)
	e.newCoupon("mã tắt và hết hạn", "TATHET", start, ict(2026, 12, 20, 0, 0), off)
	e.newCoupon("mã tắt chưa tới ngày", "TATSAP", midnight, later, off)
	e.newCoupon("mã hết hạn", "HETHAN", start, now, on)
	e.stateCoupon(start, later, ptr(int32(3)), 3, on) // tên "Mã tình trạng"
	e.newBatch("đợt chạy", start, later, "DC-1", "DC-2")
	e.newBatch("đợt hết lượt một phần", start, later, "DP-1", "DP-2")
	e.spend(2, "DP-1")
	e.spend(1, "DP-2")
	e.newBatch("đợt hết lượt", start, later, "DH-1", "DH-2")
	e.spend(2, "DH-1", "DH-2")
	e.newBatch("đợt sắp", midnight, later, "DS-1")
	e.newBatch("đợt hết hạn", start, now, "DX-1")
	offBatch := e.newBatch("đợt tắt và hết hạn", start, now, "DT-1")
	if _, err := e.updateBatch(offBatch.ID, 1, promotion.BatchPatch{Status: ptr(off)}); err != nil {
		t.Fatal(err)
	}

	want := map[string][]string{
		promotion.CouponStateRunning:  {"mã chạy", "mã hết hạn hôm nay", "đợt chạy", "đợt hết lượt một phần"},
		promotion.CouponStateUpcoming: {"mã sắp", "đợt sắp"},
		promotion.CouponStateDisabled: {"mã tắt", "mã tắt và hết hạn", "mã tắt chưa tới ngày", "đợt tắt và hết hạn"},
		promotion.CouponStateEnded:    {"mã hết hạn", "Mã tình trạng", "đợt hết lượt", "đợt hết hạn"},
	}
	for state, names := range want {
		slices.Sort(names)
		ps, _ := e.programs(promotion.ProgramFilter{State: state, Now: now, Limit: 50})
		if got := programNames(ps); !slices.Equal(got, names) {
			t.Errorf("%s: %v, muốn %v", state, got, names)
		}
		for _, p := range ps {
			if p.State != state {
				t.Errorf("%s mang state %s, muốn %s", p.Name, p.State, state)
			}
		}
	}
	if got := e.programCounts(now); got != (promotion.ProgramCounts{All: 14, Running: 4, Upcoming: 2, Disabled: 4, Ended: 4}) {
		t.Errorf("số đếm: %+v", got)
	}
	// Sang 0 giờ: mã hết hạn hôm nay ngừng, mã và đợt bắt đầu lúc 0 giờ chạy.
	if got := e.programCounts(midnight); got != (promotion.ProgramCounts{All: 14, Running: 5, Disabled: 4, Ended: 5}) {
		t.Errorf("số đếm lúc 0 giờ: %+v", got)
	}
	if err := e.app(func(tx pgx.Tx) error {
		_, _, err := promotion.ListPrograms(t.Context(), tx, promotion.ProgramFilter{State: "nearly_used_up", Now: now})
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, promotion.ErrInvalidInput) {
		t.Errorf("tab lạ: %v", err)
	}
}

// Số đếm từng tab bằng đúng số dòng của danh sách cùng tab; mã trong đợt không thành dòng riêng; tenant khác thấy 0.
func TestPrograms_CountMatchesList(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	now := ict(2026, 12, 25, 10, 0)
	if got := e.programCounts(now); got != (promotion.ProgramCounts{}) {
		t.Fatalf("chưa có gì: %+v", got)
	}
	for i := range 12 {
		from, to := now.AddDate(0, 0, i%4*5-10), now.AddDate(0, 0, i%4*5-3)
		status := promotion.StatusActive
		if i%5 == 0 {
			status = promotion.StatusDisabled
		}
		e.newCoupon(fmt.Sprintf("mã %d", i), fmt.Sprintf("DEM-%02d", i), from, to, status)
		e.newBatch(fmt.Sprintf("đợt %d", i), from, to, fmt.Sprintf("DOT-%02d-A", i), fmt.Sprintf("DOT-%02d-B", i))
	}
	c := e.programCounts(now)
	for state, n := range map[string]int{
		"": c.All, promotion.CouponStateRunning: c.Running, promotion.CouponStateUpcoming: c.Upcoming,
		promotion.CouponStateDisabled: c.Disabled, promotion.CouponStateEnded: c.Ended,
	} {
		if ps, next := e.programs(promotion.ProgramFilter{State: state, Now: now, Limit: 100}); len(ps) != n || next != "" || n == 0 {
			t.Errorf("tab %q: %d dòng, số đếm %d", state, len(ps), n)
		}
	}
	if c.All != 24 || c.Running+c.Upcoming+c.Disabled+c.Ended != c.All {
		t.Errorf("tổng: %+v", c)
	}
	other := e.staff.Tenant(t, "B")
	e.staff.Exec(t, other, func(tx pgx.Tx) error {
		oc, err := promotion.CountPrograms(t.Context(), tx, now)
		if err == nil && oc != (promotion.ProgramCounts{}) {
			t.Errorf("tenant B: %+v", oc)
		}
		return err //nolint:wrapcheck // test
	})
}

// 45 dòng lẫn mã lẻ và đợt, 5 dòng tạo cùng một lúc nằm vắt qua ranh giới trang: trang 20 không sót, không lặp, mới nhất
// trước.
func TestPrograms_Paging(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	now := ict(2026, 12, 25, 10, 0)
	from, to := now.AddDate(0, 0, -5), now.AddDate(0, 0, 5)
	for i := range 45 {
		at := now.Add(-time.Duration(i) * time.Minute)
		if i >= 18 && i < 23 {
			at = now.Add(-18 * time.Minute)
		}
		if i%2 == 0 {
			c := e.newCoupon(fmt.Sprintf("dòng %02d", i), fmt.Sprintf("TR-%02d", i), from, to, promotion.StatusActive)
			e.staff.ExecSQL(t, e.tenant, `UPDATE promotion.coupons SET created_at = $2 WHERE id = $1`, c.ID, at)
			continue
		}
		b := e.newBatch(fmt.Sprintf("dòng %02d", i), from, to, fmt.Sprintf("TR-%02d", i))
		e.staff.ExecSQL(t, e.tenant, `UPDATE promotion.coupon_batches SET created_at = $2 WHERE id = $1`, b.ID, at)
	}
	var all []promotion.Program
	f := promotion.ProgramFilter{Now: now, Limit: 20}
	var sizes []int
	for {
		ps, next := e.programs(f)
		all, sizes = append(all, ps...), append(sizes, len(ps))
		if next == "" || len(sizes) > 3 {
			break
		}
		f.Cursor = next
	}
	if !slices.Equal(sizes, []int{20, 20, 5}) {
		t.Fatalf("cỡ trang: %v", sizes)
	}
	seen := map[uuid.UUID]bool{}
	for _, p := range all {
		seen[p.ID] = true
	}
	if len(seen) != 45 {
		t.Errorf("%d dòng khác nhau, muốn 45", len(seen))
	}
	if !slices.IsSortedFunc(all, func(a, b promotion.Program) int {
		return cmp.Or(b.CreatedAt.Compare(a.CreatedAt), cmp.Compare(b.ID.String(), a.ID.String()))
	}) {
		t.Error("không theo thứ tự mới nhất trước")
	}
	for _, cursor := range []string{"x", "12", "12.khong-phai-uuid", ".", "a." + uuid.NewString()} {
		if err := e.app(func(tx pgx.Tx) error {
			_, _, err := promotion.ListPrograms(t.Context(), tx, promotion.ProgramFilter{Now: now, Cursor: cursor})
			return err //nolint:wrapcheck // test
		}); !errors.Is(err, promotion.ErrInvalidInput) {
			t.Errorf("con trỏ %q: %v", cursor, err)
		}
	}
}

// Tên tìm không dấu, không phải mẫu LIKE; mã: đầu mã lẻ, đầu mã trong đợt, tiền tố đợt hoặc đúng ID; ngày: chương
// trình có hiệu lực lúc nào đó trong ngày.
func TestPrograms_Filters(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	now := ict(2026, 12, 25, 10, 0)
	one := e.newCoupon("Đầm  dạ hội 50%", "DAMDAHOI", ict(2026, 12, 1, 0, 0), ict(2026, 12, 11, 0, 0), promotion.StatusActive)
	two := e.newBatch("Áo khoác", ict(2026, 12, 10, 0, 0), ict(2026, 12, 21, 0, 0), "AOK-01", "ZED-02")
	tpl := template()
	tpl.ValidFrom, tpl.ValidTo = ict(2026, 12, 20, 0, 0), ict(2027, 1, 1, 0, 0)
	if _, err := e.batch(promotion.BatchInput{Name: "Tết", Prefix: "TET", Quantity: 3, Template: tpl}); err != nil {
		t.Fatal(err)
	}
	day := func(d int) (from, to *time.Time) { return ptr(ict(2026, 12, d, 0, 0)), ptr(ict(2026, 12, d+1, 0, 0)) }
	from10, to10 := day(10)
	from11, to11 := day(11)
	from20, to20 := day(20)
	for name, c := range map[string]struct {
		f    promotion.ProgramFilter
		want []string
	}{
		"không dấu":            {promotion.ProgramFilter{Q: "dam DA hoi"}, []string{one.Name}},
		"có dấu":               {promotion.ProgramFilter{Q: "áo KHOÁC"}, []string{two.Name}},
		"ký tự mẫu":            {promotion.ProgramFilter{Q: "5%0"}, []string{}},
		"phần trăm trong tên":  {promotion.ProgramFilter{Q: "50%"}, []string{one.Name}},
		"đầu mã lẻ":            {promotion.ProgramFilter{Code: "damda"}, []string{one.Name}},
		"giữa mã thì không":    {promotion.ProgramFilter{Code: "DAHOI"}, []string{}},
		"mã trong đợt":         {promotion.ProgramFilter{Code: "zed-02"}, []string{two.Name}},
		"tiền tố đợt":          {promotion.ProgramFilter{Code: "TET"}, []string{"Tết"}},
		"id đợt":               {promotion.ProgramFilter{Code: two.ID.String()}, []string{two.Name}},
		"ngày cuối của mã":     {promotion.ProgramFilter{ActiveFrom: from10, ActiveTo: to10}, []string{one.Name, two.Name}},
		"ngày sau khi hết hạn": {promotion.ProgramFilter{ActiveFrom: from11, ActiveTo: to11}, []string{two.Name}},
		"hai đợt giao nhau":    {promotion.ProgramFilter{ActiveFrom: from20, ActiveTo: to20}, []string{two.Name, "Tết"}},
		"tên và mã cùng lúc":   {promotion.ProgramFilter{Q: "tet", Code: "AOK"}, []string{}},
	} {
		c.f.Now = now
		slices.Sort(c.want)
		ps, _ := e.programs(c.f)
		if got := programNames(ps); !slices.Equal(got, c.want) {
			t.Errorf("%s: %v, muốn %v", name, got, c.want)
		}
	}
	// Bỏ dấu trong SQL giống textnorm.Fold với mọi chữ có dấu.
	letters := "àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ ÀÁẢÃẠĂÂÈÊÌÒÔƠÙƯỲĐ"
	e.newCoupon(letters, "CHUCAI", now, now.AddDate(0, 0, 1), promotion.StatusActive)
	if ps, _ := e.programs(promotion.ProgramFilter{Now: now, Q: textnorm.Fold(letters)}); len(ps) != 1 {
		t.Errorf("bỏ dấu khác textnorm.Fold: %v", programNames(ps))
	}
}

// Đợt của website hiện trong danh sách kèm purpose; các số của đợt cộng trên mọi mã.
func TestPrograms_WebBatchShown(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b, err := e.ensure(birthdayInput("SN 12/2026", 4))
	if err != nil {
		t.Fatal(err)
	}
	now := template().ValidFrom.Add(24 * time.Hour)
	if _, _, err := e.markGiven(b.codes[0], now); err != nil {
		t.Fatal(err)
	}
	e.spend(1, b.codes[0])
	ps, _ := e.programs(promotion.ProgramFilter{Now: now})
	if len(ps) != 1 {
		t.Fatalf("%d dòng", len(ps))
	}
	p := ps[0]
	if p.Kind != promotion.ProgramBatch || p.Purpose != promotion.PurposeBirthday || p.Quantity != 4 || p.UsedCount != 1 ||
		p.GivenCount != 1 || p.Code != "" || *p.MaxUses != 1 || *p.RemainingUses() != 3 || p.CodeLength != len(b.codes[0]) {
		t.Errorf("đợt website: %+v", p)
	}
}

// Sắp hết lượt: đang chạy và còn dưới 10% tổng lượt của cả đợt; mã không giới hạn thì không bao giờ.
func TestPrograms_NearlyUsedUp(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	tpl := template()
	tpl.MaxUses = ptr(int32(10))
	b, err := e.batch(promotion.BatchInput{Name: "Đợt", Codes: []string{"SH-1", "SH-2"}, Template: tpl})
	if err != nil {
		t.Fatal(err)
	}
	now := midTerm()
	check := func(name string, want bool, remaining int64) {
		t.Helper()
		if d := e.program(promotion.ProgramBatch, b.ID, now); d.NearlyUsedUp() != want || *d.RemainingUses() != remaining {
			t.Errorf("%s: sắp hết %v còn %d", name, d.NearlyUsedUp(), *d.RemainingUses())
		}
	}
	e.spend(10, "SH-1")
	e.spend(8, "SH-2")
	check("còn đúng 10%", false, 2)
	e.spend(9, "SH-2")
	check("còn 5%", true, 1)
	e.spend(10, "SH-2")
	check("hết hẳn là ngừng, không phải sắp hết", false, 0)

	free := e.stateCoupon(now.Add(-time.Hour), now.Add(time.Hour), nil, 900, promotion.StatusActive)
	if d := e.program(promotion.ProgramCoupon, e.couponID(free), now); d.NearlyUsedUp() || d.RemainingUses() != nil {
		t.Errorf("không giới hạn: %+v", d)
	}
}

// Chi tiết: khóa ô sau khi dùng kể cả khi lượt đã trả; đơn chỉ gồm lượt còn hiệu lực; nhầm loại hay id lạ → ErrNotFound.
func TestGetProgram(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("CT-1", "CT-2")
	now := midTerm()
	if d := e.program(promotion.ProgramBatch, b.ID, now); d.LockedAfterUse || len(d.Orders) != 0 {
		t.Fatalf("chưa dùng: %+v", d)
	}
	o1, o2 := e.mustUse("CT-1"), e.mustUse("CT-2")
	if d := e.program(promotion.ProgramBatch, b.ID, now); !d.LockedAfterUse || d.UsedCount != 2 || len(d.Orders) != 2 {
		t.Fatalf("sau hai đơn: %+v", d)
	}
	if ok, err := e.release(o1, "hủy đơn"); err != nil || !ok {
		t.Fatalf("trả lượt: %v %v", ok, err)
	}
	if d := e.program(promotion.ProgramBatch, b.ID, now); !d.LockedAfterUse || d.UsedCount != 1 ||
		!slices.Equal(d.Orders, []uuid.UUID{o2}) || *d.RemainingUses() != 3 {
		t.Fatalf("sau khi hủy một đơn: %+v", d)
	}
	id, _, order := e.redeemed(spec{})
	if d := e.program(promotion.ProgramCoupon, id, time.Now()); !d.LockedAfterUse || !slices.Equal(d.Orders, []uuid.UUID{order}) {
		t.Fatalf("mã lẻ: %+v", d)
	}
	for name, ref := range map[string]struct {
		kind string
		id   uuid.UUID
	}{
		"nhầm loại":        {promotion.ProgramCoupon, b.ID},
		"mã nằm trong đợt": {promotion.ProgramCoupon, e.couponID("CT-1")},
		"id lạ":            {promotion.ProgramBatch, uuid.New()},
	} {
		if err := e.app(func(tx pgx.Tx) error {
			_, err := promotion.GetProgram(t.Context(), tx, ref.kind, ref.id, now)
			return err //nolint:wrapcheck // test
		}); !errors.Is(err, promotion.ErrNotFound) {
			t.Errorf("%s: %v", name, err)
		}
	}
}

// Trạng thái từng mã: tắt → hết lượt → đã tặng → mới; bộ lọc codeState trả đúng các mã mang trạng thái đó.
func TestCodeState(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("TT-MOI", "TT-DUNGDO", "TT-HET", "TT-TANG", "TT-HETTANG", "TT-TATHET")
	e.spend(1, "TT-DUNGDO")
	e.spend(2, "TT-HET", "TT-HETTANG", "TT-TATHET")
	e.staff.ExecSQL(t, e.tenant, `UPDATE promotion.coupons SET given_at = now() WHERE code IN ('TT-TANG', 'TT-HETTANG', 'TT-TATHET')`)
	e.staff.ExecSQL(t, e.tenant, `UPDATE promotion.coupons SET status = 'disabled' WHERE code = 'TT-TATHET'`)
	total := 0
	for state, want := range map[string][]string{
		promotion.CodeNew:       {"TT-DUNGDO", "TT-MOI"},
		promotion.CodeUsed:      {"TT-HET", "TT-HETTANG"},
		promotion.CodeGiven:     {"TT-TANG"},
		promotion.CodeCancelled: {"TT-TATHET"},
	} {
		got, _ := e.listCodes(promotion.CouponFilter{BatchID: b.ID, CodeState: state})
		if !slices.Equal(sorted(got), want) {
			t.Errorf("%s: %v, muốn %v", state, got, want)
		}
		for _, code := range got {
			if s := e.get(e.couponID(code)).CodeState(); s != state {
				t.Errorf("%s: CodeState = %s, bộ lọc nói %s", code, s, state)
			}
		}
		total += len(got)
	}
	if total != 6 {
		t.Errorf("bốn trạng thái gồm %d mã, muốn 6", total)
	}
	if err := e.app(func(tx pgx.Tx) error {
		_, _, err := promotion.ListCoupons(t.Context(), tx, promotion.CouponFilter{CodeState: "lost"})
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, promotion.ErrInvalidInput) {
		t.Errorf("trạng thái lạ: %v", err)
	}
}

// Đợt thiếu hạn trong template (dữ liệu trước 0820) vẫn đọc được, không làm hỏng cả danh sách.
func TestPrograms_BatchWithoutTerms(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO promotion.coupon_batches (tenant_id, name, quantity, template, created_by)
		VALUES (current_setting('app.tenant_id')::uuid, 'Cũ', 1, '{}', $1)`, e.user)
	if ps, _ := e.programs(promotion.ProgramFilter{Now: time.Now()}); len(ps) != 1 || ps[0].State != promotion.CouponStateEnded {
		t.Errorf("đợt cũ: %+v", ps)
	}
}

// 200 đợt, 100.000 mã, 300 mã lẻ: danh sách và số đếm không quét cả bảng mã.
func TestPrograms_Plan(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	now := time.Now()
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO promotion.coupon_batches (tenant_id, name, code_prefix, quantity, template,
			created_by, valid_from, valid_to, created_at)
		SELECT current_setting('app.tenant_id')::uuid, 'Đợt ' || g, 'D' || g, 500,
		       '{"discount_kind":"fixed","value":10000,"max_uses":1}', $1, now() - interval '1 day', now() + interval '9 days',
		       now() - g * interval '1 hour'
		FROM generate_series(1, 200) AS g`, e.user)
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO promotion.coupons (tenant_id, code, batch_id, name, discount_kind, value, max_uses,
			used_count, valid_from, valid_to, created_by)
		SELECT b.tenant_id, b.code_prefix || '-' || g, b.id, b.name, 'fixed', 10000, 1, g % 2, b.valid_from, b.valid_to, b.created_by
		FROM promotion.coupon_batches AS b CROSS JOIN generate_series(1, 500) AS g`)
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO promotion.coupons (tenant_id, code, name, discount_kind, value, valid_from, valid_to,
			created_by, created_at)
		SELECT current_setting('app.tenant_id')::uuid, 'LE-' || g, 'Mã lẻ ' || g, 'fixed', 10000, now() - interval '1 day',
		       now() + interval '9 days', $1, now() - g * interval '1 hour'
		FROM generate_series(1, 300) AS g`, e.user)
	e.staff.ExecSQL(t, e.tenant, `ANALYZE promotion.coupons`)
	e.staff.ExecSQL(t, e.tenant, `ANALYZE promotion.coupon_batches`)
	if c := e.programCounts(now); c.All != 500 || c.Running != 500 {
		t.Fatalf("dữ liệu: %+v", c)
	}
	listSQL, listArgs, err := promotion.ProgramListSQL(promotion.ProgramFilter{Now: now, State: promotion.CouponStateRunning, Limit: 50})
	if err != nil {
		t.Fatal(err)
	}
	for name, q := range map[string]struct {
		sql  string
		args []any
	}{
		"danh sách": {listSQL, listArgs},
		"số đếm":    {promotion.ProgramCountSQL, []any{now}},
	} {
		scanned, ms, err := testkit.SeqScanTables(t.Context(), e.staff.App, e.tenant, []string{"coupons"}, q.sql, q.args...)
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("%s: %.0f ms", name, ms)
		if len(scanned) != 0 || ms > 1000 {
			t.Errorf("%s: quét bảng %v, %.0f ms", name, scanned, ms)
		}
	}
}
