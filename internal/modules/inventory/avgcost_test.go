package inventory_test

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/testkit"
)

// AverageCosts (SP-2): chỉ biến thể đã có Giá vốn có khóa (0 đồng vẫn có khóa; NULL hay chưa có dòng thì không); danh
// sách rỗng → map rỗng; tenant khác không đọc được, kể cả qua view.
func TestAverageCosts(t *testing.T) {
	t.Parallel()
	staff := testkit.OpenStaff(t)
	a, b := newInvEnvOn(t, staff, "A"), newInvEnvOn(t, staff, "B")
	vs := a.variants(4) // có giá, 0 đồng, NULL, chưa có dòng
	if err := a.app(func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO inventory.variant_costs (tenant_id, variant_id, avg_cost)
			VALUES ($1, $2, 150000), ($1, $3, 0), ($1, $4, NULL)`, a.tenant, vs[0], vs[1], vs[2])
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	read := func(e *invEnv, ids []uuid.UUID) (map[uuid.UUID]int64, int) {
		t.Helper()
		var got map[uuid.UUID]int64
		var rows int
		if err := e.app(func(tx pgx.Tx) error {
			var err error
			if got, err = inventory.AverageCosts(t.Context(), tx, ids); err != nil {
				return err //nolint:wrapcheck // test
			}
			return tx.QueryRow(t.Context(), "SELECT count(*) FROM inventory.variant_costs_v").Scan(&rows)
		}); err != nil {
			t.Fatal(err)
		}
		return got, rows
	}
	if got, rows := read(a, vs); !maps.Equal(got, map[uuid.UUID]int64{vs[0]: 150000, vs[1]: 0}) || rows != 3 {
		t.Errorf("giá vốn = %v (view %d dòng), mong 150000 và 0 (view 3 dòng)", got, rows)
	}
	if got, _ := read(a, nil); len(got) != 0 {
		t.Errorf("danh sách rỗng: %v", got)
	}
	if got, rows := read(b, vs); len(got) != 0 || rows != 0 {
		t.Errorf("tenant B đọc được giá vốn của A: %v (view %d dòng)", got, rows)
	}
}

// Quyền và ràng buộc của inventory.variant_costs (0808): crm_app sửa được số nhưng không xóa, không đổi biến thể của
// dòng (42501); số âm bị CHECK chặn (23514); biến thể của tenant khác bị khóa ngoại ghép chặn (23503); ghi dòng mang
// tenant khác bị RLS chặn (42501).
func TestVariantCosts_Guards(t *testing.T) {
	t.Parallel()
	staff := testkit.OpenStaff(t)
	a, b := newInvEnvOn(t, staff, "A"), newInvEnvOn(t, staff, "B")
	v, other := a.variants(2), b.variants(1)[0]
	const insert = "INSERT INTO inventory.variant_costs (tenant_id, variant_id, avg_cost) VALUES ($1, $2, $3)"
	for _, c := range []struct {
		name, code, q string
		args          []any
	}{
		{"chèn", "", insert, []any{a.tenant, v[0], 100000}},
		{"sửa số", "", "UPDATE inventory.variant_costs SET avg_cost = 120000, updated_at = now() WHERE variant_id = $1", []any{v[0]}},
		{"xóa", "42501", "DELETE FROM inventory.variant_costs WHERE variant_id = $1", []any{v[0]}},
		{"đổi biến thể", "42501", "UPDATE inventory.variant_costs SET variant_id = $1", []any{v[1]}},
		{"số âm", "23514", insert, []any{a.tenant, v[1], -1}},
		{"biến thể của B", "23503", insert, []any{a.tenant, other, 1}},
		{"dòng của tenant B", "42501", insert, []any{b.tenant, other, 1}},
	} {
		err := a.app(func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), c.q, c.args...)
			return err //nolint:wrapcheck // test
		})
		if (c.code == "" && err != nil) || pgCode(err) != c.code {
			t.Errorf("%s: mong mã %q, có %v", c.name, c.code, err)
		}
	}
	if n := a.count("SELECT count(*) FROM inventory.variant_costs WHERE variant_id = $1 AND avg_cost = 120000", v[0]); n != 1 {
		t.Errorf("giá vốn sau khi sửa: %d dòng 120000, mong 1", n)
	}
}

const maxCost = 9007199254740991 // CHECK của variant_costs.avg_cost và giá nhập của dòng phiếu

// NextCost: tồn trước ≤ 0 hoặc chưa có Giá vốn → lấy giá phiếu; làm tròn tới đồng gần nhất, 0,5 thì lên; không tràn.
func TestNextCost(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name   string
		before int64
		cost   *int64
		qty    int32
		unit   int64
		want   int64
	}{
		{"tồn trước 0", 0, new(int64(100)), 5, 200, 200},
		{"tồn trước âm", -3, new(int64(100)), 5, 200, 200},
		{"tồn 5 chưa có giá vốn", 5, nil, 5, 200, 200},
		{"2 × 100 + 1 × 101: xuống", 2, new(int64(100)), 1, 101, 100},
		{"1 × 100 + 2 × 101: lên", 1, new(int64(100)), 2, 101, 101},
		{"đúng nửa đồng: lên", 1, new(int64(100)), 1, 101, 101},
		{"giá phiếu 0 đồng được tính", 10, new(int64(100)), 10, 0, 50},
		{"giá vốn 0 đồng khác chưa có", 10, new(int64(0)), 10, 100, 50},
		{"số lớn nhất", 1 << 40, new(int64(maxCost)), 1_000_000, maxCost, maxCost},
		{"tồn lớn, giá vốn lớn nhất, nhập 0 đồng", 1_000_000, new(int64(maxCost)), 1_000_000, 0, (maxCost + 1) / 2},
	} {
		if got := inventory.NextCost(c.before, c.cost, c.qty, c.unit); got != c.want {
			t.Errorf("%s: %d, mong %d", c.name, got, c.want)
		}
	}
}

// ReplayCost: chỉ dòng nhập có giá đổi Giá vốn, mọi dòng đổi tồn; chưa có dòng nào có giá → nil.
func TestReplayCost(t *testing.T) {
	t.Parallel()
	in := func(q int32, unit int64) inventory.CostEvent { return inventory.CostEvent{Qty: q, UnitCost: &unit} }
	move := func(q int32) inventory.CostEvent { return inventory.CostEvent{Qty: q} }
	for _, c := range []struct {
		name   string
		events []inventory.CostEvent
		want   *int64
	}{
		{"không có gì", nil, nil},
		{"chỉ dòng không giá", []inventory.CostEvent{move(5), move(-2)}, nil},
		{"ca Nhanh", []inventory.CostEvent{
			in(10, 100_000), in(10, 200_000), in(30, 300_000), move(-10), in(10, 500_000), move(-10),
		}, new(int64(292_000))},
		{"dòng không giá làm tồn tăng", []inventory.CostEvent{in(10, 100), move(10), in(20, 200)}, new(int64(150))},
		{"xuất hết rồi nhập", []inventory.CostEvent{in(10, 100), move(-10), in(1, 300)}, new(int64(300))},
	} {
		if got := inventory.ReplayCost(c.events); showCost(got) != showCost(c.want) {
			t.Errorf("%s: %s, mong %s", c.name, showCost(got), showCost(c.want))
		}
	}
}

func showCost(c *int64) string {
	if c == nil {
		return "trống"
	}
	return fmt.Sprint(*c)
}

func priced(v uuid.UUID, q int32, unit int64) inventory.DocumentLine {
	return inventory.DocumentLine{VariantID: v, Quantity: q, UnitCost: &unit}
}

// avgCost đọc Giá vốn của v bằng crm_app (nil: chưa có).
func (e *invEnv) avgCost(v uuid.UUID) *int64 {
	e.t.Helper()
	var out *int64
	if err := e.app(func(tx pgx.Tx) error {
		got, err := inventory.AverageCosts(e.t.Context(), tx, []uuid.UUID{v})
		if c, ok := got[v]; ok {
			out = &c
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return out
}

func (e *invEnv) wantCost(step string, v uuid.UUID, want *int64) {
	e.t.Helper()
	if got := e.avgCost(v); showCost(got) != showCost(want) {
		e.t.Fatalf("%s: Giá vốn %s, mong %s", step, showCost(got), showCost(want))
	}
}

// move lập và ghi sổ một phiếu loại kind ở kho wh; lỗi làm test dừng.
func (e *invEnv) move(kind string, wh uuid.UUID, lines ...inventory.DocumentLine) {
	e.t.Helper()
	if _, err := e.post(e.newDoc(inventory.DocumentInput{Kind: kind, WarehouseID: wh}, lines...), staffActor()); err != nil {
		e.t.Fatalf("ghi sổ phiếu %s: %v", kind, err)
	}
}

// wantReplay làm hỏng Giá vốn đang lưu của các mã rồi dựng lại từ sổ: phải về đúng số trước đó.
func (e *invEnv) wantReplay(vs ...uuid.UUID) {
	e.t.Helper()
	before := make([]*int64, len(vs))
	for i, v := range vs {
		before[i] = e.avgCost(v)
	}
	if err := e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
		if _, err := tx.Exec(ctx, "UPDATE inventory.variant_costs SET avg_cost = 7 WHERE variant_id = ANY ($1)", vs); err != nil {
			return err //nolint:wrapcheck // test
		}
		return w.RecomputeCosts(ctx, tx, vs)
	}); err != nil {
		e.t.Fatalf("dựng lại: %v", err)
	}
	for i, v := range vs {
		e.wantCost("dựng lại từ sổ", v, before[i])
	}
}

// Bảng đã thử trên Nhanh 24/12 (docs/plan/ky-thuat/kho-hang-may-chu.md, KHO-2): Giá nhập gõ tay không vào Giá vốn và
// không đổi theo phiếu; phiếu xuất không đổi Giá vốn.
func TestAverageCost_NhanhCase(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.variants(1)[0]
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE catalog.variants SET cost_price = 100000 WHERE id = $1", v)
		return err //nolint:wrapcheck // test
	})
	e.wantCost("chưa nhập kho", v, nil)
	for _, c := range []struct {
		step   string
		kind   string
		line   inventory.DocumentLine
		onHand int32
		want   int64
	}{
		{"nhập 10 giá 100.000", inventory.KindImport, priced(v, 10, 100_000), 10, 100_000},
		{"nhập 10 giá 200.000", inventory.KindImport, priced(v, 10, 200_000), 20, 150_000},
		{"nhập 30 giá 300.000", inventory.KindImport, priced(v, 30, 300_000), 50, 240_000},
		{"xuất 10", inventory.KindExport, line(v, 10), 40, 240_000},
		{"nhập 10 giá 500.000", inventory.KindImport, priced(v, 10, 500_000), 50, 292_000},
		{"xuất 10 lần hai", inventory.KindExport, line(v, 10), 40, 292_000},
	} {
		e.move(c.kind, e.warehouse, c.line)
		if got := e.balance(v).OnHand; got != c.onHand {
			t.Fatalf("%s: tồn %d, mong %d", c.step, got, c.onHand)
		}
		e.wantCost(c.step, v, &c.want)
		if n := e.count("SELECT cost_price::int FROM catalog.variants WHERE id = $1", v); n != 100_000 {
			t.Fatalf("%s: Giá nhập của sản phẩm %d, mong giữ 100000", c.step, n)
		}
	}
	e.wantReplay(v)
}

// Tồn của công thức cộng mọi kho: kho 1 có 10 giá 100.000, kho 2 nhập 10 giá 200.000 → một Giá vốn 150.000.
func TestAverageCost_AllWarehouses(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v, w2 := e.variants(1)[0], e.secondWarehouse()
	e.move(inventory.KindImport, e.warehouse, priced(v, 10, 100_000))
	e.move(inventory.KindImport, w2, priced(v, 10, 200_000))
	e.wantCost("sau hai kho", v, new(int64(150_000)))
	e.wantReplay(v)
}

// Dòng nhập không giá: Giá vốn giữ nguyên (kể cả chưa có), tồn tăng và vào phép tính của lần nhập sau. Giá trên phiếu
// xuất không vào Giá vốn.
func TestAverageCost_LineWithoutPrice(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	vs := e.variants(2)
	e.move(inventory.KindImport, e.warehouse, line(vs[0], 5), priced(vs[1], 10, 100_000))
	e.wantCost("chưa lần nào có giá", vs[0], nil)
	e.move(inventory.KindImport, e.warehouse, line(vs[1], 10))
	if got := e.balance(vs[1]).OnHand; got != 20 {
		t.Fatalf("tồn %d, mong 20", got)
	}
	e.wantCost("nhập không giá", vs[1], new(int64(100_000)))
	e.move(inventory.KindImport, e.warehouse, priced(vs[1], 20, 200_000))
	e.wantCost("nhập có giá sau đó", vs[1], new(int64(150_000)))
	e.move(inventory.KindExport, e.warehouse, priced(vs[1], 10, 900_000))
	e.wantCost("phiếu xuất có giá", vs[1], new(int64(150_000)))
	e.wantReplay(vs...)
}

// Hai phiếu nhập cùng mã ở hai kho ghi sổ song song (chỗ dễ sai 3): không lần cộng nào mất, kể cả khi mã chưa có dòng Giá
// vốn. Bình quân có trọng số nên hai thứ tự tuần tự ra cùng số (mất một lần cộng ra 100.000 hoặc 300.000).
func TestAverageCost_ConcurrentPosts(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	w2 := e.secondWarehouse()
	before := e.deadlocks()
	for round := range 20 {
		vs := e.variants(2)
		d1 := e.newDoc(inventory.DocumentInput{Kind: inventory.KindImport}, priced(vs[0], 10, 100_000), priced(vs[1], 10, 100_000))
		d2 := e.newDoc(inventory.DocumentInput{Kind: inventory.KindImport, WarehouseID: w2},
			priced(vs[1], 30, 300_000), priced(vs[0], 30, 300_000))
		if err := both(e.rawPost(d1), e.rawPost(d2)); err != nil {
			t.Fatalf("lượt %d: %v", round, err)
		}
		for _, v := range vs {
			e.wantCost(fmt.Sprintf("lượt %d", round), v, new(int64(250_000)))
		}
		e.wantReplay(vs...)
	}
	e.noNewDeadlocks(before)
}

// rawPost trả hàm ghi sổ phiếu d trong một transaction mở thẳng (rawTx).
func (e *invEnv) rawPost(d inventory.Document) func() error {
	return func() error {
		return e.rawTx(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
			_, err := w.PostDocument(ctx, tx, d.ID, d.Version, staffActor())
			return err //nolint:wrapcheck // test
		})
	}
}

// rawEdit trả hàm thay dòng của phiếu đã ghi sổ d trong một transaction mở thẳng.
func (e *invEnv) rawEdit(d inventory.Document, lines ...inventory.DocumentLine) func() error {
	return func() error {
		return e.rawTx(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
			_, err := w.EditPosted(ctx, tx, d.ID, d.Version, editOf(d, lines...), staffActor())
			return err //nolint:wrapcheck // test
		})
	}
}

// waitLockWaiter chờ tới khi một phiên của database thử đang chờ khóa (tối đa 10 s).
func (e *invEnv) waitLockWaiter() {
	e.t.Helper()
	for end := time.Now().Add(10 * time.Second); time.Now().Before(end); time.Sleep(10 * time.Millisecond) {
		if e.staff.Count(e.t, `SELECT count(*)::int FROM pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock'`) > 0 {
			return
		}
	}
	e.t.Fatal("không phiên nào chờ khóa")
}

