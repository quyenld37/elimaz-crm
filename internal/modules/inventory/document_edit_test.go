package inventory_test

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/testkit"
)

// Sửa, xóa phiếu đã ghi sổ (plan docs/plan/ky-thuat/kho-hang-may-chu.md, KHO-5).

// posted lập và ghi sổ một phiếu loại kind ở kho wh, trả phiếu sau khi ghi sổ.
func (e *invEnv) posted(kind string, wh uuid.UUID, lines ...inventory.DocumentLine) inventory.Document {
	e.t.Helper()
	d, err := e.post(e.newDoc(inventory.DocumentInput{Kind: kind, WarehouseID: wh}, lines...), staffActor())
	if err != nil {
		e.t.Fatalf("ghi sổ phiếu %s: %v", kind, err)
	}
	return d
}

func editOf(d inventory.Document, lines ...inventory.DocumentLine) inventory.DocumentEdit {
	return inventory.DocumentEdit{Party: d.Party, Note: d.Note, Lines: lines}
}

// editPosted thay dòng của phiếu đã ghi sổ d, giữ đối tác và ghi chú.
func (e *invEnv) editPosted(d inventory.Document, lines ...inventory.DocumentLine) (inventory.Document, error) {
	var out inventory.Document
	err := e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
		var err error
		out, err = w.EditPosted(ctx, tx, d.ID, d.Version, editOf(d, lines...), staffActor())
		return err //nolint:wrapcheck // test
	})
	return out, err
}

func (e *invEnv) mustEdit(d inventory.Document, lines ...inventory.DocumentLine) inventory.Document {
	e.t.Helper()
	out, err := e.editPosted(d, lines...)
	if err != nil {
		e.t.Fatalf("EditPosted: %v", err)
	}
	return out
}

func (e *invEnv) deletePosted(d inventory.Document) error {
	return e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
		return w.DeletePosted(ctx, tx, d.ID, d.Version, staffActor())
	})
}

