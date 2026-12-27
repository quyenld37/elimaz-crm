package inventory_test

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
)

// Bán âm (docs/yeu-cau/ban-am.md, Đơn hàng PR 10).

// sell giữ q cái của v bằng dòng được vượt tồn, trả mã giữ hàng và dòng đơn.
func (e *invEnv) sell(v uuid.UUID, q int32) (uuid.UUID, uuid.UUID) {
	e.t.Helper()
	l := e.line(v, q)
	l.AllowNegative = true
	ids, err := e.reserve(sysActor(), l)
	if err != nil {
		e.t.Fatalf("giữ hàng vượt tồn: %v", err)
	}
	return ids[0], l.OrderItemID
}

// soldShort trả biến thể chưa từng nhập kho đã bán và giao xong q cái: tồn −q.
func (e *invEnv) soldShort(q int32) uuid.UUID {
	e.t.Helper()
	v := e.variants(1)[0]
	id, _ := e.sell(v, q)
	e.must("lấy hàng", e.startTransit([]uuid.UUID{id}, sysActor()))
	e.must("giao xong", e.consume([]uuid.UUID{id}, sysActor()))
	want(e.t, e.balance(v), inventory.Balance{OnHand: -q, Available: -q})
	return v
}

// Các ca của docs/yeu-cau/ban-am.md (ca 7 ở TestNegativeStock_Stocktake); cuối cùng đối chiếu sổ không lệch khi có tồn âm.
func TestNegativeStock_Cases(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	bal := func(step string, v uuid.UUID, onHand, held, transit, available int32) {
		t.Helper()
		t.Log(step)
		want(t, e.balance(v), inventory.Balance{OnHand: onHand, Held: held, InTransit: transit, Available: available})
	}
	v := e.variants(1)[0]
	id, _ := e.sell(v, 1)
	bal("ca 1: lên đơn", v, 0, 1, 0, -1)
	e.must("ca 2", e.startTransit([]uuid.UUID{id}, sysActor()))
	bal("ca 2: hãng lấy", v, 0, 0, 1, -1)
	e.must("ca 3", e.consume([]uuid.UUID{id}, sysActor()))
	bal("ca 3: giao xong", v, -1, 0, 0, -1)
	e.posted(inventory.KindImport, e.warehouse, line(v, 5))
	bal("ca 4: nhập 5", v, 4, 0, 0, 4)

	last := e.stock(1)
	e.sell(last, 1)
	e.sell(last, 1)
	bal("ca 5: hai đơn món cuối", last, 1, 2, 0, -1)

	webFirst := e.stock(1)
	if _, err := e.reserve(sysActor(), e.line(webFirst, 1)); err != nil {
		t.Fatalf("ca 6: website trước: %v", err)
	}
	e.sell(webFirst, 1)
	bal("ca 6: website trước, nhân viên sau", webFirst, 1, 2, 0, -1)
	staffFirst := e.stock(1)
	e.sell(staffFirst, 1)
	_, err := e.reserve(sysActor(), e.line(staffFirst, 1))
	wantInsufficient(t, err, staffFirst, 0)
	bal("ca 6: nhân viên trước, website sau", staffFirst, 1, 1, 0, 0)

	cancelled := e.variants(1)[0]
	id, _ = e.sell(cancelled, 1)
	e.must("ca 8", e.release([]uuid.UUID{id}, "order_cancelled"))
	bal("ca 8: hủy đơn", cancelled, 0, 0, 0, 0)

	returned := e.soldShort(1)
	e.must("ca 9", e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
		return w.ReceiveCustomerReturn(ctx, tx, uuid.New(), []inventory.ReturnLine{
			{VariantID: returned, WarehouseID: e.warehouse, Qty: 1},
		}, sysActor())
	}))
	bal("ca 9: khách trả 1 món tốt", returned, 0, 0, 0, 0)

	e.soldShort(2)
	e.wantReconciled("có mã tồn âm")
}

// Ca 7: kiểm kho mã đang âm: tồn chụp −1, đếm 3, bù trừ +4.
func TestNegativeStock_Stocktake(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.soldShort(1)
	s := e.mustStart()
	if l := e.mustCount(s.ID, v, 3); l.ExpectedOnShelf != -1 {
		t.Errorf("tồn chụp lúc đếm = %d, mong −1", l.ExpectedOnShelf)
	}
	if d := e.lineDelta(s.ID, v); d != 4 {
		t.Errorf("bù trừ = %d, mong 4", d)
	}
	if _, err := e.applyStocktake(s.ID); err != nil {
		t.Fatal(err)
	}
	want(t, e.balance(v), inventory.Balance{OnHand: 3, Available: 3})
}

// Cờ lưu ở dòng giữ hàng: đổi số lượng, giao một phần của dòng vượt tồn vẫn được khi đã âm.
func TestNegativeStock_ResizeAndPartial(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(1)
	id, item := e.sell(v, 1)
	e.must("tăng lên 4", e.resize(item, 4, "edit_v2"))
	want(t, e.balance(v), inventory.Balance{OnHand: 1, Held: 4, Available: -3})
	e.must("giảm còn 3", e.resize(item, 3, "edit_v3"))
	e.must("lấy hàng", e.startTransit([]uuid.UUID{id}, sysActor()))
	e.must("giao 2 trong 3", e.consumePartial(inventory.PartialLine{OrderItemID: item, Qty: 2}))
	want(t, e.balance(v), inventory.Balance{OnHand: -1, InTransit: 1, Available: -2})
	e.must("phần còn lại về kho", e.releaseInTransitOf([]uuid.UUID{id}, propOp{}))
	want(t, e.balance(v), inventory.Balance{OnHand: -1, Available: -1})
	e.wantReconciled("sau giao một phần")
}

