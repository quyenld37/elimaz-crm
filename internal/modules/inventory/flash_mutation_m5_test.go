package inventory_test

import (
	"context"
	"errors"
	"math"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
)

// Test bắt đột biến của vùng cao M5 trong inventory (Task 221, mutation testing đóng mốc M5): TakeFlashUnits,
// HoldFlashUnits, ReleaseFlashUnits, MarkFlashSold trước đây chỉ được test của gói order gọi; biên của LockFlashStock và
// AddFlashUnits.

// scheduledFlash: biến thể có 10 tồn, món flash qty suất đã giữ cho đợt (ReserveForFlash).
func (e *invEnv) scheduledFlash(qty int) (uuid.UUID, inventory.FlashItemRef) {
	e.t.Helper()
	v := e.stock(10)
	r := e.flashItem(v, qty)
	if err := e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
		return w.ReserveForFlash(ctx, tx, r, sysActor())
	}); err != nil {
		e.t.Fatalf("giữ cho đợt: %v", err)
	}
	return v, r
}

// takeAndHold lấy qty đơn vị của món r và giữ cho một dòng đơn mới; trả mã dòng đơn.
func (e *invEnv) takeAndHold(v uuid.UUID, r inventory.FlashItemRef, qty int) uuid.UUID {
	e.t.Helper()
	line, err := e.orderItem(v)
	if err != nil {
		e.t.Fatal(err)
	}
	if err := e.app(func(tx pgx.Tx) error {
		ctx := e.t.Context()
		ids, ok, err := inventory.TakeFlashUnits(ctx, tx, r.ItemID, qty)
		if err != nil || !ok {
			return errors.Join(err, errors.New("không lấy đủ đơn vị"))
		}
		return inventory.HoldFlashUnits(ctx, tx, ids, line, v, e.warehouse, qty, time.Now().Add(10*time.Minute))
	}); err != nil {
		e.t.Fatalf("lấy và giữ %d đơn vị: %v", qty, err)
	}
	return line
}

// wantTake lấy qty đơn vị của món item trong tx và kiểm số đơn vị lấy được, cờ còn đơn vị trống khác.
func wantTake(t *testing.T, tx pgx.Tx, item uuid.UUID, qty, wantN int, wantOK bool) {
	t.Helper()
	ids, ok, err := inventory.TakeFlashUnits(t.Context(), tx, item, qty)
	if err != nil || ok != wantOK || len(ids) != wantN {
		t.Errorf("lấy %d: %d đơn vị, %v, %v; muốn %d, %v", qty, len(ids), ok, err, wantN, wantOK)
	}
}