// ledgerSteps trả tổng delta theo bước của phiếu id cho mã v, dạng "edit_1:2 post:10".
func (e *invEnv) ledgerSteps(id, v uuid.UUID) string {
	e.t.Helper()
	var s string
	if err := e.app(func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT coalesce(string_agg(step || ':' || delta, ' ' ORDER BY step), '')
			FROM inventory.stock_ledger WHERE doc_id = $1 AND variant_id = $2`, id, v).Scan(&s)
	}); err != nil {
		e.t.Fatal(err)
	}
	return s
}

func (e *invEnv) wantReconciled(step string) {
	e.t.Helper()
	if run := e.reconcile(0); !run.OK {
		e.t.Fatalf("%s: đối chiếu sổ lệch: %+v", step, run.Mismatches)
	}
}

// ledgerCase là một ca sửa phiếu: số lượng của mã a, b trước và sau (0: không có dòng), giá của dòng khi sửa, tồn và sổ
// của phiếu sau khi sửa.
type ledgerCase struct {
	name           string
	kind           string
	before, after  []int32
	cost           int64
	onHand         [2]int32
	stepsA, stepsB string
}

func TestEditDocument_LedgerMatchesBalance(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	for _, c := range []ledgerCase{
		{"nhập 10 → 12", inventory.KindImport, []int32{10, 0}, []int32{12, 0}, 100, [2]int32{12, 0}, "edit_1:2 post:10", ""},
		{"nhập 10 → 7", inventory.KindImport, []int32{10, 0}, []int32{7, 0}, 100, [2]int32{7, 0}, "edit_1:-3 post:10", ""},
		{"thêm mã", inventory.KindImport, []int32{10, 0}, []int32{10, 4}, 100, [2]int32{10, 4}, "post:10", "edit_1:4"},
		{"bỏ mã", inventory.KindImport, []int32{10, 4}, []int32{10, 0}, 100, [2]int32{10, 0}, "post:10", "edit_1:-4 post:4"},
		{"đổi giá, không đổi số lượng", inventory.KindImport, []int32{10, 4}, []int32{10, 4}, 300, [2]int32{10, 4}, "post:10", "post:4"},
		{"xuất 5 → 3", inventory.KindExport, []int32{5, 0}, []int32{3, 0}, 0, [2]int32{17, 20}, "edit_1:2 post:-5", ""},
		{"xuất 5 → 8", inventory.KindExport, []int32{5, 0}, []int32{8, 0}, 0, [2]int32{12, 20}, "edit_1:-3 post:-5", ""},
	} {
		e.checkEditCase(c)
	}
}

// checkEditCase ghi sổ phiếu của ca c, sửa rồi xóa: sau mỗi bước sổ, tồn, Giá vốn phải khớp.
func (e *invEnv) checkEditCase(c ledgerCase) {
	e.t.Helper()
	vs := e.variants(2)
	if c.kind == inventory.KindExport {
		e.move(inventory.KindImport, e.warehouse, priced(vs[0], 20, 100), priced(vs[1], 20, 100))
	}
	d := e.posted(c.kind, e.warehouse, linesOf(vs, c.before, 100)...)
	lines := linesOf(vs, c.after, c.cost)
	got := e.mustEdit(d, lines...)
	if got.Version != d.Version+1 || got.Status != inventory.StatusPosted || len(got.Lines) != len(lines) {
		e.t.Errorf("%s: phiếu sau khi sửa: %+v", c.name, got)
	}
	for i, steps := range []string{c.stepsA, c.stepsB} {
		if s := e.ledgerSteps(d.ID, vs[i]); s != steps {
			e.t.Errorf("%s: sổ của mã %d %q, mong %q", c.name, i, s, steps)
		}
		if n := e.totalOnHand(vs[i]); n != int(c.onHand[i]) {
			e.t.Errorf("%s: tồn của mã %d là %d, mong %d", c.name, i, n, c.onHand[i])
		}
	}
	if c.kind == inventory.KindImport {
		e.wantCost(c.name, vs[0], &c.cost)
	}
	e.wantReconciled(c.name)
	e.wantReplay(vs...)

	e.must(c.name+", xóa", e.deletePosted(got))
	if n := e.count(`SELECT coalesce(sum(delta), 0)::int FROM inventory.stock_ledger WHERE doc_id = $1`, d.ID); n != 0 {
		e.t.Errorf("%s: sổ của phiếu đã xóa còn %d", c.name, n)
	}
	e.wantReconciled(c.name + ", xóa")
}

// linesOf dựng dòng giá cost cho các mã có số lượng > 0.
func linesOf(vs []uuid.UUID, qty []int32, cost int64) []inventory.DocumentLine {
	var out []inventory.DocumentLine
	for i, q := range qty {
		if q > 0 {
			out = append(out, priced(vs[i], q, cost))
		}
	}
	return out
}

// totalOnHand cộng tồn mọi kho của v từ bảng số dư (0 khi chưa có dòng).
func (e *invEnv) totalOnHand(v uuid.UUID) int {
	e.t.Helper()
	return e.count(`SELECT coalesce(sum(on_hand), 0)::int FROM inventory.stock_balances WHERE variant_id = $1`, v)
}

func TestEditDocument_WouldGoNegative(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	vs := e.variants(2)
	d := e.posted(inventory.KindImport, e.warehouse, priced(vs[0], 10, 100_000), priced(vs[1], 10, 100_000))
	e.must("bán 8", e.consumeByItems(e.onTheWay(vs[1], 8)))

	refused := func(name string, err error, requested int32) {
		t.Helper()
		wantInsufficient(t, err, vs[1], 2)
		if ie, _ := errors.AsType[*inventory.InsufficientError](err); ie.Requested != requested {
			t.Errorf("%s: phải giảm %d, mong %d", name, ie.Requested, requested)
		}
		if got := e.getDoc(d.ID); got.Version != d.Version || got.Lines[0].Quantity != 10 || got.Lines[1].Quantity != 10 || got.DeletedAt != nil {
			t.Errorf("%s: phiếu bị đổi: %+v", name, got)
		}
		if n := e.count("SELECT count(*) FROM inventory.stock_ledger WHERE doc_id = $1 AND step <> 'post'", d.ID); n != 0 {
			t.Errorf("%s: sổ có %d dòng bù", name, n)
		}
		if n := e.count("SELECT count(*) FROM inventory.stock_document_revisions"); n != 0 {
			t.Errorf("%s: nhật ký có %d dòng", name, n)
		}
		want(t, e.balance(vs[0]), inventory.Balance{OnHand: 10, Available: 10})
		want(t, e.balance(vs[1]), inventory.Balance{OnHand: 2, Available: 2})
		e.wantCost(name, vs[0], new(int64(100_000)))
	}
	// Mã đầu tăng được, mã sau thiếu 3: cả phiếu không ghi.
	_, err := e.editPosted(d, priced(vs[0], 15, 900_000), priced(vs[1], 5, 900_000))
	refused("sửa còn 5", err, 5)
	refused("xóa", e.deletePosted(d), 10)

	// Hàng đang giữ cho đơn không tính là còn: giữ 2 rồi giảm 1 cũng bị chặn.
	if _, err := e.reserve(sysActor(), e.line(vs[1], 2)); err != nil {
		t.Fatal(err)
	}
	_, err = e.editPosted(d, priced(vs[0], 10, 100_000), priced(vs[1], 9, 100_000))
	wantInsufficient(t, err, vs[1], 0)
}

func TestEditDocument_RecomputesCost(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.variants(1)[0]
	first := e.posted(inventory.KindImport, e.warehouse, priced(v, 10, 100_000))
	second := e.posted(inventory.KindImport, e.warehouse, priced(v, 10, 200_000))
	e.wantCost("hai lần nhập", v, new(int64(150_000)))
	first = e.mustEdit(first, priced(v, 10, 300_000))
	e.wantCost("sửa phiếu đầu thành 300.000", v, new(int64(250_000)))
	e.wantReplay(v)
	e.must("xóa phiếu hai", e.deletePosted(second))
	e.wantCost("xóa phiếu hai", v, new(int64(300_000)))
	e.wantReplay(v)
	e.must("xóa phiếu đầu", e.deletePosted(first))
	e.wantCost("xóa nốt", v, nil)
	e.wantReplay(v)
	want(t, e.balance(v), inventory.Balance{})
}

func TestEditExport_ShiftsLaterCost(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.variants(1)[0]
	e.posted(inventory.KindImport, e.warehouse, priced(v, 10, 100_000))
	out := e.posted(inventory.KindExport, e.warehouse, line(v, 5))
	e.move(inventory.KindImport, e.warehouse, priced(v, 5, 200_000))
	e.wantCost("trước khi xóa phiếu xuất", v, new(int64(150_000)))
	e.must("xóa phiếu xuất", e.deletePosted(out))
	e.wantCost("xóa phiếu xuất", v, new(int64(133_333)))
	e.wantReplay(v)
}

func TestEditDocument_Twice(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.variants(1)[0]
	d := e.posted(inventory.KindImport, e.warehouse, priced(v, 10, 100_000))
	d = e.mustEdit(d, priced(v, 12, 100_000))
	d = e.mustEdit(d, priced(v, 9, 150_000))
	if got := e.ledgerSteps(d.ID, v); got != "edit_1:2 edit_2:-3 post:10" {
		t.Errorf("sổ: %q", got)
	}
	e.must("xóa", e.deletePosted(d))
	var log []string
	if err := e.app(func(tx pgx.Tx) error {
		rows, err := tx.Query(t.Context(), `SELECT format('%s %s: %s@%s → %s@%s', revision, action,
				before#>>'{lines,0,quantity}', before#>>'{lines,0,unitCost}',
				coalesce(after#>>'{lines,0,quantity}', '-'), coalesce(after#>>'{lines,0,unitCost}', '-'))
			FROM inventory.stock_document_revisions
			WHERE document_id = $1 AND actor_id IS NOT NULL AND before#>>'{lines,0,variantId}' = $2::text ORDER BY revision`, d.ID, v.String())
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		log, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if want := []string{"1 edit: 10@100000 → 12@100000", "2 edit: 12@100000 → 9@150000", "3 delete: 9@150000 → -@-"}; !slices.Equal(log, want) {
		t.Errorf("nhật ký:\n có %q\n muốn %q", log, want)
	}
}

func TestEditDocument_NotEditable(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(20)
	in := func(kind string) inventory.DocumentInput { return inventory.DocumentInput{Kind: kind} }
	deleted := e.posted(inventory.KindImport, e.warehouse, line(v, 1))
	e.must("xóa phiếu", e.deletePosted(deleted))
	back, err := e.legacyReturn(inventory.LegacyReturnInput{
		Reference: "VTP 900", Lines: []inventory.LegacyLine{legacy(v, 1, inventory.ConditionSellable)},
	})
	e.must("hàng hoàn đơn cũ", err)
	cancelled := e.newDoc(in(inventory.KindImport), line(v, 1))
	e.must("hủy nháp", e.app(func(tx pgx.Tx) error {
		return inventory.CancelDocument(t.Context(), tx, cancelled.ID, cancelled.Version, staffActor())
	}))
	for name, d := range map[string]inventory.Document{
		"phiếu nháp":         e.newDoc(in(inventory.KindImport), line(v, 1)),
		"phiếu đã hủy":       e.getDoc(cancelled.ID),
		"phiếu đã xóa":       e.getDoc(deleted.ID),
		"phiếu hàng lỗi":     e.posted(inventory.KindDamage, e.warehouse, line(v, 1)),
		"phiếu điều chỉnh":   e.posted(inventory.KindAdjust, e.warehouse, line(v, 1)),
		"hàng hoàn đơn cũ":   e.getDoc(back.StockDocumentID),
		"xóa rồi, version 1": {ID: deleted.ID, Party: inventory.PartyOther, Version: 1},
	} {
		if _, err := e.editPosted(d, line(v, 2)); !errors.Is(err, inventory.ErrDocumentNotEditable) {
			t.Errorf("sửa %s: mong ErrDocumentNotEditable, có %v", name, err)
		}
		if err := e.deletePosted(d); !errors.Is(err, inventory.ErrDocumentNotEditable) {
			t.Errorf("xóa %s: mong ErrDocumentNotEditable, có %v", name, err)
		}
	}

	// Tồn đầu nhập từ form sản phẩm là phiếu nhập thường: sửa được.
	opening, err := e.post(e.newDoc(inventory.DocumentInput{Kind: inventory.KindImport, Note: "Tồn đầu"}, line(v, 3)), staffActor())
	e.must("ghi sổ tồn đầu", err)
	if got := e.mustEdit(opening, line(v, 5)); got.Lines[0].Quantity != 5 || got.Note != "Tồn đầu" {
		t.Errorf("tồn đầu sau khi sửa: %+v", got)
	}

	if _, err := e.editPosted(inventory.Document{ID: uuid.New(), Party: inventory.PartyOther}, line(v, 1)); !errors.Is(err, inventory.ErrNotFound) {
		t.Errorf("phiếu không có: mong ErrNotFound, có %v", err)
	}
}

// Dữ liệu sai: không dòng, trùng mã, số lượng 0, mã không có, đối tác lạ, ghi chú dài → ErrInvalidInput, phiếu nguyên.
func TestEditDocument_InvalidInput(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.variants(1)[0]
	d := e.posted(inventory.KindImport, e.warehouse, line(v, 10))
	for name, in := range map[string]inventory.DocumentEdit{
		"không dòng":       editOf(d),
		"trùng mã":         editOf(d, line(v, 1), line(v, 2)),
		"số lượng 0":       editOf(d, line(v, 0)),
		"số lượng âm":      editOf(d, line(v, -1)),
		"mã không có":      editOf(d, line(uuid.New(), 1)),
		"đối tác lạ":       {Party: "customer", Lines: []inventory.DocumentLine{line(v, 1)}},
		"ghi chú quá dài":  {Party: inventory.PartyOther, Note: string(slices.Repeat([]byte("x"), 1001)), Lines: []inventory.DocumentLine{line(v, 1)}},
		"giá nhập quá lớn": editOf(d, priced(v, 1, maxCost+1)),
	} {
		err := e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
			_, err := w.EditPosted(ctx, tx, d.ID, d.Version, in, staffActor())
			return err //nolint:wrapcheck // test
		})
		if !errors.Is(err, inventory.ErrInvalidInput) {
			t.Errorf("%s: mong ErrInvalidInput, có %v", name, err)
		}
	}
	if got := e.getDoc(d.ID); got.Version != d.Version || got.Lines[0].Quantity != 10 {
		t.Errorf("phiếu bị đổi: %+v", got)
	}
}

func TestEditDocument_KeepsHiddenCost(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	vs := e.variants(3)
	d := e.posted(inventory.KindImport, e.warehouse, priced(vs[0], 10, 100_000), priced(vs[1], 10, 200_000))
	keep := func(v uuid.UUID, q int32) inventory.DocumentLine {
		return inventory.DocumentLine{VariantID: v, Quantity: q, KeepCost: true}
	}
	d = e.mustEdit(d, keep(vs[2], 1), line(vs[1], 10), keep(vs[0], 12))
	for i, want := range []*int64{new(int64(100_000)), nil, nil} {
		if got := d.Lines[i].UnitCost; d.Lines[i].VariantID != vs[i] || showCost(got) != showCost(want) {
			t.Errorf("dòng %d: giá %s, mong %s", i, showCost(got), showCost(want))
		}
		e.wantCost(fmt.Sprintf("mã %d", i), vs[i], want)
	}
}

// Giá vốn đã lưu lúc giao xong (BC-1) không đổi khi sửa giá phiếu nhập hay xóa phiếu sau đó.
func TestIssueCost_NotChangedByEdit(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.variants(1)[0]
	first := e.posted(inventory.KindImport, e.warehouse, priced(v, 10, 150_000))
	item := e.onTheWay(v, 2)
	e.must("giao", e.consumeByItems(item))
	second := e.posted(inventory.KindImport, e.warehouse, priced(v, 5, 150_000))
	e.mustEdit(first, priced(v, 10, 300_000))
	e.must("xóa phiếu hai", e.deletePosted(second))
	e.wantCost("sau khi sửa", v, new(int64(300_000)))
	e.wantIssued("sau khi sửa", item, "2 × 150000")
	next := e.onTheWay(v, 1)
	e.must("giao lần sau", e.consumeByItems(next))
	e.wantIssued("giao sau khi sửa", next, "1 × 300000")
}

func TestEditDocument_Concurrent(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	before := e.deadlocks()
	for round := range 20 {
		vs := e.variants(2)
		d := e.posted(inventory.KindImport, e.warehouse, priced(vs[0], 10, 100_000), priced(vs[1], 10, 100_000))

		var errs [2]error
		_ = both(
			func() error {
				errs[0] = e.rawEdit(d, priced(vs[0], 11, 100_000), priced(vs[1], 10, 100_000))()
				return nil
			},
			func() error {
				errs[1] = e.rawEdit(d, priced(vs[1], 10, 100_000), priced(vs[0], 12, 100_000))()
				return nil
			},
		)
		if (errs[0] == nil) == (errs[1] == nil) || !errors.Is(errors.Join(errs[:]...), inventory.ErrVersionConflict) {
			t.Fatalf("lượt %d: mong một bên được, một bên ErrVersionConflict: %v", round, errs)
		}

		// Giảm còn 4 cái trong lúc đơn giữ 6 cái: ai xong trước thì được, bên kia thiếu hàng hoặc vừa đủ.
		d = e.getDoc(d.ID)
		b, a := e.line(vs[1], 6), e.line(vs[0], 6)
		_ = both(
			func() error {
				errs[0] = e.rawEdit(d, priced(vs[0], 4, 100_000), priced(vs[1], 4, 100_000))()
				return nil
			},
			func() error {
				errs[1] = e.rawTx(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
					_, err := w.Reserve(ctx, tx, []inventory.ReserveLine{b, a}, sysActor())
					return err //nolint:wrapcheck // test
				})
				return nil
			},
		)
		if (errs[0] == nil) == (errs[1] == nil) || !errors.Is(errors.Join(errs[:]...), inventory.ErrInsufficient) {
			t.Fatalf("lượt %d: mong đúng một bên thiếu hàng: %v", round, errs)
		}
		for _, v := range vs {
			if got := e.balance(v); got.Available < 0 {
				t.Fatalf("lượt %d: có thể bán âm: %+v", round, got)
			}
		}
	}
	e.wantReconciled("sau 20 lượt")
	e.noNewDeadlocks(before)
}

