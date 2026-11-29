package queries_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/files/filestest"
	"elimaz.com.vn/crm/internal/queries"
)

// balanceSeed: số dư ở kho wh của các mã ở ranh giới từng ô tóm tắt, nhãn lọc nhanh của màn Tồn kho (Task 597); kho
// other chỉ có 50 cái của mã low; mẫu "Đầm", "Áo" của countSeed không có số dư ở wh.
//
//	Mẫu A (đang bán, có ảnh): low on_hand 2 → 2; mid on_hand 10, lỗi 1, giữ 3, đang giao 2 → 4; zero on_hand 1, lỗi 1 → 0 (sổ không ghi delta 0).
//	Mẫu B (đang bán): short on_hand 1, giữ 3 → −2; offZero biến thể ngừng bán (1, lỗi 1) → 0; offOne biến thể ngừng bán 1.
//	Mẫu C (mẫu ngừng bán): stopd (1, lỗi 1) → 0.
type balanceSeed struct {
	wh, other              uuid.UUID
	prodA, prodB, prodC    uuid.UUID
	low, mid, zero, short  uuid.UUID
	offZero, offOne, stopd uuid.UUID
	coverA                 uuid.UUID // ảnh đứng đầu của mẫu A
}

func newBalanceSeed(t *testing.T, c *countSeed) balanceSeed {
	t.Helper()
	b := balanceSeed{wh: c.seed.Warehouse("Kho A"), other: c.seed.Warehouse("Kho B")}
	led := func(v uuid.UUID, wh uuid.UUID, bucket string, n int) { c.seed.Ledger(v, wh, bucket, n, "import", c.at) }
	b.low, b.mid, b.zero = c.seed.Variant(c.own, "Mẫu A", "A-1"), c.seed.Variant(c.own, "Mẫu A", "A-2"), c.seed.Variant(c.own, "Mẫu A", "A-3")
	led(b.low, b.wh, "on_hand", 2)
	led(b.low, b.other, "on_hand", 50)
	led(b.mid, b.wh, "on_hand", 10)
	led(b.mid, b.wh, "damaged", 1)
	led(b.mid, b.wh, "held", 3)
	led(b.mid, b.wh, "in_transit", 2)
	led(b.zero, b.wh, "on_hand", 1)
	led(b.zero, b.wh, "damaged", 1)
	b.short, b.offZero, b.offOne = c.seed.Variant(c.own, "Mẫu B", "B-1"), c.seed.Variant(c.own, "Mẫu B", "B-2"), c.seed.Variant(c.own, "Mẫu B", "B-3")
	led(b.short, b.wh, "on_hand", 1)
	led(b.short, b.wh, "held", 3)
	led(b.offZero, b.wh, "on_hand", 1)
	led(b.offZero, b.wh, "damaged", 1)
	led(b.offOne, b.wh, "on_hand", 1)
	c.exec(t, "UPDATE catalog.variants SET status = 'discontinued' WHERE id = ANY($1)", []uuid.UUID{b.offZero, b.offOne})
	b.stopd = c.seed.Variant(c.own, "Mẫu C", "C-1")
	led(b.stopd, b.wh, "on_hand", 1)
	led(b.stopd, b.wh, "damaged", 1)
	b.prodA, b.prodB, b.prodC = c.productOf(t, b.low), c.productOf(t, b.short), c.productOf(t, b.stopd)
	c.exec(t, "UPDATE catalog.products SET status = 'discontinued' WHERE id = $1", b.prodC)
	c.staff.Exec(t, c.tenant, func(tx pgx.Tx) error {
		second := filestest.Image(t, tx, c.tenant, "product_image")
		first := filestest.Image(t, tx, c.tenant, "product_image")
		return tx.QueryRow(t.Context(), `WITH i AS (INSERT INTO catalog.product_images (tenant_id, product_id, file_id, position)
			VALUES ($1, $2, $3, 2), ($1, $2, $4, 1) RETURNING id, position) SELECT id FROM i WHERE position = 1`,
			c.tenant, b.prodA, second, first).Scan(&b.coverA)
	})
	return b
}