// Hàng hoàn của hãng bị hỏng, bị thiếu ghi được khi mã đang âm (AllowNegative); không có cờ thì vẫn chặn.
func TestNegativeStock_DamagedAndLoss(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.soldShort(1)
	damage := func(allow bool) error {
		return e.do(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
			return w.MoveToDamaged(ctx, tx, uuid.New(), v, e.warehouse, 1, allow, sysActor())
		})
	}
	loss := inventory.LossLine{VariantID: v, WarehouseID: e.warehouse, Qty: 1}
	wantInsufficient(t, damage(false), v, -1)
	if err := e.recordLoss(uuid.New(), "missing_items", loss); !errors.Is(err, inventory.ErrStateConflict) {
		t.Fatalf("thất lạc không có cờ: %v, mong ErrStateConflict", err)
	}
	e.must("hỏng", damage(true))
	loss.AllowNegative = true
	e.must("thất lạc", e.recordLoss(uuid.New(), "missing_items", loss))
	want(t, e.balance(v), inventory.Balance{OnHand: -2, Damaged: 1, Available: -3})
}

// Dòng không được vượt tồn (website): hết hàng thì không giữ được; đã giữ mà đơn bán âm lấy mất hàng thì hãng lấy hàng
// bị chặn bằng ErrStockShort, không trừ âm.
func TestReserve_WebStillBlocked(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	short := e.soldShort(1)
	_, err := e.reserve(sysActor(), e.line(short, 1))
	wantInsufficient(t, err, short, -1)

	v := e.stock(1)
	web := e.line(v, 1)
	held, err := e.reserve(sysActor(), web)
	if err != nil {
		t.Fatal(err)
	}
	id, _ := e.sell(v, 1)
	e.must("đơn nhân viên lấy hàng trước", e.startTransit([]uuid.UUID{id}, sysActor()))
	if err := e.startTransit(held, sysActor()); !errors.Is(err, inventory.ErrStockShort) {
		t.Errorf("đơn website lấy hàng: %v, mong ErrStockShort", err)
	}
	if err := e.resize(web.OrderItemID, 2, "edit_v2"); !errors.Is(err, inventory.ErrInsufficient) {
		t.Errorf("tăng số lượng đơn website: %v, mong ErrInsufficient", err)
	}
	want(t, e.balance(v), inventory.Balance{OnHand: 1, Held: 1, InTransit: 1, Available: -1})
}

// Đơn website đã được hãng lấy hàng, đơn bán âm cùng món giao xong trước: đơn website vẫn giao xong, tồn xuống âm.
func TestNegativeStock_WebDeliveredAfterPickup(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.stock(1)
	web, err := e.reserve(sysActor(), e.line(v, 1))
	if err != nil {
		t.Fatal(err)
	}
	id, _ := e.sell(v, 1)
	e.must("hãng lấy đơn website", e.startTransit(web, sysActor()))
	e.must("hãng lấy đơn nhân viên", e.startTransit([]uuid.UUID{id}, sysActor()))
	e.must("đơn nhân viên giao xong", e.consume([]uuid.UUID{id}, sysActor()))
	e.must("đơn website giao xong", e.consume(web, sysActor()))
	want(t, e.balance(v), inventory.Balance{OnHand: -1, Available: -1})
	e.wantReconciled("sau khi cả hai đơn giao xong")
}

// Phiếu kho tay làm giảm tồn vẫn bị chặn khi hết hàng, kể cả mã đang âm.
func TestManualExport_StillBlocked(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	for name, v := range map[string]uuid.UUID{"tồn 0": e.stock(1), "tồn âm": e.soldShort(1)} {
		if name == "tồn 0" {
			e.posted(inventory.KindExport, e.warehouse, line(v, 1))
		}
		before := e.balance(v)
		for kind, q := range map[string]int32{
			inventory.KindExport: 1, inventory.KindDamage: 1, inventory.KindAdjust: -1,
		} {
			d := e.newDoc(inventory.DocumentInput{Kind: kind}, line(v, q))
			if _, err := e.post(d, staffActor()); !errors.Is(err, inventory.ErrInsufficient) {
				t.Errorf("%s, phiếu %s: %v, mong ErrInsufficient", name, kind, err)
			}
		}
		want(t, e.balance(v), before)
	}
}

// TestNegativeStock_LedgerMatchesBalance (rapid): như TestInventoryInvariants, nửa số lần giữ hàng được vượt tồn → held,
// in_transit, damaged ≥ 0; sổ = số dư từng ngăn; held, in_transit = tổng giữ hàng (chỉ on_hand và có thể bán được âm).
func TestNegativeStock_LedgerMatchesBalance(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	e.negative = true
	e.checkRandomOps(3, 2)
}
