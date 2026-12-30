package customer_test

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

const countLevelJobs = `SELECT count(*) FROM platform.jobs WHERE kind = 'task.' || $1`

// levels tạo hạng mặc định nếu chưa có rồi trả năm hạng của tenant.
func (e *statsEnv) levels() []customer.Level {
	e.t.Helper()
	var out []customer.Level
	e.app(func(tx pgx.Tx) (err error) {
		if err := customer.EnsureLevels(e.t.Context(), tx); err != nil {
			return err //nolint:wrapcheck // test
		}
		out, err = customer.ListLevels(e.t.Context(), tx)
		return err //nolint:wrapcheck // test
	})
	if len(out) != 5 {
		e.t.Fatalf("%d hạng, muốn 5", len(out))
	}
	return out
}

// expectLevel so tiền 12 tháng và hạng đang lưu của khách c (position 0: chưa có hạng), và hạng tính tươi lúc e.now.
func (e *statsEnv) expectLevel(label string, c uuid.UUID, spent int64, position int) {
	e.t.Helper()
	at := func(l *customer.Level) int {
		if l == nil {
			return 0
		}
		return l.Position
	}
	e.app(func(tx pgx.Tx) error {
		p, err := customer.Get(e.t.Context(), tx, c)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		fresh, err := customer.CurrentLevel(e.t.Context(), tx, c, e.now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if p.Standing.Spent12m != spent || at(p.Standing.Level) != position || at(fresh) != position {
			e.t.Errorf("%s: 12 tháng %d, hạng %d, tính tươi %d; muốn %d, hạng %d", label, p.Standing.Spent12m,
				at(p.Standing.Level), at(fresh), spent, position)
		}
		return nil
	})
}

func (e *statsEnv) updateLevel(id uuid.UUID, version int64, in customer.LevelInput) error {
	return e.try(func(tx pgx.Tx) error {
		return e.cw.UpdateLevel(e.t.Context(), tx, id, version, in, e.actor, e.now)
	})
}

// runLevels chạy một lô của lịch tính lại hạng lúc e.now, trả số khách đã duyệt.
func (e *statsEnv) runLevels(batch int) int {
	e.t.Helper()
	h := customer.LevelsHandlerForTest(e.cw, func() time.Time { return e.now }, batch)
	var out struct{ Processed int }
	e.app(func(tx pgx.Tx) error {
		raw, err := h.Handle(e.t.Context(), queue.Job{ID: uuid.New(), TenantID: &e.tenant, Payload: json.RawMessage(`{}`)}, tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		return json.Unmarshal(raw, &out) //nolint:wrapcheck // test
	})
	return out.Processed
}

func TestLevels_SeedOnce(t *testing.T) {
	t.Parallel()
	e := newStatsEnv(t)
	first := e.levels()
	name := "Thân thiết"
	if err := e.updateLevel(first[1].ID, first[1].Version, customer.LevelInput{Name: &name}); err != nil {
		t.Fatal(err)
	}
	again := e.levels()
	want := []customer.Level{
		{Name: "Phổ thông", MinSpent: 0, MultiplierPct: 100},
		{Name: name, MinSpent: 2_000_000, MultiplierPct: 150},
		{Name: "Vàng", MinSpent: 5_000_000, MultiplierPct: 200},
		{Name: "Kim cương", MinSpent: 10_000_000, MultiplierPct: 250},
		{Name: "Private", MinSpent: 20_000_000, MultiplierPct: 300},
	}
	for i, l := range again {
		if l.ID != first[i].ID || l.Position != i+1 || l.Name != want[i].Name || l.MinSpent != want[i].MinSpent ||
			l.MultiplierPct != want[i].MultiplierPct {
			t.Errorf("hạng %d: %+v", i+1, l)
		}
	}
	if n := e.staff.CountIn(t, e.tenant, countLevelJobs, customer.LevelsNightlySchedule); n != 0 {
		t.Errorf("chỉ đổi tên mà xếp %d lượt tính lại", n)
	}
}

// Mức tiền phải tăng dần (bằng nhau cũng không được) và hạng 1 luôn 0; sửa đúng thì tăng version, ghi audit, xếp tính lại.
func TestLevels_UpdateOrder(t *testing.T) {
	t.Parallel()
	e := newStatsEnv(t)
	ls := e.levels()
	money := func(n int64) customer.LevelInput { return customer.LevelInput{MinSpent: &n} }
	for name, c := range map[string]struct {
		at    int
		spent int64
	}{
		"hạng 1 khác 0": {0, 1}, "bằng hạng dưới": {2, 2_000_000}, "bằng hạng trên": {2, 10_000_000},
		"cao hơn hạng trên": {1, 6_000_000}, "hạng 2 bằng 0": {1, 0},
	} {
		if err := e.updateLevel(ls[c.at].ID, ls[c.at].Version, money(c.spent)); !errors.Is(err, customer.ErrLevelOrder) {
			t.Errorf("%s: %v", name, err)
		}
	}
	blank, low, high := "  ", 99, 1001
	for name, in := range map[string]customer.LevelInput{
		"tên rỗng": {Name: &blank}, "hệ số thấp": {MultiplierPct: &low}, "hệ số cao": {MultiplierPct: &high},
	} {
		if err := e.updateLevel(ls[1].ID, ls[1].Version, in); !errors.Is(err, customer.ErrInvalidInput) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if err := e.updateLevel(ls[2].ID, ls[2].Version, money(6_000_000)); err != nil {
		t.Fatal(err)
	}
	if l := e.levels()[2]; l.MinSpent != 6_000_000 || l.Version != ls[2].Version+1 || l.Name != "Vàng" {
		t.Errorf("sau khi sửa: %+v", l)
	}
	if n := e.staff.CountIn(t, e.tenant, countLevelJobs, customer.LevelsNightlySchedule); n != 1 {
		t.Errorf("%d lượt tính lại, muốn 1", n)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'customer_level.update'
		AND entity_id = $1`, ls[2].ID.String()); n != 1 {
		t.Errorf("%d dòng audit, muốn 1", n)
	}
}

func TestLevels_Conflict(t *testing.T) {
	t.Parallel()
	e := newStatsEnv(t)
	l := e.levels()[1]
	pct := 160
	in := customer.LevelInput{MultiplierPct: &pct}
	if err := e.updateLevel(l.ID, l.Version, in); err != nil {
		t.Fatal(err)
	}
	if err := e.updateLevel(l.ID, l.Version, in); !errors.Is(err, customer.ErrVersionConflict) {
		t.Errorf("version cũ: %v", err)
	}
	if err := e.updateLevel(uuid.New(), 1, in); !errors.Is(err, customer.ErrNotFound) {
		t.Errorf("hạng không có: %v", err)
	}
}

// Bấm tính lại hai lần khi lượt đầu chưa chạy: cùng một việc.
func TestLevels_RecalcOnce(t *testing.T) {
	t.Parallel()
	e := newStatsEnv(t)
	e.levels()
	var ids [2]uuid.UUID
	for i := range ids {
		e.app(func(tx pgx.Tx) (err error) {
			ids[i], err = e.cw.RecalcLevels(t.Context(), tx, e.tenant, e.now)
			return err //nolint:wrapcheck // test
		})
	}
	if ids[0] == uuid.Nil || ids[0] != ids[1] {
		t.Errorf("hai lần bấm: %v", ids)
	}
	running := func() (on bool) {
		e.app(func(tx pgx.Tx) (err error) {
			on, err = customer.LevelsRecalcRunning(t.Context(), tx, e.tenant)
			return err //nolint:wrapcheck // test
		})
		return on
	}
	if !running() {
		t.Error("đang chờ mà báo không chạy")
	}
	e.staff.ExecSQL(t, e.tenant, `UPDATE platform.jobs SET status = 'done', finished_at = now() WHERE id = $1`, ids[0])
	if running() {
		t.Error("xong rồi mà báo đang chạy")
	}
}

// Đơn giao 13 tháng trước không tính vào 12 tháng nhưng vẫn cho hạng 1; phí giao không tính; trả một món trừ đúng món đó;
// gộp hai hồ sơ thì cộng, hồ sơ con về 0.
func TestStats_Spent12m(t *testing.T) {
	t.Parallel()
	e := newStatsEnv(t)
	a, b := e.newCustomer("Khách A"), e.newCustomer("Khách B")
	e.expectLevel("chưa mua", a, 0, 0)
	e.delivered(a, 4_000_000)
	e.feed(false)
	e.expectLevel("đơn vừa giao, không tính phí giao", a, 4_000_000, 2)

	e.now = e.now.AddDate(0, 13, 0)
	o := e.delivered(a, 1_500_000, 700_000)
	e.feed(false)
	e.expectLevel("đơn 13 tháng trước rơi ra", a, 2_200_000, 2)
	e.customerReturn(o, 1)
	e.feed(false)
	e.expectLevel("trả một món", a, 1_500_000, 1)

	e.delivered(b, 3_500_000)
	e.feed(false)
	e.mergeAndFeed(a, b)
	e.expectLevel("sau gộp", a, 5_000_000, 3)
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM customer.customers
		WHERE id = $1 AND spent_12m = 0 AND level_id IS NULL`, b); n != 1 {
		t.Error("hồ sơ con còn tiền 12 tháng hay hạng")
	}
}

// Hãng giao một phần: món khách không nhận không tính, trước cả khi kho nhận lại.
func TestStats_Spent12mPartial(t *testing.T) {
	t.Parallel()
	e := newStatsEnv(t)
	a := e.newCustomer("Khách A")
	o := e.confirmed(a, 2_000_000, 3_000_000)
	e.deliverFirst(o)
	e.feed(false)
	e.expectLevel("giao 1 trong 2 món", a, 2_000_000, 2)
}

// deliverFirst: hãng giao dòng đầu của đơn o, dòng thứ hai thành phiếu chờ hoàn (trả lại phiếu).
func (e *statsEnv) deliverFirst(o order.Order) order.Return {
	e.t.Helper()
	s := e.attach(o)
	carrier := order.Actor{TenantID: e.tenant, Type: inventory.ActorCarrier}
	var rest order.Return
	e.app(func(tx pgx.Tx) error {
		if _, err := e.ow().MarkDeliveredPartial(e.t.Context(), tx, e.shop.Seller, o.ID, s,
			[]order.DeliveredLine{{OrderItemID: o.Items[0].ID, Qty: 1}}, carrier, e.now); err != nil {
			return err //nolint:wrapcheck // test
		}
		var err error
		rest, err = e.ow().CreatePartialReturn(e.t.Context(), tx, e.shop.Seller, o.ID, s,
			[]order.ReturnLineInput{{OrderItemID: o.Items[1].ID, Quantity: 1}}, e.oa, e.now)
		return err //nolint:wrapcheck // test
	})
	return rest
}

// Lên hạng ngay khi đơn giao thành công, thiếu 1đ thì chưa.
func TestStats_LevelUpOnDelivery(t *testing.T) {
	t.Parallel()
	e := newStatsEnv(t)
	a := e.newCustomer("Khách A")
	e.delivered(a, 1_999_999)
	e.feed(false)
	e.expectLevel("thiếu 1đ", a, 1_999_999, 1)
	e.app(func(tx pgx.Tx) error {
		p, err := customer.Get(t.Context(), tx, a)
		if err == nil && (p.Standing.ToNext == nil || *p.Standing.ToNext != 1) {
			t.Errorf("còn thiếu để lên hạng: %v", p.Standing.ToNext)
		}
		return err //nolint:wrapcheck // test
	})
	e.delivered(a, 18_000_001)
	e.feed(false)
	e.expectLevel("đủ hạng cao nhất", a, 20_000_000, 5)
	e.app(func(tx pgx.Tx) error {
		p, err := customer.Get(t.Context(), tx, a)
		if err == nil && p.Standing.ToNext != nil {
			t.Errorf("hạng cao nhất mà còn thiếu %d", *p.Standing.ToNext)
		}
		return err //nolint:wrapcheck // test
	})
}

// Đơn trôi khỏi 365 ngày: lịch đêm hạ hạng; chạy lại không đổi gì; lô đầy thì xếp lô kế. Khách đã mua mà chưa có hạng (có
// trước migration 0881) cũng được điền.
func TestLevelsNightly_Downgrade(t *testing.T) {
	t.Parallel()
	e := newStatsEnv(t)
	a, old := e.newCustomer("Khách A"), e.newCustomer("Khách cũ")
	e.delivered(a, 6_000_000)
	e.delivered(old, 2_500_000)
	e.feed(false)
	e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customers SET level_id = NULL, spent_12m = 0 WHERE id = $1`, old)
	day := e.now

	e.now = day.AddDate(0, 0, 365)
	if n := e.runLevels(1000); n != 2 {
		t.Errorf("lượt đầu duyệt %d khách, muốn 2", n)
	}
	e.expectLevel("đúng 365 ngày", a, 6_000_000, 3)
	e.expectLevel("khách cũ được điền", old, 2_500_000, 2)

	e.now = day.AddDate(0, 0, 366)
	if n := e.runLevels(1); n != 1 {
		t.Errorf("lô một khách duyệt %d", n)
	}
	if n := e.staff.CountIn(t, e.tenant, countLevelJobs+` AND payload ? 'after'`, customer.LevelsNightlySchedule); n != 1 {
		t.Errorf("%d việc nối tiếp, muốn 1", n)
	}
	e.runLevels(1000)
	e.expectLevel("quá 365 ngày", a, 0, 1)
	e.expectLevel("quá 365 ngày, khách cũ", old, 0, 1)
	if n := e.runLevels(1000); n != 0 {
		t.Errorf("chạy lại còn duyệt %d khách", n)
	}
}

func TestLevels_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newStatsEnv(t)
	mine := e.levels()
	a := e.newCustomer("Khách A")
	other := e.staff.Tenant(t, "B")
	err := tenancy.WithTenant(t.Context(), e.staff.App, other, func(tx pgx.Tx) error {
		if ls, err := customer.ListLevels(t.Context(), tx); err != nil || len(ls) != 0 {
			t.Errorf("tenant khác thấy %d hạng, lỗi %v", len(ls), err)
		}
		if _, err := customer.CurrentLevel(t.Context(), tx, a, e.now); !errors.Is(err, customer.ErrNotFound) {
			t.Errorf("hạng của khách tenant khác: %v", err)
		}
		name := "Lạ"
		return e.cw.UpdateLevel(t.Context(), tx, mine[1].ID, mine[1].Version, customer.LevelInput{Name: &name}, e.actor, e.now)
	})
	if !errors.Is(err, customer.ErrNotFound) {
		t.Errorf("sửa hạng của tenant khác: %v", err)
	}
}
