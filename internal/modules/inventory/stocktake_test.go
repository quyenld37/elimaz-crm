package inventory_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/observability"
	"elimaz.com.vn/crm/internal/platform/queue"
)

func (e *invEnv) startStocktake() (inventory.Stocktake, error) {
	var s inventory.Stocktake
	err := e.app(func(tx pgx.Tx) error {
		var err error
		s, err = inventory.StartStocktake(e.t.Context(), tx, e.warehouse, staffActor())
		return err //nolint:wrapcheck // test
	})
	return s, err
}

func (e *invEnv) mustStart() inventory.Stocktake {
	e.t.Helper()
	s, err := e.startStocktake()
	if err != nil {
		e.t.Fatalf("StartStocktake: %v", err)
	}
	return s
}

func (e *invEnv) recordCount(id, v uuid.UUID, counted int32, lineVersion *int64) (inventory.StocktakeLine, error) {
	var l inventory.StocktakeLine
	err := e.app(func(tx pgx.Tx) error {
		var err error
		l, err = inventory.RecordCount(e.t.Context(), tx, id, v, counted, lineVersion, staffActor())
		return err //nolint:wrapcheck // test
	})
	return l, err
}

func (e *invEnv) mustCount(id, v uuid.UUID, counted int32) inventory.StocktakeLine {
	e.t.Helper()
	l, err := e.recordCount(id, v, counted, nil)
	if err != nil {
		e.t.Fatalf("RecordCount: %v", err)
	}
	return l
}

func (e *invEnv) getStocktake(id uuid.UUID) (inventory.Stocktake, []inventory.StocktakeLine) {
	e.t.Helper()
	var s inventory.Stocktake
	var ls []inventory.StocktakeLine
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		s, ls, err = inventory.GetStocktake(e.t.Context(), tx, id)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("GetStocktake: %v", err)
	}
	return s, ls
}

// applyStocktake áp dụng phiên id ở version hiện tại (đọc lại trước).
func (e *invEnv) applyStocktake(id uuid.UUID) (inventory.ApplyResult, error) {
	e.t.Helper()
	s, _ := e.getStocktake(id)
	return e.applyAt(id, s.Version)
}

func (e *invEnv) applyAt(id uuid.UUID, version int64) (inventory.ApplyResult, error) {
	var r inventory.ApplyResult
	err := e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
		var err error
		r, err = w.ApplyStocktake(ctx, tx, id, version, staffActor())
		return err //nolint:wrapcheck // test
	})
	return r, err
}

func (e *invEnv) cancelStocktake(id uuid.UUID, version int64) error {
	return e.app(func(tx pgx.Tx) error {
		return inventory.CancelStocktake(e.t.Context(), tx, id, version, staffActor())
	})
}

func (e *invEnv) stocktakeLedger(id uuid.UUID) int {
	e.t.Helper()
	return e.count("SELECT count(*) FROM inventory.stock_ledger WHERE doc_type = 'stocktake' AND doc_id = $1", id)
}

func (e *invEnv) shortageJobs(id uuid.UUID) int {
	e.t.Helper()
	return e.count("SELECT count(*) FROM platform.jobs WHERE kind = $1 AND dedupe_key = $2",
		inventory.ShortageAlertKind, id.String())
}

// inTransit tạo biến thể on_hand = onHand, rồi giữ q và chuyển sang đang giao; trả biến thể và mã giữ hàng.
func (e *invEnv) inTransit(onHand, q int32) (uuid.UUID, uuid.UUID) {
	e.t.Helper()
	v := e.stock(onHand)
	ids, err := e.reserve(sysActor(), e.line(v, q))
	if err != nil {
		e.t.Fatalf("Reserve: %v", err)
	}
	if err := e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
		return w.StartTransit(ctx, tx, ids, sysActor())
	}); err != nil {
		e.t.Fatalf("StartTransit: %v", err)
	}
	return v, ids[0]
}