func TestMutM5_TakeFlashUnits(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	_, r := e.scheduledFlash(3)
	if err := e.app(func(tx pgx.Tx) error {
		for _, qty := range []int{0, -1, math.MaxInt32 + 1} {
			if _, _, err := inventory.TakeFlashUnits(t.Context(), tx, r.ItemID, qty); !errors.Is(err, inventory.ErrInvalidInput) {
				t.Errorf("qty %d: %v, muốn ErrInvalidInput", qty, err)
			}
		}
		wantTake(t, tx, r.ItemID, 2, 2, true)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	// Thiếu, không còn đơn vị trống nào khác → (3 đơn vị, false); qty = MaxInt32 vẫn là đầu vào hợp lệ.
	for _, qty := range []int{5, math.MaxInt32} {
		if err := e.app(func(tx pgx.Tx) error {
			wantTake(t, tx, r.ItemID, qty, 3, false)
			return nil
		}); err != nil {
			t.Fatal(err)
		}
	}
	// Một tx khác đang khóa 1 đơn vị → lấy 3 chỉ được 2, còn đơn vị trống khác (đang bị khóa) → true.
	if err := e.app(func(holder pgx.Tx) error {
		wantTake(t, holder, r.ItemID, 1, 1, true)
		return e.app(func(tx pgx.Tx) error {
			wantTake(t, tx, r.ItemID, 3, 2, true)
			return nil
		})
	}); err != nil {
		t.Fatal(err)
	}
}

func TestMutM5_HoldFlashUnits(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v, r := e.scheduledFlash(3)
	heldBefore := e.balance(v).Held
	line, err := e.orderItem(v)
	if err != nil {
		t.Fatal(err)
	}
	exp := time.Now().Add(10 * time.Minute)
	if err := e.app(func(tx pgx.Tx) error {
		ctx := t.Context()
		ids, _, err := inventory.TakeFlashUnits(ctx, tx, r.ItemID, 2)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		bad := map[string]func() error{
			"qty khác số đơn vị": func() error { return inventory.HoldFlashUnits(ctx, tx, ids, line, v, e.warehouse, 1, exp) },
			"qty 0":              func() error { return inventory.HoldFlashUnits(ctx, tx, ids[:0], line, v, e.warehouse, 0, exp) },
			"dòng đơn rỗng":      func() error { return inventory.HoldFlashUnits(ctx, tx, ids, uuid.Nil, v, e.warehouse, 2, exp) },
			"biến thể rỗng":      func() error { return inventory.HoldFlashUnits(ctx, tx, ids, line, uuid.Nil, e.warehouse, 2, exp) },
			"kho rỗng":           func() error { return inventory.HoldFlashUnits(ctx, tx, ids, line, v, uuid.Nil, 2, exp) },
		}
		for name, fn := range bad {
			if err := fn(); !errors.Is(err, inventory.ErrInvalidInput) {
				t.Errorf("%s: %v, muốn ErrInvalidInput", name, err)
			}
		}
		return inventory.HoldFlashUnits(ctx, tx, ids, line, v, e.warehouse, 2, exp)
	}); err != nil {
		t.Fatalf("giữ 2 đơn vị: %v", err)
	}
	if h, a := e.units(r.ItemID, "held"), e.units(r.ItemID, "available"); h != 2 || a != 1 {
		t.Fatalf("giữ %d, trống %d; muốn 2, 1", h, a)
	}
	if n := e.count(`SELECT coalesce(sum(quantity), 0) FROM inventory.stock_reservations
		WHERE order_item_id = $1 AND state = 'held'`, line); n != 2 {
		t.Fatalf("giữ hàng của dòng đơn %d, muốn 2", n)
	}
	if b := e.balance(v); b.Held != heldBefore {
		t.Fatalf("held %d, muốn không đổi %d", b.Held, heldBefore)
	}
	// Đơn vị đã held (không còn available) → ErrStateConflict.
	held := e.count(`SELECT count(*) FROM inventory.flash_sale_units WHERE order_item_id = $1`, line)
	line2, err := e.orderItem(v)
	if err != nil {
		t.Fatal(err)
	}
	err = e.app(func(tx pgx.Tx) error {
		var ids []uuid.UUID
		rows, err := tx.Query(t.Context(), `SELECT id FROM inventory.flash_sale_units WHERE order_item_id = $1`, line)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if ids, err = pgx.CollectRows(rows, pgx.RowTo[uuid.UUID]); err != nil {
			return err //nolint:wrapcheck // test
		}
		return inventory.HoldFlashUnits(t.Context(), tx, ids, line2, v, e.warehouse, held, exp)
	})
	if !errors.Is(err, inventory.ErrStateConflict) {
		t.Fatalf("giữ đơn vị đã held: %v, muốn ErrStateConflict", err)
	}
}

func TestMutM5_ReleaseFlashUnits(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v, r := e.scheduledFlash(4)
	heldBefore := e.balance(v).Held
	release := func(line uuid.UUID, reason string, reopen bool) (int, error) {
		var n int
		err := e.app(func(tx pgx.Tx) error {
			var err error
			n, err = inventory.ReleaseFlashUnits(t.Context(), tx, line, reason, reopen)
			return err //nolint:wrapcheck // test
		})
		return n, err
	}
	for _, c := range []struct {
		line   uuid.UUID
		reason string
	}{{uuid.Nil, "draft_expired"}, {uuid.New(), "Sai Mẫu"}, {uuid.New(), ""}} {
		if _, err := release(c.line, c.reason, true); !errors.Is(err, inventory.ErrInvalidInput) {
			t.Errorf("%v %q: %v, muốn ErrInvalidInput", c.line, c.reason, err)
		}
	}
	// Đợt còn mở: 2 đơn vị → available, giữ hàng released, held không đổi.
	open := e.takeAndHold(v, r, 2)
	if n, err := release(open, "draft_expired", true); err != nil || n != 2 {
		t.Fatalf("nhả khi đợt mở: %d, %v; muốn 2", n, err)
	}
	if a, h := e.units(r.ItemID, "available"), e.units(r.ItemID, "held"); a != 4 || h != 0 {
		t.Fatalf("trống %d, giữ %d; muốn 4, 0", a, h)
	}
	if n := e.count(`SELECT count(*) FROM inventory.stock_reservations WHERE order_item_id = $1 AND state = 'released'
		AND release_reason = 'draft_expired'`, open); n != 1 {
		t.Fatalf("giữ hàng released của dòng đơn: %d, muốn 1", n)
	}
	if b := e.balance(v); b.Held != heldBefore {
		t.Fatalf("held %d, muốn không đổi %d", b.Held, heldBefore)
	}
	// Dòng đơn không có giữ hàng: không đổi gì, trả 0.
	if n, err := release(uuid.New(), "draft_expired", true); err != nil || n != 0 {
		t.Fatalf("dòng đơn lạ: %d, %v; muốn 0", n, err)
	}
	// Đợt đã đóng: đơn vị held → released; đơn vị sold giữ nguyên.
	closed := e.takeAndHold(v, r, 1)
	sold := e.takeAndHold(v, r, 1)
	if err := e.app(func(tx pgx.Tx) error { return inventory.MarkFlashSold(t.Context(), tx, sold) }); err != nil {
		t.Fatalf("bán: %v", err)
	}
	if n, err := release(closed, "sale_closed", false); err != nil || n != 1 {
		t.Fatalf("nhả khi đợt đóng: %d, %v; muốn 1", n, err)
	}
	if n, err := release(sold, "sale_closed", false); err != nil || n != 0 {
		t.Fatalf("nhả đơn vị đã bán khi đợt đóng: %d, %v; muốn 0", n, err)
	}
	if rl, s := e.units(r.ItemID, "released"), e.units(r.ItemID, "sold"); rl != 1 || s != 1 {
		t.Fatalf("đã trả %d, đã bán %d; muốn 1, 1", rl, s)
	}
}

func TestMutM5_MarkFlashSold(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v, r := e.scheduledFlash(2)
	mark := func(line uuid.UUID) error {
		return e.app(func(tx pgx.Tx) error { return inventory.MarkFlashSold(t.Context(), tx, line) })
	}
	if err := mark(uuid.New()); !errors.Is(err, inventory.ErrStateConflict) {
		t.Fatalf("dòng đơn không giữ: %v, muốn ErrStateConflict", err)
	}
	line := e.takeAndHold(v, r, 2)
	if err := mark(line); err != nil {
		t.Fatalf("bán: %v", err)
	}
	if s, h := e.units(r.ItemID, "sold"), e.units(r.ItemID, "held"); s != 2 || h != 0 {
		t.Fatalf("đã bán %d, giữ %d; muốn 2, 0", s, h)
	}
	if err := mark(line); !errors.Is(err, inventory.ErrStateConflict) {
		t.Fatalf("bán lần hai: %v, muốn ErrStateConflict", err)
	}
}

// Biên của LockFlashStock (có thể bán đúng bằng số cần → không thiếu) và của AddFlashUnits (add 0, ngoài int32, món
// rỗng, bước sai mẫu → ErrInvalidInput; add = MaxInt32 là đầu vào hợp lệ → thiếu tồn).
func TestMutM5_FlashBounds(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(5)
	r := e.flashItem(v, 5)
	if err := e.app(func(tx pgx.Tx) error {
		for need, short := range map[int]bool{5: false, 6: true} {
			ref := r
			ref.Quantity = need
			out, err := inventory.LockFlashStock(t.Context(), tx, []inventory.FlashItemRef{ref})
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			if got := len(out) == 1; got != short {
				t.Errorf("cần %d khi có thể bán 5: thiếu = %v, muốn %v (%+v)", need, got, short, out)
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	add := func(ref inventory.FlashItemRef, n int) error {
		return e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
			return w.AddFlashUnits(ctx, tx, ref, n, sysActor())
		})
	}
	noItem, badStep := r, r
	noItem.ItemID = uuid.Nil
	badStep.Step = "Bước Sai"
	for name, err := range map[string]error{
		"add 0": add(r, 0), "add âm": add(r, -1), "add ngoài int32": add(r, math.MaxInt32+1),
		"món rỗng": add(noItem, 1), "bước sai": add(badStep, 1),
	} {
		if !errors.Is(err, inventory.ErrInvalidInput) {
			t.Errorf("%s: %v, muốn ErrInvalidInput", name, err)
		}
	}
	if err := add(r, math.MaxInt32); !errors.Is(err, inventory.ErrInsufficient) {
		t.Errorf("add MaxInt32: %v, muốn ErrInsufficient", err)
	}
}
