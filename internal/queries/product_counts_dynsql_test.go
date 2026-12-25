package queries_test

import (
	"errors"
	"strconv"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/files/filestest"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// productOf trả mẫu của biến thể v (đọc bằng chủ bảng).
func (c *countSeed) productOf(t *testing.T, v uuid.UUID) uuid.UUID {
	t.Helper()
	var p uuid.UUID
	c.staff.Exec(t, c.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT product_id FROM catalog.variants WHERE id = $1", v).Scan(&p)
	})
	return p
}

func (c *countSeed) exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	c.staff.Exec(t, c.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), sql, args...)
		return err //nolint:wrapcheck // test
	})
}

// productSeed: các mẫu ở ranh giới của từng nhãn lọc nhanh, tồn ở kho wh (kho other chỉ có hàng của mẫu "Hết"); want:
// mẫu mong đợi của từng lọc (khóa "missingImage" cho thiếu ảnh).
type productSeed struct {
	wh, other uuid.UUID
	want      map[string]map[uuid.UUID]bool
}

func newProductSeed(t *testing.T, c *countSeed) productSeed {
	t.Helper()
	p := productSeed{wh: c.seed.Warehouse("Kho A"), other: c.seed.Warehouse("Kho B")}
	seq := 0
	mk := func(name string, stock ...int) (uuid.UUID, []uuid.UUID) {
		var vs []uuid.UUID
		for _, n := range stock {
			seq++
			v := c.seed.Variant(c.own, name, "SKU-"+strconv.Itoa(seq))
			if n != 0 {
				c.seed.Ledger(v, p.wh, "on_hand", n, "import", c.at)
			}
			vs = append(vs, v)
		}
		return c.productOf(t, vs[0]), vs
	}
	low2, _ := mk("Sắp hết 2", 2, 10)
	low1, _ := mk("Sắp hết 1", 1)
	not3, _ := mk("Còn 3", 3)
	out, _ := mk("Hết", 0, 0)
	outInactive, ov := mk("Hết (biến thể ngừng còn hàng)", 0, 5)
	short, sv := mk("Thiếu", 4, 0)
	c.seed.Ledger(sv[1], p.wh, "held", 2, "order", c.at) // available −2
	c.exec(t, "UPDATE catalog.variants SET status = 'discontinued' WHERE id = $1", ov[1])
	// Kho B: hàng của "Hết" ở kho khác không làm nó còn hàng ở kho A.
	c.seed.Ledger(c.seed.Variant(c.own, "Hết", "SKU-Z"), p.other, "on_hand", 9, "import", c.at)
	stopped, _ := mk("Ngừng bán", 0)
	c.exec(t, "UPDATE catalog.products SET status = 'discontinued' WHERE id = $1", stopped)
	draft, _ := mk("Nháp", 0)
	c.exec(t, "UPDATE catalog.products SET status = 'draft' WHERE id = $1", draft)
	// Trạng thái Hết hàng (nhân viên đặt) vẫn còn 5 cái trong kho: không vào lọc hết hàng theo tồn, vẫn tính thiếu ảnh.
	marked, _ := mk("Hết hàng (trạng thái)", 5)
	c.exec(t, "UPDATE catalog.products SET status = 'out_of_stock' WHERE id = $1", marked)
	// Ảnh: mọi mẫu có ảnh trừ "Còn 3", "Nháp", "Hết hàng (trạng thái)" (thiếu ảnh) và "Ngừng bán"
	// (không tính); mẫu Đầm, Áo của countSeed cũng thiếu.
	c.staff.Exec(t, c.tenant, func(tx pgx.Tx) error {
		for _, id := range []uuid.UUID{low2, low1, out, outInactive, short} {
			f := filestest.Image(t, tx, c.tenant, "product_image")
			if _, err := tx.Exec(t.Context(), `INSERT INTO catalog.product_images (tenant_id, product_id, file_id, position)
				VALUES ($1, $2, $3, 1)`, c.tenant, id, f); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
	dress, shirt := c.productOf(t, c.dress), c.productOf(t, c.shirt)
	p.want = map[string]map[uuid.UUID]bool{
		queries.StockLow:      {low2: true, low1: true},
		queries.StockOut:      {out: true, outInactive: true, draft: true, dress: true, shirt: true},
		queries.StockShortage: {short: true},
		"missingImage":        {not3: true, draft: true, marked: true, dress: true, shirt: true},
	}
	return p
}

// checkFilter: ListProducts với lọc k ở kho p.wh trả đúng các mẫu ids.
func (p productSeed) checkFilter(t *testing.T, tx pgx.Tx, own uuid.UUID, k string, ids map[uuid.UUID]bool) {
	t.Helper()
	f := queries.ProductFilter{SellerID: own, WarehouseID: p.wh, Limit: 100}
	if k == "missingImage" {
		f.MissingImage = true
	} else {
		f.Stock = k
	}
	rows, _, _, err := queries.ListProducts(t.Context(), tx, f)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != len(ids) {
		t.Errorf("ListProducts(%s) %d dòng, muốn %d", k, len(rows), len(ids))
	}
	for _, r := range rows {
		if !ids[r.ProductID] {
			t.Errorf("ListProducts(%s) thừa %s (%s)", k, r.ProductID, r.Name)
		}
	}
}

// Nhãn lọc nhanh của mẫu (Task 576): biên sắp hết 1–2 cái (3 cái không), hết hàng (biến thể ngừng bán còn hàng không
// cứu), thiếu so với phần giữ (âm), thiếu ảnh (không tính mẫu ngừng bán); số đếm bằng số dòng của ListProducts cùng lọc;
// kho khác không lẫn; lọc tồn thiếu kho, lọc lạ → ErrInvalidInput.
func TestProductCountsAndStockFilters(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	p := newProductSeed(t, c)
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		got, err := queries.ProductCounts(t.Context(), tx, c.own, p.wh)
		// 9 mẫu của test + Đầm, Áo; mẫu của người bán đối tác không tính.
		if err != nil || got.Total != 11 || got.Active != 8 || got.Draft != 1 || got.OutOfStock != 1 ||
			got.Discontinued != 1 || got.Stock == nil {
			t.Fatalf("số đếm: %+v %v", got, err)
		}
		cells := map[string]int{
			queries.StockLow: got.Stock.Low, queries.StockOut: got.Stock.Out, queries.StockShortage: got.Stock.Shortage,
			"missingImage": got.MissingImage,
		}
		for k, ids := range p.want {
			if cells[k] != len(ids) {
				t.Errorf("số %s = %d, muốn %d", k, cells[k], len(ids))
			}
			p.checkFilter(t, tx, c.own, k, ids)
		}
		if noWh, err := queries.ProductCounts(t.Context(), tx, c.own, uuid.Nil); err != nil || noWh.Stock != nil || noWh.Total != 11 {
			t.Errorf("không kho: %+v %v", noWh, err)
		}
		for _, f := range []queries.ProductFilter{
			{SellerID: c.own, Stock: queries.StockLow, Limit: 10},
			{SellerID: c.own, WarehouseID: p.wh, Stock: "x", Limit: 10},
		} {
			if _, _, _, err := queries.ListProducts(t.Context(), tx, f); !errors.Is(err, queries.ErrInvalidInput) {
				t.Errorf("lọc tồn %+v: %v", f, err)
			}
		}
		return nil
	})
}

// Mã sắp hết của Việc cần làm (Task 576): biến thể đang bán còn 1–2 cái ở kho đọc được (kho khác 0, không kho 0, mọi kho).
func TestLowStockVariants(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	p := newProductSeed(t, c)
	// Hàng Mới nhân viên bán được nên vẫn tính là sắp hết.
	c.exec(t, "UPDATE catalog.products SET status = 'draft' WHERE name = 'Sắp hết 1'")
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		for _, k := range []struct {
			all  bool
			ids  []uuid.UUID
			want int
		}{{false, []uuid.UUID{p.wh}, 2}, {false, []uuid.UUID{p.other}, 0}, {false, nil, 0}, {true, nil, 2}} {
			if n, err := queries.LowStockVariants(t.Context(), tx, c.own, k.all, k.ids); err != nil || n != k.want {
				t.Errorf("mã sắp hết (mọi kho %v, kho %v): %d %v, muốn %d", k.all, k.ids, n, err, k.want)
			}
		}
		return nil
	})
}