// TestStocktake_InTransitNotAdjusted (KH05): on_hand 10, in_transit 3, đếm 7 → không chỉnh.
func TestStocktake_InTransitNotAdjusted(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v, _ := e.inTransit(10, 3)
	s := e.mustStart()
	l := e.mustCount(s.ID, v, 7)
	if l.ExpectedOnShelf != 7 || l.Delta != 0 || l.Counted != 7 {
		t.Fatalf("dòng đếm sai: %+v", l)
	}
	before := e.balance(v)
	r, err := e.applyStocktake(s.ID)
	if err != nil {
		t.Fatalf("ApplyStocktake: %v", err)
	}
	if r.Adjusted != 0 || len(r.Shortages) != 0 || r.Stocktake.Status != inventory.StocktakeApplied {
		t.Fatalf("kết quả sai: %+v", r)
	}
	want(t, e.balance(v), before)
	if n := e.stocktakeLedger(s.ID); n != 0 {
		t.Fatalf("có %d dòng sổ kiểm kho, mong 0", n)
	}
}

// Đếm lúc on_hand 10, in_transit 3 (đếm 7) → 3 cái giao xong → áp dụng: on_hand 7, không chỉnh (bản cũ ra 4).
func TestStocktake_DeliveredAfterCount(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v, res := e.inTransit(10, 3)
	s := e.mustStart()
	e.mustCount(s.ID, v, 7)
	if err := e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
		return w.Consume(ctx, tx, []uuid.UUID{res}, sysActor())
	}); err != nil {
		t.Fatalf("Consume: %v", err)
	}
	if _, err := e.applyStocktake(s.ID); err != nil {
		t.Fatalf("ApplyStocktake: %v", err)
	}
	want(t, e.balance(v), inventory.Balance{OnHand: 7, Available: 7})
	if n := e.stocktakeLedger(s.ID); n != 0 {
		t.Fatalf("có %d dòng sổ kiểm kho, mong 0", n)
	}
}

// TestStocktake_ShortageKeepsHolds (KH07): on_hand 5, held 4 (2 + 2), đếm 2 → on_hand 2, held giữ nguyên, giữ hàng vẫn
// held, Shortages có available −2, một lệnh inventory.shortage_alert.
func TestStocktake_ShortageKeepsHolds(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(5)
	ids, err := e.reserve(sysActor(), e.line(v, 2), e.line(v, 2))
	if err != nil {
		t.Fatalf("Reserve: %v", err)
	}
	s := e.mustStart()
	e.mustCount(s.ID, v, 2)
	_, ls := e.getStocktake(s.ID)
	if len(ls) != 1 || ls[0].Delta != -3 || ls[0].AvailableAfter != -2 {
		t.Fatalf("xem trước sai: %+v", ls)
	}
	r, err := e.applyStocktake(s.ID)
	if err != nil {
		t.Fatalf("ApplyStocktake: %v", err)
	}
	want(t, e.balance(v), inventory.Balance{OnHand: 2, Held: 4, Available: -2})
	for _, id := range ids {
		if st := e.reservationState(id); st != inventory.StateHeld {
			t.Fatalf("giữ hàng %v thành %s", id, st)
		}
	}
	if r.Adjusted != 1 || len(r.Shortages) != 1 || r.Shortages[0].VariantID != v || r.Shortages[0].Available != -2 {
		t.Fatalf("kết quả sai: %+v", r)
	}
	if n := e.shortageJobs(s.ID); n != 1 {
		t.Fatalf("có %d lệnh cảnh báo thiếu, mong 1", n)
	}
	if n := e.count("SELECT count(*) FROM inventory.stock_ledger WHERE doc_type = 'stocktake' AND doc_id = $1 AND bucket = 'on_hand' AND delta = -3", s.ID); n != 1 {
		t.Fatalf("sổ kiểm kho: %d dòng −3, mong 1", n)
	}
	if n := e.count("SELECT count(*) FROM platform.domain_events WHERE topic = 'stock.changed' AND aggregate_id = $1",
		v.String()+":"+e.warehouse.String()); n < 1 {
		t.Fatal("không có stock.changed")
	}
}