// Sửa phiếu song song với phiếu điều chỉnh, phiếu nhập ở kho khác và bù trừ kiểm kho cùng mã, trong đó có mã lần đầu vào
// kho: không deadlock, Giá vốn lưu bằng số dựng lại. Bên kia chèn dòng số dư của mã sau trước khi khóa mã đầu thì hai bên
// chờ chéo nhau.
func TestEditDocument_NoDeadlockWithOtherPaths(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	w2 := e.secondWarehouse()
	before := e.deadlocks()
	others := map[string]func(vs []uuid.UUID) func() error{
		"điều chỉnh": func(vs []uuid.UUID) func() error {
			return e.rawPost(e.newDoc(inventory.DocumentInput{Kind: inventory.KindAdjust}, line(vs[1], 3), line(vs[0], 2)))
		},
		"nhập kho khác": func(vs []uuid.UUID) func() error {
			return e.rawPost(e.newDoc(inventory.DocumentInput{Kind: inventory.KindImport, WarehouseID: w2},
				priced(vs[1], 5, 300_000), priced(vs[0], 5, 300_000)))
		},
		"kiểm kho": func(vs []uuid.UUID) func() error {
			s := e.mustStart()
			e.mustCount(s.ID, vs[1], 3)
			e.mustCount(s.ID, vs[0], 11)
			s, _ = e.getStocktake(s.ID)
			return func() error {
				return e.rawTx(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
					_, err := w.ApplyStocktake(ctx, tx, s.ID, s.Version, staffActor())
					return err //nolint:wrapcheck // test
				})
			}
		},
	}
	for _, name := range slices.Sorted(maps.Keys(others)) {
		for round := range 20 {
			vs := e.variants(2)
			d := e.posted(inventory.KindImport, e.warehouse, priced(vs[0], 10, 100_000))
			edit := e.rawEdit(d, priced(vs[1], 5, 200_000), priced(vs[0], 12, 100_000))
			if err := both(others[name](vs), edit); err != nil {
				t.Fatalf("%s, lượt %d: %v", name, round, err)
			}
			e.wantReplay(vs...)
		}
	}
	e.wantReconciled("sau mọi lượt")
	e.noNewDeadlocks(before)
}