func (b balanceSeed) filter(own uuid.UUID) queries.BalanceFilter {
	return queries.BalanceFilter{SellerID: own, WarehouseID: b.wh, Limit: 100}
}

// Ô tóm tắt và số của nhãn lọc nhanh (Task 597): chỉ mã có số dư ở kho; có thể bán chỉ tính mã đang bán còn > 0; sắp
// hết 1–2 cái và hết hàng đúng 0 chỉ tính mã đang bán (biến thể ngừng, mẫu ngừng không tính); thiếu: mọi mã âm; số của
// nhãn bằng số dòng của ListBalances cùng lọc; kho khác, người bán khác, tenant khác không lẫn.
func TestBalanceCountsAndStockFilters(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	b := newBalanceSeed(t, c)
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		checkBalanceCounts(t, tx, c.own, b)
		checkBalanceFilters(t, tx, c.own, b)
		return nil
	})
	c.read(t, c.staff.Tenant(t, "B"), func(tx pgx.Tx) error {
		if got, err := queries.BalanceCounts(t.Context(), tx, c.own, b.wh); err != nil || got != (queries.BalanceCountsResult{}) {
			t.Errorf("tenant B thấy số dư của A: %+v %v", got, err)
		}
		return nil
	})
}

// checkBalanceCounts: số ở kho A, kho B, người bán khác; thiếu kho → ErrInvalidInput.
func checkBalanceCounts(t *testing.T, tx pgx.Tx, own uuid.UUID, b balanceSeed) {
	t.Helper()
	for _, k := range []struct {
		name       string
		seller, wh uuid.UUID
		want       queries.BalanceCountsResult
	}{
		{"kho A", own, b.wh, queries.BalanceCountsResult{
			Variants: 7, AvailableUnits: 6, AvailableVariants: 2, HeldUnits: 6, Low: 1, Out: 1, Shortage: 1,
		}},
		{"kho B", own, b.other, queries.BalanceCountsResult{Variants: 1, AvailableUnits: 50, AvailableVariants: 1}},
		{"người bán khác", uuid.Must(uuid.NewV7()), b.wh, queries.BalanceCountsResult{}},
	} {
		if got, err := queries.BalanceCounts(t.Context(), tx, k.seller, k.wh); err != nil || got != k.want {
			t.Errorf("%s: %+v %v, muốn %+v", k.name, got, err, k.want)
		}
	}
	if _, err := queries.BalanceCounts(t.Context(), tx, own, uuid.Nil); !errors.Is(err, queries.ErrInvalidInput) {
		t.Errorf("không kho: muốn ErrInvalidInput, nhận %v", err)
	}
}

// checkBalanceFilters: mỗi lọc trả đúng mã của ô; lọc lạ, lọc cùng onlyShort → ErrInvalidInput.
func checkBalanceFilters(t *testing.T, tx pgx.Tx, own uuid.UUID, b balanceSeed) {
	t.Helper()
	for _, k := range []struct {
		stock     string
		onlyShort bool
		want      uuid.UUID
	}{{queries.BalanceStockLow, false, b.low}, {queries.BalanceStockOut, false, b.zero}, {"", true, b.short}} {
		f := b.filter(own)
		f.Stock, f.OnlyShort = k.stock, k.onlyShort
		rows, next, err := queries.ListBalances(t.Context(), tx, f)
		if err != nil || next != nil || len(rows) != 1 || rows[0].VariantID != k.want {
			t.Errorf("lọc %q/%v: %+v %v, muốn đúng %s", k.stock, k.onlyShort, rows, err, k.want)
		}
	}
	for name, f := range map[string]queries.BalanceFilter{
		"lọc lạ":             {SellerID: own, WarehouseID: b.wh, Limit: 10, Stock: "x"},
		"lọc cùng onlyShort": {SellerID: own, WarehouseID: b.wh, Limit: 10, Stock: queries.BalanceStockLow, OnlyShort: true},
	} {
		if _, _, err := queries.ListBalances(t.Context(), tx, f); !errors.Is(err, queries.ErrInvalidInput) {
			t.Errorf("%s: muốn ErrInvalidInput, nhận %v", name, err)
		}
	}
}