// Đếm thừa: on_hand 5, đếm 6 → on_hand 6, sổ stocktake +1; không thiếu → không có lệnh cảnh báo.
func TestStocktake_Overcount(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(5)
	s := e.mustStart()
	e.mustCount(s.ID, v, 6)
	r, err := e.applyStocktake(s.ID)
	if err != nil {
		t.Fatalf("ApplyStocktake: %v", err)
	}
	want(t, e.balance(v), inventory.Balance{OnHand: 6, Available: 6})
	if r.Adjusted != 1 || len(r.Shortages) != 0 {
		t.Fatalf("kết quả sai: %+v", r)
	}
	if n := e.count("SELECT count(*) FROM inventory.stock_ledger WHERE doc_type = 'stocktake' AND doc_id = $1 AND delta = 1", s.ID); n != 1 {
		t.Fatalf("sổ: %d dòng +1, mong 1", n)
	}
	if n := e.shortageJobs(s.ID); n != 0 {
		t.Fatalf("có %d lệnh cảnh báo, mong 0", n)
	}
}

// Biến thể chưa có dòng số dư: đếm 3 → expected 0, áp dụng → on_hand 3.
func TestStocktake_NewBalanceRow(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.variants(1)[0]
	s := e.mustStart()
	if l := e.mustCount(s.ID, v, 3); l.ExpectedOnShelf != 0 || l.Delta != 3 {
		t.Fatalf("dòng đếm sai: %+v", l)
	}
	if _, err := e.applyStocktake(s.ID); err != nil {
		t.Fatalf("ApplyStocktake: %v", err)
	}
	want(t, e.balance(v), inventory.Balance{OnHand: 3, Available: 3})
}

// Hàng bị xuất sau lúc đếm, áp dụng sẽ làm phần trên kệ âm → cả phiên không áp, *InsufficientError, không ghi gì.
func TestStocktake_ApplyWouldGoNegative(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(5)
	s := e.mustStart()
	e.mustCount(s.ID, v, 1) // delta −4
	d := e.newDoc(inventory.DocumentInput{Kind: inventory.KindExport}, line(v, 3))
	if _, err := e.post(d, staffActor()); err != nil {
		t.Fatalf("PostDocument: %v", err)
	}
	_, err := e.applyStocktake(s.ID)
	if ie, ok := errors.AsType[*inventory.InsufficientError](err); !ok || ie.VariantID != v || ie.Available != 2 {
		t.Fatalf("mong InsufficientError (có 2), có %v", err)
	}
	want(t, e.balance(v), inventory.Balance{OnHand: 2, Available: 2})
	if st, _ := e.getStocktake(s.ID); st.Status != inventory.StocktakeOpen {
		t.Fatalf("phiên thành %s", st.Status)
	}
}

// Áp dụng hai lần song song cùng version → một thành công, một ErrStocktakeNotOpen; sổ chỉ có dòng của một lần.
func TestStocktake_ApplyTwiceConcurrent(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(5)
	s := e.mustStart()
	e.mustCount(s.ID, v, 3)
	cur, _ := e.getStocktake(s.ID)
	errs := make([]error, 2)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() { _, errs[i] = e.applyAt(s.ID, cur.Version) })
	}
	wg.Wait()
	ok, notOpen := 0, 0
	for _, err := range errs {
		switch {
		case err == nil:
			ok++
		case errors.Is(err, inventory.ErrStocktakeNotOpen):
			notOpen++
		default:
			t.Fatalf("lỗi lạ: %v", err)
		}
	}
	if ok != 1 || notOpen != 1 {
		t.Fatalf("thành công %d, không còn mở %d", ok, notOpen)
	}
	if n := e.stocktakeLedger(s.ID); n != 1 {
		t.Fatalf("sổ có %d dòng, mong 1", n)
	}
	want(t, e.balance(v), inventory.Balance{OnHand: 3, Available: 3})
}