// Mã lần đầu vào kho phụ bằng phiếu điều chỉnh chưa commit, đúng lúc phiếu nhập ở kho chính ghi sổ: phiếu nhập phải chờ và
// tính cả 10 cái đó ((15 × 100.000 + 10 × 400.000) / 25 = 220.000), không thì ra 300.000, khác số dựng lại.
func TestAverageCost_FirstStockElsewhere(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.variants(1)[0]
	e.posted(inventory.KindImport, e.warehouse, priced(v, 5, 100_000))
	w2 := e.secondWarehouse() // mở sau phiếu đầu: mã chưa có dòng số dư ở đây
	in := e.newDoc(inventory.DocumentInput{Kind: inventory.KindImport}, priced(v, 10, 400_000))
	var imported <-chan error
	adjust := e.newDoc(inventory.DocumentInput{Kind: inventory.KindAdjust, WarehouseID: w2}, line(v, 10))
	if err := e.rawTx(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
		if _, err := w.PostDocument(ctx, tx, adjust.ID, adjust.Version, staffActor()); err != nil {
			return err //nolint:wrapcheck // test
		}
		imported = e.postWaiting(in) //nolint:contextcheck // transaction riêng, dùng ctx của test
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := <-imported; err != nil {
		t.Fatalf("phiếu nhập: %v", err)
	}
	e.wantCost("phiếu nhập", v, new(int64(220_000)))
	e.wantReplay(v)
}

// Dòng số dư 0 mà đường tính Giá vốn chèn ở kho khác không hiện ở stock_available_v; có hàng hay đã đếm kiểm kho ở kho đó
// thì hiện.
func TestPlaceholderBalances_Hidden(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	vs, w2 := e.variants(2), e.secondWarehouse()
	e.move(inventory.KindImport, w2, line(vs[0], 5), line(vs[1], 5))
	wantRows := func(step string, v uuid.UUID, view int) {
		t.Helper()
		if n := e.count("SELECT count(*) FROM inventory.stock_balances WHERE variant_id = $1", v); n != 2 {
			t.Errorf("%s: %d dòng số dư, mong 2", step, n)
		}
		if n := e.count("SELECT count(*) FROM inventory.stock_available_v WHERE variant_id = $1", v); n != view {
			t.Errorf("%s: view có %d dòng, mong %d", step, n, view)
		}
	}
	wantRows("nhập ở kho phụ", vs[0], 1)
	e.move(inventory.KindImport, e.warehouse, line(vs[0], 1))
	e.move(inventory.KindExport, e.warehouse, line(vs[0], 1))
	wantRows("đã có rồi hết ở kho chính", vs[0], 2)
	s := e.mustStart()
	e.mustCount(s.ID, vs[1], 0)
	if _, err := e.applyStocktake(s.ID); err != nil {
		t.Fatal(err)
	}
	wantRows("đếm 0 ở kho chính", vs[1], 2)
	e.wantReconciled("có dòng 0")
}

// Trigger dòng phiếu (0116, 0815): sửa thẳng dòng phiếu đã ghi sổ bị chặn, trừ khi biến của transaction bằng đúng id phiếu;
// đường sửa phiếu trả biến về trước khi xong, phiếu đã xóa không mở lại được.
func TestDraftOnlyTrigger_StillBlocks(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	vs := e.variants(2)
	a := e.posted(inventory.KindImport, e.warehouse, line(vs[0], 5))
	b := e.posted(inventory.KindImport, e.warehouse, line(vs[1], 5))
	gone := e.posted(inventory.KindImport, e.warehouse, line(vs[0], 5))
	e.must("xóa phiếu", e.deletePosted(gone))
	const (
		remove = "DELETE FROM inventory.stock_document_lines WHERE document_id = $1"
		insert = `INSERT INTO inventory.stock_document_lines (tenant_id, document_id, variant_id, seller_id, quantity)
			SELECT tenant_id, id, $2::uuid, $3::uuid, 1 FROM inventory.stock_documents WHERE id = $1`
		update = "UPDATE inventory.stock_document_lines SET quantity = 99 WHERE document_id = $1"
		moveTo = "UPDATE inventory.stock_document_lines SET document_id = $2 WHERE document_id = $1"
	)
	rollback := errors.New("lùi lại")
	run := func(allow string, args []any, sql string) error {
		err := e.staff.TryExec(t.Context(), e.tenant, func(tx pgx.Tx) error {
			if _, err := tx.Exec(t.Context(), "SELECT set_config('app.stock_document_edit', $1, true)", allow); err != nil {
				return err //nolint:wrapcheck // test
			}
			if _, err := tx.Exec(t.Context(), sql, args...); err != nil {
				return err //nolint:wrapcheck // test
			}
			return rollback
		})
		if errors.Is(err, rollback) {
			return nil
		}
		return err //nolint:wrapcheck // test
	}
	for _, c := range []struct {
		name, allow, sql string
		args             []any
		ok               bool
	}{
		{"xóa dòng", "", remove, []any{a.ID}, false},
		{"thêm dòng", "", insert, []any{a.ID, vs[1], e.seller}, false},
		{"sửa dòng", "", update, []any{a.ID}, false},
		{"biến của phiếu khác", b.ID.String(), remove, []any{a.ID}, false},
		{"biến không phải id", "*", remove, []any{a.ID}, false},
		{"chuyển dòng sang phiếu đang mở", b.ID.String(), moveTo, []any{a.ID, b.ID}, false},
		{"phiếu đã xóa", gone.ID.String(), remove, []any{gone.ID}, false},
		{"đúng phiếu, xóa dòng", a.ID.String(), remove, []any{a.ID}, true},
		{"đúng phiếu, thêm dòng", a.ID.String(), insert, []any{a.ID, vs[1], e.seller}, true},
	} {
		if err := run(c.allow, c.args, c.sql); (c.ok && err != nil) || (!c.ok && pgCode(err) != "23514") {
			t.Errorf("%s: có %v", c.name, err)
		}
	}

	// Sau EditPosted, cùng transaction cũng không sửa thẳng được nữa.
	err := e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
		if _, err := w.EditPosted(ctx, tx, a.ID, a.Version, editOf(a, line(vs[0], 6)), staffActor()); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(ctx, remove, a.ID)
		return err //nolint:wrapcheck // test
	})
	if pgCode(err) != "23514" {
		t.Errorf("sửa thẳng sau EditPosted: có %v", err)
	}
}

