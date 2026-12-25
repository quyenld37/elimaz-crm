package inventory_test

import (
	"errors"
	"math/big"
	"testing"

	"github.com/google/uuid"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/inventory"
)

// NextCost với tồn trước > 0 và đã có Giá vốn: lệch giá trị đúng không quá nửa đồng, và nằm giữa Giá vốn cũ và giá phiếu.
func TestNextCost_Nearest(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(rt *rapid.T) {
		before := rapid.Int64Range(1, 1<<40).Draw(rt, "before")
		cost := rapid.Int64Range(0, maxCost).Draw(rt, "cost")
		qty := rapid.Int32Range(1, 1_000_000).Draw(rt, "qty")
		unit := rapid.Int64Range(0, maxCost).Draw(rt, "unit")
		got := inventory.NextCost(before, &cost, qty, unit)
		if got < min(cost, unit) || got > max(cost, unit) {
			rt.Fatalf("%d nằm ngoài [%d, %d]", got, min(cost, unit), max(cost, unit))
		}
		after := big.NewRat(before+int64(qty), 1)
		exact := new(big.Rat).Mul(big.NewRat(before, 1), big.NewRat(cost, 1))
		exact.Add(exact, new(big.Rat).Mul(big.NewRat(int64(qty), 1), big.NewRat(unit, 1)))
		exact.Quo(exact, after)
		// got − 1/2 ≤ đúng < got + 1/2 (nửa đồng làm tròn lên).
		diff := new(big.Rat).Sub(exact, big.NewRat(got, 1))
		if half := big.NewRat(1, 2); diff.Cmp(half) >= 0 || diff.Cmp(new(big.Rat).Neg(half)) < 0 {
			rt.Fatalf("%d lệch %s so với giá trị đúng", got, diff.FloatString(3))
		}
	})
}

// drawDoc sinh loại và dòng của một phiếu nhập (dòng có giá hay không), xuất hoặc điều chỉnh cho hai mã vs, kèm thay đổi
// on_hand của từng mã (nil: mã không có trong phiếu).
func drawDoc(rt *rapid.T, vs []uuid.UUID) (kind string, lines []inventory.DocumentLine, changes [2]*inventory.CostEvent) {
	kind = rapid.SampledFrom([]string{
		inventory.KindImport, inventory.KindImport, inventory.KindExport, inventory.KindAdjust,
	}).Draw(rt, "loại")
	for i, v := range vs {
		if i == 0 && rapid.Bool().Draw(rt, "bỏ mã đầu") {
			continue
		}
		l := line(v, rapid.Int32Range(1, 5).Draw(rt, "số lượng"))
		ev := inventory.CostEvent{Qty: l.Quantity}
		switch {
		case kind == inventory.KindExport:
			ev.Qty = -l.Quantity
		case kind == inventory.KindAdjust && rapid.Bool().Draw(rt, "giảm"):
			l.Quantity, ev.Qty = -l.Quantity, -l.Quantity
		case kind == inventory.KindImport && rapid.IntRange(0, 3).Draw(rt, "có giá") > 0:
			l.UnitCost = new(rapid.Int64Range(0, 1000).Draw(rt, "giá"))
			ev.UnitCost = l.UnitCost
		}
		lines, changes[i] = append(lines, l), &ev
	}
	return kind, lines, changes
}

// Chuỗi phiếu ngẫu nhiên của hai mã ở hai kho: số lưu dần sau mỗi phiếu = số dựng lại từ sổ = ReplayCost của chuỗi thật
// (chỗ dễ sai 4).
func TestAverageCost_ReplayEqualsIncremental(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	whs := []uuid.UUID{e.warehouse, e.secondWarehouse()}
	rapid.Check(t, func(rt *rapid.T) {
		vs := e.variants(2)
		events := make([][]inventory.CostEvent, len(vs))
		for range rapid.IntRange(1, 6).Draw(rt, "phiếu") {
			kind, lines, changes := drawDoc(rt, vs)
			d := e.newDoc(inventory.DocumentInput{Kind: kind, WarehouseID: rapid.SampledFrom(whs).Draw(rt, "kho")}, lines...)
			_, err := e.post(d, staffActor())
			if errors.Is(err, inventory.ErrInsufficient) {
				continue // cả phiếu không ghi
			}
			if err != nil {
				rt.Fatalf("ghi sổ %s: %v", kind, err)
			}
			for i, ev := range changes {
				if ev != nil {
					events[i] = append(events[i], *ev)
				}
			}
		}
		for i, v := range vs {
			if got, want := e.avgCost(v), inventory.ReplayCost(events[i]); showCost(got) != showCost(want) {
				rt.Fatalf("mã %d: Giá vốn lưu %s, tính từ chuỗi %s", i, showCost(got), showCost(want))
			}
		}
		e.wantReplay(vs...)
	})
}