func TestStocktake_Cancel(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(5)
	s := e.mustStart()
	e.mustCount(s.ID, v, 1)
	cur, _ := e.getStocktake(s.ID)
	if err := e.cancelStocktake(s.ID, cur.Version-1); !errors.Is(err, inventory.ErrVersionConflict) {
		t.Fatalf("version cũ: mong ErrVersionConflict, có %v", err)
	}
	if err := e.cancelStocktake(s.ID, cur.Version); err != nil {
		t.Fatalf("CancelStocktake: %v", err)
	}
	if got, _ := e.getStocktake(s.ID); got.Status != inventory.StocktakeCancelled {
		t.Fatalf("trạng thái %s", got.Status)
	}
	want(t, e.balance(v), inventory.Balance{OnHand: 5, Available: 5})
	if _, err := e.recordCount(s.ID, v, 2, nil); !errors.Is(err, inventory.ErrStocktakeNotOpen) {
		t.Fatalf("đếm sau hủy: mong ErrStocktakeNotOpen, có %v", err)
	}
	// Sau khi hủy mở được phiên mới; phiên đã áp dụng thì không hủy được.
	s2 := e.mustStart()
	if _, err := e.applyStocktake(s2.ID); err != nil {
		t.Fatalf("áp dụng phiên rỗng: %v", err)
	}
	got, _ := e.getStocktake(s2.ID)
	if err := e.cancelStocktake(s2.ID, got.Version); !errors.Is(err, inventory.ErrStocktakeNotOpen) {
		t.Fatalf("hủy phiên đã áp dụng: mong ErrStocktakeNotOpen, có %v", err)
	}
	if _, err := e.applyAt(s2.ID, got.Version); !errors.Is(err, inventory.ErrStocktakeNotOpen) {
		t.Fatalf("áp dụng lại: mong ErrStocktakeNotOpen, có %v", err)
	}
}

// Một kho có nhiều phiên kiểm thường cùng mở; hủy hay áp dụng phiên này không đụng phiên kia.
func TestStocktake_ManyOpenPerWarehouse(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	a, b, c := e.mustStart(), e.mustStart(), e.mustStart()
	if !strings.HasPrefix(a.Code, "KK-") || a.Code == b.Code || b.Code == c.Code || a.WarehouseID != e.warehouse {
		t.Fatalf("phiên sai: %+v %+v %+v", a, b, c)
	}
	if err := e.cancelStocktake(a.ID, a.Version); err != nil {
		t.Fatalf("CancelStocktake: %v", err)
	}
	if _, err := e.applyStocktake(b.ID); err != nil {
		t.Fatalf("ApplyStocktake: %v", err)
	}
	for id, st := range map[uuid.UUID]string{
		a.ID: inventory.StocktakeCancelled, b.ID: inventory.StocktakeApplied, c.ID: inventory.StocktakeOpen,
	} {
		if got, _ := e.getStocktake(id); got.Status != st {
			t.Fatalf("phiên %s: %s, mong %s", id, got.Status, st)
		}
	}
}

// Tồn 10, hai phiên cùng đếm một mã trước khi bù trừ → bù trừ cả hai ra số đếm của phiên sau, không trừ hai lần; hàng
// xuất giữa hai lần vẫn được trừ; phiên đếm sau khi phiên kia đã bù trừ không cộng ngược lại.
func TestStocktake_TwoOpenSameVariant(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	for _, c := range []struct {
		name                   string
		first, second          int32
		export                 int32
		countSecondAfterFirst  bool
		wantDelta, wantOnHand2 int32
	}{
		{"cùng đếm 8", 8, 8, 0, false, 0, 8},
		{"phiên hai đếm 7", 8, 7, 0, false, -1, 7},
		{"xuất 1 giữa hai lần", 8, 8, 1, false, 0, 7},
		{"đếm thừa rồi thiếu", 12, 9, 0, false, -3, 9},
		{"đếm lại sau khi bù trừ", 8, 7, 0, true, -1, 7},
	} {
		v := e.stock(10)
		a, b := e.mustStart(), e.mustStart()
		e.mustCount(a.ID, v, c.first)
		if !c.countSecondAfterFirst {
			e.mustCount(b.ID, v, c.second)
		}
		if _, err := e.applyStocktake(a.ID); err != nil {
			t.Fatalf("%s: bù trừ phiên một: %v", c.name, err)
		}
		want(t, e.balance(v), inventory.Balance{OnHand: c.first, Available: c.first})
		if c.countSecondAfterFirst {
			e.mustCount(b.ID, v, c.second)
		}
		if c.export > 0 {
			d := e.newDoc(inventory.DocumentInput{Kind: inventory.KindExport}, line(v, c.export))
			if _, err := e.post(d, staffActor()); err != nil {
				t.Fatalf("%s: PostDocument: %v", c.name, err)
			}
		}
		if got := e.lineDelta(b.ID, v); got != c.wantDelta {
			t.Fatalf("%s: phiên hai xem trước lệch %d, mong %d", c.name, got, c.wantDelta)
		}
		if _, err := e.applyStocktake(b.ID); err != nil {
			t.Fatalf("%s: bù trừ phiên hai: %v", c.name, err)
		}
		want(t, e.balance(v), inventory.Balance{OnHand: c.wantOnHand2, Available: c.wantOnHand2})
		if msg := e.checkLedgerAndHolds(v); msg != "" {
			t.Fatalf("%s: %s", c.name, msg)
		}
	}
}

