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

// drawLines sinh dòng của một phiếu loại kind (nhập: dòng có giá hay không; điều chỉnh: tăng hay giảm) cho hai mã vs, kèm
// thay đổi on_hand của từng mã (nil: mã không có trong phiếu).
func drawLines(rt *rapid.T, kind string, vs []uuid.UUID) (lines []inventory.DocumentLine, changes [2]*inventory.CostEvent) {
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
	return lines, changes
}

// propDoc là một phiếu đã ghi sổ của test thuộc tính và số hiện tại của nó theo từng mã (đã xóa: nil hết).
type propDoc struct {
	doc     inventory.Document
	changes [2]*inventory.CostEvent
}

// postRandom ghi sổ một phiếu ngẫu nhiên; nil khi không đủ hàng (cả phiếu không ghi).
func (e *invEnv) postRandom(rt *rapid.T, whs, vs []uuid.UUID) *propDoc {
	kind := rapid.SampledFrom([]string{
		inventory.KindImport, inventory.KindImport, inventory.KindExport, inventory.KindAdjust,
	}).Draw(rt, "loại")
	lines, changes := drawLines(rt, kind, vs)
	d := e.newDoc(inventory.DocumentInput{Kind: kind, WarehouseID: rapid.SampledFrom(whs).Draw(rt, "kho")}, lines...)
	d, err := e.post(d, staffActor())
	if errors.Is(err, inventory.ErrInsufficient) {
		return nil
	}
	if err != nil {
		rt.Fatalf("ghi sổ %s: %v", kind, err)
	}
	return &propDoc{doc: d, changes: changes}
}

// changeRandom sửa hay xóa phiếu nhập, xuất p; không đủ hàng thì phiếu giữ nguyên.
func (e *invEnv) changeRandom(rt *rapid.T, p *propDoc, vs []uuid.UUID) {
	var err error
	var lines []inventory.DocumentLine
	var changes [2]*inventory.CostEvent
	d := p.doc
	if remove := rapid.IntRange(0, 3).Draw(rt, "xóa") == 0; remove {
		if err = e.deletePosted(d); err == nil {
			d.DeletedAt = new(d.CreatedAt)
		}
	} else {
		lines, changes = drawLines(rt, d.Kind, vs)
		d, err = e.editPosted(d, lines...)
	}
	if errors.Is(err, inventory.ErrInsufficient) {
		return
	}
	if err != nil {
		rt.Fatalf("sửa phiếu %s: %v", p.doc.Kind, err)
	}
	p.doc, p.changes = d, changes
}

// stepRandom sửa hay xóa một phiếu cũ, hoặc ghi sổ phiếu mới; trả các phiếu đã ghi sổ theo thứ tự.
func (e *invEnv) stepRandom(rt *rapid.T, docs []*propDoc, whs, vs []uuid.UUID) []*propDoc {
	var editable []*propDoc
	for _, p := range docs {
		if p.doc.Kind != inventory.KindAdjust && p.doc.DeletedAt == nil {
			editable = append(editable, p)
		}
	}
	if len(editable) > 0 && rapid.IntRange(0, 2).Draw(rt, "sửa phiếu cũ") == 0 {
		e.changeRandom(rt, rapid.SampledFrom(editable).Draw(rt, "phiếu"), vs)
		return docs
	}
	if p := e.postRandom(rt, whs, vs); p != nil {
		docs = append(docs, p)
	}
	return docs
}

// checkModel so Giá vốn lưu và tồn của mã thứ i với số tính từ chuỗi phiếu docs.
func (e *invEnv) checkModel(rt *rapid.T, docs []*propDoc, i int, v uuid.UUID) {
	var events []inventory.CostEvent
	var onHand int32
	for _, p := range docs {
		if ev := p.changes[i]; ev != nil {
			events, onHand = append(events, *ev), onHand+ev.Qty
		}
	}
	if got, want := e.avgCost(v), inventory.ReplayCost(events); showCost(got) != showCost(want) {
		rt.Fatalf("mã %d: Giá vốn lưu %s, tính từ chuỗi %s", i, showCost(got), showCost(want))
	}
	if got := e.totalOnHand(v); got != int(onHand) {
		rt.Fatalf("mã %d: tồn %d, tính từ chuỗi %d", i, got, onHand)
	}
}

// Chuỗi ghi sổ, sửa, xóa phiếu ngẫu nhiên của hai mã ở hai kho: số lưu dần sau mỗi bước = số dựng lại từ sổ = ReplayCost
// của chuỗi thật, phiếu đã sửa tính theo số mới ở đúng chỗ cũ, phiếu đã xóa bỏ hẳn (chỗ dễ sai 4). Sổ luôn khớp số dư.
func TestAverageCost_ReplayEqualsIncremental(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	whs := []uuid.UUID{e.warehouse, e.secondWarehouse()}
	rapid.Check(t, func(rt *rapid.T) {
		vs := e.variants(2)
		var docs []*propDoc
		for range rapid.IntRange(1, 8).Draw(rt, "bước") {
			docs = e.stepRandom(rt, docs, whs, vs)
			for i, v := range vs {
				e.checkModel(rt, docs, i, v)
			}
		}
		e.wantReplay(vs...)
	})
}