// Tổng theo mẫu của dòng gom (Task 597): cộng MỌI mã của mẫu có số dư ở kho (cả mã không thuộc trang), số mã âm, ngừng
// bán khi mọi mã ngừng, ảnh bìa là ảnh đứng đầu; ListBalances trả ProductID; mẫu của kho khác, tenant khác không có.
func TestBalanceProducts(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	b := newBalanceSeed(t, c)
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		f := b.filter(c.own)
		f.Stock = queries.BalanceStockLow
		rows, _, err := queries.ListBalances(t.Context(), tx, f)
		if err != nil || len(rows) != 1 || rows[0].ProductID != b.prodA {
			t.Fatalf("ListBalances phải trả ProductID của mẫu A: %+v %v", rows, err)
		}
		got, err := queries.BalanceProducts(t.Context(), tx, c.own, b.wh, []uuid.UUID{b.prodA, b.prodB, b.prodC, b.prodA})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		checkProductTotals(t, got, b)
		other, err := queries.BalanceProducts(t.Context(), tx, c.own, b.other, []uuid.UUID{b.prodA, b.prodB})
		if err != nil || len(other) != 1 || other[b.prodA].VariantCount != 1 || other[b.prodA].OnHand != 50 {
			t.Errorf("kho B: %+v %v", other, err)
		}
		if empty, err := queries.BalanceProducts(t.Context(), tx, c.own, b.wh, nil); err != nil || len(empty) != 0 {
			t.Errorf("không mẫu: %+v %v", empty, err)
		}
		return nil
	})
	c.read(t, c.staff.Tenant(t, "B"), func(tx pgx.Tx) error {
		if got, err := queries.BalanceProducts(t.Context(), tx, c.own, b.wh, []uuid.UUID{b.prodA}); err != nil || len(got) != 0 {
			t.Errorf("tenant B thấy mẫu của A: %+v %v", got, err)
		}
		return nil
	})
}

// checkProductTotals: tổng của mẫu A, B, C ở kho A (ảnh bìa là ảnh position 1 của mẫu A).
func checkProductTotals(t *testing.T, got map[uuid.UUID]queries.BalanceProductTotals, b balanceSeed) {
	t.Helper()
	if len(got) != 3 {
		t.Errorf("muốn 3 mẫu (trùng mã gộp), nhận %d", len(got))
	}
	a, bb, cc := got[b.prodA], got[b.prodB], got[b.prodC]
	if want := (queries.BalanceProductTotals{
		Code: a.Code, VariantCount: 3, OnHand: 13, Held: 3, InTransit: 2, Damaged: 2, Available: 6,
		CoverImageID: a.CoverImageID, CoverFileID: a.CoverFileID,
	}); a.Code == "" || a != want {
		t.Errorf("mẫu A: %+v", a)
	}
	if a.CoverImageID == nil || *a.CoverImageID != b.coverA || a.CoverFileID == nil {
		t.Errorf("ảnh bìa mẫu A: %v, muốn %s", a.CoverImageID, b.coverA)
	}
	if want := (queries.BalanceProductTotals{
		Code: bb.Code, VariantCount: 3, OnHand: 3, Held: 3, Damaged: 1, Available: -1, ShortCount: 1,
	}); bb != want {
		t.Errorf("mẫu B: %+v", bb)
	}
	if cc.VariantCount != 1 || !cc.Discontinued {
		t.Errorf("mẫu C: %+v", cc)
	}
}