// lineDelta trả Lệch của biến thể v ở phiên id (GetStocktake) và đòi danh sách phiên ra cùng số (phiên đếm một mã).
func (e *invEnv) lineDelta(id, v uuid.UUID) int32 {
	e.t.Helper()
	_, ls := e.getStocktake(id)
	if len(ls) != 1 || ls[0].VariantID != v {
		e.t.Fatalf("mong một dòng của %s, có %+v", v, ls)
	}
	var page []inventory.StocktakeSummary
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		page, _, err = inventory.ListStocktakes(e.t.Context(), tx, inventory.StocktakeFilter{AllWarehouses: true, Limit: 200})
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("ListStocktakes: %v", err)
	}
	for _, s := range page {
		if s.ID != id {
			continue
		}
		if s.UnitsDelta != ls[0].Delta || (s.LinesDiff == 1) != (ls[0].Delta != 0) || s.LinesCounted != 1 {
			e.t.Fatalf("danh sách khác phiếu: %+v, dòng %+v", s, ls[0])
		}
		return ls[0].Delta
	}
	e.t.Fatalf("danh sách thiếu phiên %s", id)
	return 0
}

// Lệch của phiên đã bù trừ đọc từ sổ nên không đổi sau khi phiên khác bù trừ; phiên đã hủy giữ Lệch lúc đếm.
func TestStocktake_DiffAfterApply(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(10)
	a, b, c := e.mustStart(), e.mustStart(), e.mustStart()
	e.mustCount(a.ID, v, 8)
	e.mustCount(b.ID, v, 7)
	e.mustCount(c.ID, v, 9)
	cur, _ := e.getStocktake(c.ID)
	if err := e.cancelStocktake(c.ID, cur.Version); err != nil {
		t.Fatalf("CancelStocktake: %v", err)
	}
	check := func(step string, wantA, wantB int32) {
		t.Helper()
		if gotA, gotB, gotC := e.lineDelta(a.ID, v), e.lineDelta(b.ID, v), e.lineDelta(c.ID, v); gotA != wantA || gotB != wantB || gotC != -1 {
			t.Fatalf("%s: lệch %d, %d, %d, mong %d, %d, -1", step, gotA, gotB, gotC, wantA, wantB)
		}
	}
	check("chưa bù trừ", -2, -3)
	if _, err := e.applyStocktake(a.ID); err != nil {
		t.Fatalf("bù trừ phiên một: %v", err)
	}
	check("sau phiên một", -2, -1)
	if _, err := e.applyStocktake(b.ID); err != nil {
		t.Fatalf("bù trừ phiên hai: %v", err)
	}
	check("sau phiên hai", -2, -1)
	want(t, e.balance(v), inventory.Balance{OnHand: 7, Available: 7})
}

// Dòng đếm trước migration 0807 (applied_before trống) tính như cũ: chênh = đếm − tồn lúc đếm, bỏ qua phiên khác.
func TestStocktake_LineWithoutAppliedBefore(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(10)
	a, b := e.mustStart(), e.mustStart()
	e.mustCount(a.ID, v, 9)
	e.mustCount(b.ID, v, 8)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE inventory.stocktake_lines SET applied_before = NULL WHERE stocktake_id = $1", b.ID)
		return err //nolint:wrapcheck // test
	})
	if _, err := e.applyStocktake(a.ID); err != nil {
		t.Fatalf("bù trừ phiên một: %v", err)
	}
	if got := e.lineDelta(b.ID, v); got != -2 {
		t.Fatalf("lệch dòng cũ %d, mong -2", got)
	}
	if _, err := e.applyStocktake(b.ID); err != nil {
		t.Fatalf("bù trừ phiên hai: %v", err)
	}
	want(t, e.balance(v), inventory.Balance{OnHand: 7, Available: 7})
}