// Nhật ký sửa phiếu chỉ thêm (crm_app không có quyền, chủ bảng bị trigger chặn), tenant khác không đọc được; phiếu chưa
// ghi sổ không đánh dấu xóa được.
func TestDocumentRevisions_Guards(t *testing.T) {
	t.Parallel()
	staff := testkit.OpenStaff(t)
	e, other := newInvEnvOn(t, staff, "A"), newInvEnvOn(t, staff, "B")
	v := e.variants(1)[0]
	d := e.posted(inventory.KindImport, e.warehouse, line(v, 5))
	e.mustEdit(d, line(v, 6))
	exec := func(sql string) func(tx pgx.Tx) error {
		return func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), sql)
			return err //nolint:wrapcheck // test
		}
	}
	for _, sql := range []string{
		"UPDATE inventory.stock_document_revisions SET action = 'edit'", "DELETE FROM inventory.stock_document_revisions",
	} {
		if err := e.app(exec(sql)); pgCode(err) != "42501" {
			t.Errorf("crm_app, %s: mong 42501, có %v", sql, err)
		}
		if err := staff.TryExec(t.Context(), e.tenant, exec(sql)); pgCode(err) != "42501" {
			t.Errorf("chủ bảng, %s: mong lỗi append-only, có %v", sql, err)
		}
	}
	const rows = "SELECT count(*) FROM inventory.stock_document_revisions"
	for name, c := range map[string]struct {
		e    *invEnv
		want int
	}{"tenant A": {e, 1}, "tenant B": {other, 0}} {
		var n int
		if err := c.e.app(func(tx pgx.Tx) error { return tx.QueryRow(t.Context(), rows).Scan(&n) }); err != nil || n != c.want {
			t.Errorf("%s đọc được %d dòng nhật ký, mong %d (%v)", name, n, c.want, err)
		}
	}
	if err := other.deletePosted(d); !errors.Is(err, inventory.ErrNotFound) {
		t.Errorf("tenant B xóa phiếu của A: %v", err)
	}
	e.newDoc(inventory.DocumentInput{Kind: inventory.KindImport}, line(v, 1))
	if err := e.app(exec("UPDATE inventory.stock_documents SET deleted_at = now() WHERE status = 'draft'")); pgCode(err) != "23514" {
		t.Errorf("đánh dấu xóa phiếu nháp: mong 23514, có %v", err)
	}
}

