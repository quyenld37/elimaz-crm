package reporting

import (
	"slices"
	"testing"
	"time"
)

// Tóm tắt Báo cáo bán chạy (Task 701, ca 8–12): kỳ một ngày bsDay. Mức mẫu: Áo A 7 cái (A-S 3, A-M 4), Quần B 2, Váy
// C 2 → tổng 11; kỳ trước (ngày liền trước) không bán → 0. Kho thử: A-M còn 10 (A còn 10, 10 × 1 ngày < 10 × 7 → sắp
// hết), Quần B không có tồn (0 < 20 → sắp hết), Váy C còn 100 (đủ), Đầm D còn 5 mà không bán → 1 mẫu còn tồn không
// bán; Váy C có tồn nhưng đã bán nên không tính. Không gửi kho: hai ô cần kho không có. Size của Áo A theo thứ tự
// biến thể, đủ 7 cái.
func TestBestSellers_Summary(t *testing.T) {
	t.Parallel()
	e := newBSEnv(t)
	sc := e.sc
	wh := e.seed.Warehouse("Kho tóm tắt")
	at := time.Date(2026, 11, 1, 3, 0, 0, 0, time.UTC)
	e.seed.Ledger(sc.AMedium, wh, "on_hand", 10, "import", at)
	e.seed.Ledger(sc.DressC, wh, "on_hand", 100, "import", at)
	d := e.seed.Variant(e.seed.Own(), "Đầm D", "DAMD")
	e.seed.Ledger(d, wh, "on_hand", 5, "import", at)

	p := bsParams("product", "placed", 0)
	got := e.mustRun(t, e.all, p)
	if got.Summary == nil || got.Summary.Quantity != 11 || got.Summary.PreviousQuantity != 0 ||
		got.Summary.LowCover != nil || got.Summary.UnsoldInStock != nil {
		t.Fatalf("không kho: %+v", got.Summary)
	}
	var sizesA []SizeQty
	for _, r := range got.Rows {
		if r.ProductID == e.prodA {
			sizesA = r.Sizes
		}
	}
	qty := []int64{}
	var sum int64
	for _, z := range sizesA {
		qty = append(qty, z.Quantity)
		sum += z.Quantity
	}
	slices.Sort(qty)
	if len(sizesA) != 2 || sum != 7 || !slices.Equal(qty, []int64{3, 4}) {
		t.Errorf("size của Áo A: %+v", sizesA)
	}

	p.WarehouseID = &wh
	got = e.mustRun(t, e.all, p)
	s := got.Summary
	if s == nil || s.LowCover == nil || *s.LowCover != 2 || s.UnsoldInStock == nil || *s.UnsoldInStock != 1 {
		t.Fatalf("có kho: %+v", s)
	}
	// Mức SKU: A-M (còn 10, bán 4 → 2,5 ngày), A-S (0), Quần B (0) sắp hết; Váy C đủ → 3.
	sku := bsParams("sku", "placed", 0)
	sku.WarehouseID = &wh
	if g := e.mustRun(t, e.all, sku).Summary; g == nil || g.LowCover == nil || *g.LowCover != 3 || g.Quantity != 11 {
		t.Errorf("mức sku: %+v", g)
	}
	for _, r := range e.mustRun(t, e.all, sku).Rows {
		if r.Sizes != nil {
			t.Errorf("mức sku không có size: %+v", r)
		}
	}
}