// Hai phiên cùng các mã bù trừ song song → như chạy lần lượt: mọi mã ra số đếm của cùng một phiên (phiên chạy sau).
// Lượt chẵn: mã đã có số dư, canh khóa số dư trước khi đọc tổng bù trừ. Lượt lẻ: mã chưa có dòng số dư, canh việc chèn
// dòng 0. Không trộn hai loại: câu chèn dòng thiếu tự xếp hàng hai phiên, che mất việc thiếu khóa.
func TestStocktake_ConcurrentApplies(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	for round := range 10 {
		vs := []uuid.UUID{e.stock(10), e.stock(10)}
		if round%2 == 1 {
			vs = e.variants(2)
		}
		ss := []inventory.Stocktake{e.mustStart(), e.mustStart()}
		for _, v := range vs {
			e.mustCount(ss[0].ID, v, 8)
			e.mustCount(ss[1].ID, v, 7)
		}
		errs := make([]error, len(ss))
		var wg sync.WaitGroup
		for i, s := range ss {
			cur, _ := e.getStocktake(s.ID)
			wg.Go(func() { _, errs[i] = e.applyAt(s.ID, cur.Version) })
		}
		wg.Wait()
		if err := errors.Join(errs...); err != nil {
			t.Fatalf("lượt %d: %v", round, err)
		}
		last := e.balance(vs[0]).OnHand
		if last != 7 && last != 8 {
			t.Fatalf("lượt %d: tồn %d, mong 7 hoặc 8", round, last)
		}
		for _, v := range vs {
			want(t, e.balance(v), inventory.Balance{OnHand: last, Available: last})
			if msg := e.checkLedgerAndHolds(v); msg != "" {
				t.Fatalf("lượt %d: %s", round, msg)
			}
		}
	}
}

// Kho đang có phiên mở sổ mở → không mở được phiên thường; hủy phiên mở sổ thì mở được.
func TestStocktake_BlockedByOpening(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	o := e.mustCreateOpening(e.warehouse)
	if _, err := e.startStocktake(); !errors.Is(err, inventory.ErrStocktakeOpen) {
		t.Fatalf("mong ErrStocktakeOpen, có %v", err)
	}
	if err := e.cancelStocktake(o.ID, o.Version); err != nil {
		t.Fatalf("CancelStocktake: %v", err)
	}
	e.mustStart()
}

// Kho đã đóng không mở được phiên; kho của tenant khác → ErrNotFound.
func TestStocktake_WarehouseChecks(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	other := newInvEnvOn(t, e.staff, "B")
	err := e.app(func(tx pgx.Tx) error {
		_, err := inventory.StartStocktake(t.Context(), tx, other.warehouse, staffActor())
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, inventory.ErrNotFound) {
		t.Fatalf("kho tenant khác: mong ErrNotFound, có %v", err)
	}
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE inventory.warehouses SET status = 'closed' WHERE id = $1", e.warehouse)
		return err //nolint:wrapcheck // test
	})
	if _, err := e.startStocktake(); !errors.Is(err, inventory.ErrInvalidInput) {
		t.Fatalf("kho đóng: mong ErrInvalidInput, có %v", err)
	}
}