// postWaiting ghi sổ phiếu d ở một goroutine, chỉ trả về khi lần ghi đó đang chờ khóa; kết quả ghi sổ nằm ở kênh trả về.
func (e *invEnv) postWaiting(d inventory.Document) <-chan error {
	e.t.Helper()
	done := make(chan error, 1)
	go func() {
		_, err := e.post(d, staffActor())
		done <- err
	}()
	e.waitLockWaiter()
	return done
}

// Phiếu nhập bắt đầu transaction trước nhưng ghi sổ sau một phiếu xuất: created_at của sổ ngược thứ tự thật, dựng lại vẫn
// phải ra đúng số đã lưu (xuất hết 10 rồi nhập giá 300.000 → 300.000; theo created_at sẽ ra 200.000).
func TestReplay_OverlappingTransactions(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.variants(1)[0]
	e.move(inventory.KindImport, e.warehouse, priced(v, 10, 100_000))
	late := e.newDoc(inventory.DocumentInput{Kind: inventory.KindImport}, priced(v, 10, 300_000))
	if err := e.rawTx(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
		e.move(inventory.KindExport, e.warehouse, line(v, 10)) //nolint:contextcheck // phiếu khác, transaction riêng, dùng ctx của test
		_, err := w.PostDocument(ctx, tx, late.ID, late.Version, staffActor())
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if n := e.count(`SELECT count(*) FROM inventory.stock_ledger i JOIN inventory.stock_ledger x ON x.variant_id = i.variant_id
		WHERE i.doc_id = $1 AND x.doc_type = 'export' AND x.variant_id = $2 AND i.created_at < x.created_at AND i.id > x.id`,
		late.ID, v); n != 1 {
		t.Fatalf("chưa dựng được ca created_at ngược thứ tự: %d dòng", n)
	}
	e.wantCost("nhập sau khi xuất hết", v, new(int64(300_000)))
	e.wantReplay(v)
}

// Phiếu xuất hai mã chờ khóa mã thứ hai trong lúc một phiếu nhập mã đó ghi sổ: phiếu xuất chưa được ghi dòng sổ nào trước
// khi có đủ khóa, không thì dựng lại (đặt cả phiếu ở dòng sổ đầu tiên) xếp phần xuất trước phần nhập.
func TestReplay_WaitingExport(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	vs := e.variants(2) // id tăng dần: phiếu xuất ghi vs[0] trước
	e.move(inventory.KindImport, e.warehouse, priced(vs[0], 10, 100_000), priced(vs[1], 10, 100_000))
	in := e.newDoc(inventory.DocumentInput{Kind: inventory.KindImport}, priced(vs[1], 10, 300_000))
	out := e.newDoc(inventory.DocumentInput{Kind: inventory.KindExport}, line(vs[0], 10), line(vs[1], 10))
	var exported <-chan error
	if err := e.rawTx(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
		if _, err := tx.Exec(ctx, "SELECT 1 FROM inventory.stock_balances WHERE variant_id = $1 FOR UPDATE", vs[1]); err != nil {
			return err //nolint:wrapcheck // test
		}
		exported = e.postWaiting(out) //nolint:contextcheck // transaction riêng, dùng ctx của test
		_, err := w.PostDocument(ctx, tx, in.ID, in.Version, staffActor())
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if err := <-exported; err != nil {
		t.Fatalf("phiếu xuất: %v", err)
	}
	e.wantCost("nhập trước, xuất sau", vs[1], new(int64(200_000)))
	e.wantReplay(vs...)
}

// Phiếu không ghi sổ được (sai version, đã ghi rồi) không đổi Giá vốn.
func TestAverageCost_RefusedPost(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.variants(1)[0]
	d := e.newDoc(inventory.DocumentInput{Kind: inventory.KindImport}, priced(v, 10, 100_000))
	stale := d
	stale.Version--
	if _, err := e.post(stale, staffActor()); !errors.Is(err, inventory.ErrVersionConflict) {
		t.Fatalf("version cũ: mong ErrVersionConflict, có %v", err)
	}
	e.wantCost("version cũ", v, nil)
	posted, err := e.post(d, staffActor())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.post(posted, staffActor()); !errors.Is(err, inventory.ErrDocumentNotDraft) {
		t.Fatalf("ghi sổ lần hai: mong ErrDocumentNotDraft, có %v", err)
	}
	e.wantCost("ghi sổ một lần", v, new(int64(100_000)))
}