// ListDocuments bỏ phiếu đã xóa; GetDocument còn trả kèm DeletedAt (lớp API trả 404).
func TestListDocuments_HidesDeleted(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.variants(1)[0]
	kept := e.posted(inventory.KindImport, e.warehouse, line(v, 5))
	gone := e.posted(inventory.KindImport, e.warehouse, line(v, 5))
	e.must("xóa phiếu", e.deletePosted(gone))
	var got []inventory.Document
	if err := e.app(func(tx pgx.Tx) (err error) {
		got, _, err = inventory.ListDocuments(t.Context(), tx, inventory.DocumentFilter{AllWarehouses: true, Limit: 10})
		return err //nolint:wrapcheck // test
	}); err != nil || len(got) != 1 || got[0].ID != kept.ID {
		t.Errorf("danh sách: %+v, %v", got, err)
	}
	if d := e.getDoc(gone.ID); d.DeletedAt == nil || len(d.Lines) != 1 {
		t.Errorf("phiếu đã xóa: %+v", d)
	}
}

// Tính lại Giá vốn 5 mã trên 2.000 phiếu, 20.000 dòng: không đọc tuần tự sổ và dòng phiếu (chỉ mục
// stock_document_lines_tenant_variant, 0815).
func TestRecomputeCosts_Plan(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	e.seedLarge(`INSERT INTO catalog.variants (tenant_id, seller_id, product_id, sku, barcode, color, size, price)
		SELECT $1, $2, $3, 'BIG-' || g, 'BG' || lpad(g::text, 7, '0'), 'Đỏ', 'Z' || g, 100000
		FROM generate_series(0, 1999) AS g`, e.tenant, e.seller, e.product)
	e.seedLarge(`INSERT INTO inventory.stock_balances (tenant_id, variant_id, warehouse_id, seller_id, on_hand)
		SELECT $1, v.id, $2, v.seller_id, 50 FROM catalog.variants AS v`, e.tenant, e.warehouse)
	e.seedLarge(`INSERT INTO inventory.stock_documents (tenant_id, warehouse_id, code, kind)
		SELECT $1, $2, 'NK-' || lpad(g::text, 6, '0'), 'import' FROM generate_series(1, 2000) AS g`, e.tenant, e.warehouse)
	e.seedLarge(`INSERT INTO inventory.stock_document_lines (tenant_id, document_id, variant_id, seller_id, quantity, unit_cost)
		SELECT $1, d.id, v.id, v.seller_id, 5, 50000
		FROM inventory.stock_documents AS d
		CROSS JOIN generate_series(0, 9) AS k
		JOIN catalog.variants AS v ON v.sku = 'BIG-' || (right(d.code, 6)::int + k * 200) % 2000`, e.tenant)
	e.seedLarge("UPDATE inventory.stock_documents SET status = 'posted', posted_at = now() WHERE tenant_id = $1", e.tenant)
	e.seedLarge(`INSERT INTO inventory.stock_ledger (tenant_id, variant_id, warehouse_id, bucket, delta, doc_type, doc_id, step, actor_type)
		SELECT $1, l.variant_id, $2, 'on_hand', l.quantity, 'import', l.document_id, 'post', 'system'
		FROM inventory.stock_document_lines AS l ORDER BY l.document_id, l.variant_id`, e.tenant, e.warehouse)
	for _, table := range []string{"stock_documents", "stock_document_lines", "stock_ledger", "stock_balances"} {
		e.seedLarge("ANALYZE inventory." + table)
	}
	ct := &capturingTx{}
	var done []uuid.UUID
	if err := e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) (err error) {
		ct.Tx = tx
		done, err = w.RecomputeCostsAfter(ctx, ct, uuid.Nil, 5)
		return err //nolint:wrapcheck // test
	}); err != nil || len(done) != 5 {
		t.Fatalf("tính lại: %d mã, %v", len(done), err)
	}
	e.wantCost("một giá", done[0], new(int64(50_000)))
	scanned, ms, err := testkit.SeqScanTables(t.Context(), e.staff.App, e.tenant,
		[]string{"stock_ledger", "stock_document_lines"}, ct.sql, ct.args...)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("đọc sổ của 5 mã: %.1f ms", ms)
	if len(scanned) > 0 {
		t.Errorf("Seq Scan %v", scanned)
	}
}