func TestRecordCount_Rules(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(5)
	s := e.mustStart()
	if _, err := e.recordCount(s.ID, v, -1, nil); !errors.Is(err, inventory.ErrInvalidInput) {
		t.Fatalf("số âm: mong ErrInvalidInput, có %v", err)
	}
	if _, err := e.recordCount(s.ID, uuid.New(), 1, nil); !errors.Is(err, inventory.ErrInvalidInput) {
		t.Fatalf("biến thể không có: mong ErrInvalidInput, có %v", err)
	}
	if _, err := e.recordCount(uuid.New(), v, 1, nil); !errors.Is(err, inventory.ErrNotFound) {
		t.Fatalf("phiên không có: mong ErrNotFound, có %v", err)
	}
	l := e.mustCount(s.ID, v, 4)
	if l.Version != 1 || l.Delta != -1 {
		t.Fatalf("dòng sai: %+v", l)
	}
	// Ghi lại phải gửi đúng version của dòng; ghi lại chụp lại số dư.
	if _, err := e.recordCount(s.ID, v, 3, nil); !errors.Is(err, inventory.ErrVersionConflict) {
		t.Fatalf("ghi lại không version: mong ErrVersionConflict, có %v", err)
	}
	stale := int64(7)
	if _, err := e.recordCount(s.ID, v, 3, &stale); !errors.Is(err, inventory.ErrVersionConflict) {
		t.Fatalf("version sai: mong ErrVersionConflict, có %v", err)
	}
	e.seed(v, 2) // on_hand 7
	l2, err := e.recordCount(s.ID, v, 6, &l.Version)
	if err != nil {
		t.Fatalf("ghi lại: %v", err)
	}
	if l2.Version != 2 || l2.ExpectedOnShelf != 7 || l2.Delta != -1 || l2.Counted != 6 {
		t.Fatalf("ghi lại sai: %+v", l2)
	}
	// Đếm tăng version phiên: áp dụng với version trước lần đếm → ErrVersionConflict.
	st, _ := e.getStocktake(s.ID)
	if _, err := e.applyAt(s.ID, st.Version-1); !errors.Is(err, inventory.ErrVersionConflict) {
		t.Fatalf("áp dụng version cũ: mong ErrVersionConflict, có %v", err)
	}
}

type fakeNotifier struct {
	key, severity, text string
	err                 error
}

func (f *fakeNotifier) Notify(_ context.Context, key, severity, text string) error {
	f.key, f.severity, f.text = key, severity, text
	return f.err
}

// Lệnh cảnh báo: khóa stock-shortage:<id>, mức normal, văn bản chỉ có mã phiếu và số mã hàng (không tên mẫu, SĐT);
// Notify lỗi → not_sent (tự gửi lại).
func TestShortageAlertCommand(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(5)
	if _, err := e.reserve(sysActor(), e.line(v, 4)); err != nil {
		t.Fatalf("Reserve: %v", err)
	}
	s := e.mustStart()
	e.mustCount(s.ID, v, 2)
	if _, err := e.applyStocktake(s.ID); err != nil {
		t.Fatalf("ApplyStocktake: %v", err)
	}
	var payload json.RawMessage
	var kind string
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT kind, payload FROM platform.jobs WHERE dedupe_key = $1", s.ID.String()).
			Scan(&kind, &payload)
	})
	n := &fakeNotifier{}
	cmd := inventory.NewShortageAlertCommand(n, nil)
	if cmd.Kind().Name != kind || cmd.Kind().Policy.Mode != queue.ModeCommand || !cmd.AutoRetryNotSent() {
		t.Fatalf("Kind sai: %+v (việc %s)", cmd.Kind(), kind)
	}
	out, err := cmd.Execute(t.Context(), queue.Job{Kind: kind, Payload: payload, TenantID: &e.tenant})
	if err != nil || out.Status != commands.StatusDone {
		t.Fatalf("Execute: %+v, %v", out, err)
	}
	wantText := "Kiểm kho " + s.Code + ": 1 mã hàng thiếu so với phần đang giữ"
	if n.key != "stock-shortage:"+s.ID.String() || n.severity != "normal" || n.text != wantText {
		t.Fatalf("cảnh báo sai: %+v", n)
	}
	if strings.Contains(n.text, "Áo thử") {
		t.Fatal("văn bản cảnh báo có tên mẫu")
	}
	n.err = errors.New("telegram hỏng")
	if out, err := cmd.Execute(t.Context(), queue.Job{Kind: kind, Payload: payload}); err != nil ||
		out.Status != commands.StatusNotSent || out.RetryAfter != 0 {
		t.Fatalf("Notify lỗi: mong not_sent, có %+v, %v", out, err)
	}
	// Telegram 429: chờ đúng thời gian Telegram yêu cầu (04 mục 5.3).
	n.err = fmt.Errorf("gửi: %w", &observability.TelegramRetryError{After: 7 * time.Second})
	if out, err := cmd.Execute(t.Context(), queue.Job{Kind: kind, Payload: payload}); err != nil ||
		out.Status != commands.StatusNotSent || out.RetryAfter != 7*time.Second {
		t.Fatalf("Telegram 429: mong not_sent chờ 7s, có %+v, %v", out, err)
	}
}