// Bán 30 ngày (Task 576): cộng số lượng của đơn lên trong [now − 30 ngày, now), bỏ nháp, hủy, hoàn, đơn ngoài cửa sổ và
// đơn của người bán khác; mẫu không bán là 0.
func TestProductSold30(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	now := c.at.Add(time.Hour)
	order := func(v uuid.UUID, qty int, at time.Time, steps ...string) {
		h := []reportseed.Step{{To: "new", At: at}}
		for _, s := range steps {
			h = append(h, reportseed.Step{To: s, At: at})
		}
		c.seed.Order(reportseed.OrderSpec{Items: []reportseed.Item{{Variant: v, Qty: qty, Price: 1000}}, History: h})
	}
	d2 := c.seed.Variant(c.own, "Váy", "V-S")
	order(d2, 5, now.Add(-29*24*time.Hour), "confirmed", "delivered")
	order(d2, 7, now.Add(-31*24*time.Hour), "confirmed", "delivered") // ngoài cửa sổ
	order(d2, 2, now.Add(-time.Hour), "confirmed")
	order(d2, 4, now.Add(time.Minute)) // sau now
	vay, dress, shirt := c.productOf(t, d2), c.productOf(t, c.dress), c.productOf(t, c.shirt)
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		got, err := queries.ProductSold30(t.Context(), tx, c.own, []uuid.UUID{vay, dress, shirt}, now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		// Đầm của countSeed: 10 đơn lúc at, trừ nháp, hủy, hoàn → 7 cái.
		if got[vay] != 7 || got[dress] != 7 || got[shirt] != 0 || len(got) != 3 {
			t.Errorf("bán 30 ngày: %v (váy %s, đầm %s, áo %s)", got, vay, dress, shirt)
		}
		return nil
	})
}
