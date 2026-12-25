package queries_test

import (
	"encoding/base64"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/testkit"
)

// sortEnv là một tenant nhỏ (database riêng) để dựng đúng các mẫu cần cho một ca.
type sortEnv struct {
	t              *testing.T
	staff          *testkit.Staff
	tenant, seller uuid.UUID
	w1, w2         uuid.UUID
}

func newSortEnv(t *testing.T) *sortEnv {
	t.Helper()
	e := &sortEnv{t: t, staff: testkit.OpenStaff(t)}
	e.tenant = e.staff.Tenant(t, "A")
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		if err := tx.QueryRow(t.Context(), `INSERT INTO catalog.sellers (tenant_id, code, name, kind)
			VALUES ($1, 'ELIMAZ', 'ELIMAZ', 'own') RETURNING id`, e.tenant).Scan(&e.seller); err != nil {
			return err //nolint:wrapcheck // test
		}
		for code, id := range map[string]*uuid.UUID{"KHO1": &e.w1, "KHO2": &e.w2} {
			if err := tx.QueryRow(t.Context(), `INSERT INTO inventory.warehouses (tenant_id, operated_by_seller_id, code, name)
				VALUES ($1, $2, $3, $3) RETURNING id`, e.tenant, e.seller, code).Scan(id); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
	return e
}

func (e *sortEnv) exec(sql string, args ...any) {
	e.t.Helper()
	var rows int64
	err := e.staff.TryExec(e.t.Context(), e.tenant, func(tx pgx.Tx) error {
		tag, err := tx.Exec(e.t.Context(), sql, args...)
		rows = tag.RowsAffected()
		return err //nolint:wrapcheck // test
	})
	// Mỗi câu dựng đúng một dòng: 0 dòng (RLS, mã mẫu sai) làm ca sau xanh giả.
	if err != nil || rows != 1 {
		e.t.Fatalf("dựng dữ liệu: %d dòng, %v\n%s", rows, err, sql)
	}
}

// seqID là mã cố định tăng theo n, để thứ tự phụ (theo id) đoán được.
func seqID(n int) uuid.UUID {
	return uuid.MustParse(fmt.Sprintf("00000000-0000-7000-8000-%012d", n))
}

// product tạo mẫu mã seqID(n), sửa lúc phút thứ updated.
func (e *sortEnv) product(n int, code, search string, updated int) uuid.UUID {
	e.t.Helper()
	id := seqID(n)
	e.exec(`INSERT INTO catalog.products (id, tenant_id, seller_id, code, name, name_search, status, updated_at)
		VALUES ($1, $2, $3, $4, $5, $5, 'active', timestamptz '2026-12-01' + make_interval(mins => $6::int))`,
		id, e.tenant, e.seller, code, search, updated)
	return id
}

// variant tạo biến thể mã seqID(n) của mẫu pid; SKU <mã mẫu>-<n>, barcode Bc<n>. position 0: trigger xếp vào cuối.
func (e *sortEnv) variant(pid uuid.UUID, n, price, position int, status string) uuid.UUID {
	e.t.Helper()
	id := seqID(n)
	e.exec(`INSERT INTO catalog.variants (id, tenant_id, seller_id, product_id, sku, barcode, color, size, price, position, status)
		SELECT $1, tenant_id, seller_id, id, code || '-' || $3::text, 'Bc' || lpad($3::text, 4, '0'), 'Đỏ', $3::text, $4, $5, $6
		FROM catalog.products WHERE id = $2`, id, pid, strconv.Itoa(n), price, position, status)
	return id
}

func (e *sortEnv) stock(vid, wh uuid.UUID, onHand, held, inTransit, damaged int) {
	e.t.Helper()
	e.exec(`INSERT INTO inventory.stock_balances (tenant_id, variant_id, warehouse_id, seller_id, on_hand, held, in_transit, damaged)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, e.tenant, vid, wh, e.seller, onHand, held, inTransit, damaged)
}

func (e *sortEnv) cost(vid uuid.UUID, avg int) {
	e.t.Helper()
	e.exec("INSERT INTO inventory.variant_costs (tenant_id, variant_id, avg_cost) VALUES ($1, $2, $3)", e.tenant, vid, avg)
}

func (e *sortEnv) tx(fn func(tx pgx.Tx) error) {
	e.t.Helper()
	err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, fn, db.TxAPI)
	if err != nil {
		e.t.Fatalf("đọc bằng crm_app: %v", err)
	}
}

func (e *sortEnv) list(f queries.ProductFilter) (rows []queries.ProductRow, next *queries.Cursor, total int) {
	e.t.Helper()
	f.SellerID = e.seller
	e.tx(func(tx pgx.Tx) (err error) {
		rows, next, total, err = queries.ListProducts(e.t.Context(), tx, f)
		return err //nolint:wrapcheck // test
	})
	return rows, next, total
}

// walk đi hết mọi trang (qua chuỗi con trỏ như API), trả mã mẫu theo thứ tự; tổng phải bằng nhau ở mọi trang.
func (e *sortEnv) walk(f queries.ProductFilter, limit int) []string {
	e.t.Helper()
	var codes []string
	f.Limit, f.Cursor = limit, nil
	first := -1
	for page := 0; page < 50; page++ {
		rows, next, total := e.list(f)
		if first < 0 {
			first = total
		}
		if total != first {
			e.t.Fatalf("trang %d: total %d, trang đầu %d", page, total, first)
		}
		for _, r := range rows {
			codes = append(codes, r.Code)
		}
		if next == nil {
			if len(codes) != first {
				e.t.Fatalf("đi hết trang ra %d dòng, total %d", len(codes), first)
			}
			return codes
		}
		c, err := queries.ParseCursor(next.String())
		if err != nil {
			e.t.Fatalf("đọc lại con trỏ %+v: %v", next, err)
		}
		f.Cursor = &c
	}
	e.t.Fatal("quá 50 trang: con trỏ không tiến")
	return nil
}

func everySort() []queries.ProductSort {
	return []queries.ProductSort{
		queries.SortUpdated, queries.SortCode, queries.SortName, queries.SortCost, queries.SortPrice, queries.SortOnHand,
	}
}

// TestProducts_Sort: 6 kiểu × 2 chiều, đi từng trang 1 dòng (mỗi ranh giới đều qua con trỏ). cost, price lấy số nhỏ
// nhất của biến thể, onHand cộng mọi biến thể mọi kho; chưa có giá vốn hay giá đứng cuối ở cả hai chiều.
func TestProducts_Sort(t *testing.T) {
	t.Parallel()
	e := newSortEnv(t)
	p1 := e.product(1, "SP1", "cat", 3)
	p2 := e.product(2, "SP2", "an", 1)
	p3 := e.product(3, "SP3", "dao", 5)
	e.product(4, "SP4", "binh", 2) // không biến thể
	p5 := e.product(5, "SP5", "em", 4)
	a := e.variant(p1, 11, 300, 0, "active")
	e.cost(a, 90)
	e.stock(a, e.w1, 5, 0, 0, 0)
	b, c := e.variant(p2, 21, 100, 0, "active"), e.variant(p2, 22, 900, 1, "discontinued")
	e.cost(b, 50)
	e.cost(c, 70)
	e.stock(b, e.w1, 1, 0, 0, 0)
	e.stock(c, e.w2, 9, 0, 0, 0)
	e.variant(p3, 31, 200, 0, "active")
	f1, f2 := e.variant(p5, 51, 500, 0, "active"), e.variant(p5, 52, 400, 1, "active")
	e.cost(f1, 200)
	e.stock(f1, e.w1, 3, 0, 0, 0)
	e.stock(f2, e.w2, 4, 0, 0, 0)

	for _, c := range []struct {
		sort      queries.ProductSort
		asc, desc string
	}{
		{queries.SortUpdated, "2 4 1 5 3", "3 5 1 4 2"},
		{queries.SortCode, "1 2 3 4 5", "5 4 3 2 1"},
		{queries.SortName, "2 4 1 3 5", "5 3 1 4 2"},
		{queries.SortCost, "2 1 5 3 4", "5 1 2 4 3"},
		{queries.SortPrice, "2 3 1 5 4", "5 1 3 2 4"},
		{queries.SortOnHand, "3 4 1 5 2", "2 5 1 4 3"},
	} {
		for _, desc := range []bool{false, true} {
			want := c.asc
			if desc {
				want = c.desc
			}
			f := queries.ProductFilter{Sort: c.sort, Desc: desc, SeeCost: true, AllWarehouses: true}
			got := strings.ReplaceAll(strings.Join(e.walk(f, 1), " "), "SP", "")
			if got != want {
				t.Errorf("%s desc=%t: %s, muốn %s", c.sort, desc, got, want)
			}
		}
	}
	// Không gửi sort: updated giảm, con trỏ giữ dạng cũ "<micro>.<id>".
	rows, next, total := e.list(queries.ProductFilter{Limit: 2})
	if total != 5 || len(rows) != 2 || rows[0].Code != "SP3" || next == nil {
		t.Fatalf("mặc định: %d %+v", total, rows)
	}
	raw, err := base64.RawURLEncoding.DecodeString(next.String())
	if err != nil || string(raw) != strconv.FormatInt(rows[1].UpdatedAt.UnixMicro(), 10)+"."+rows[1].ProductID.String() {
		t.Errorf("con trỏ mặc định đổi dạng: %q %v", raw, err)
	}
	// Con trỏ quá dòng cuối (trang rỗng): tổng vẫn đúng.
	past := queries.Cursor{UpdatedAt: time.Unix(0, 0), ID: uuid.Nil}
	if rows, next, total := e.list(queries.ProductFilter{Limit: 2, Cursor: &past}); len(rows) != 0 || next != nil || total != 5 {
		t.Errorf("trang rỗng: %d dòng, total %d", len(rows), total)
	}
}

// TestProducts_SortTiesNoDupNoGap: 7 sản phẩm trùng mọi giá trị xếp (giá, lúc sửa, tên, tồn; giá vốn đều trống hoặc
// trùng), limit=2: đi hết trang ra đúng 7 mã khác nhau, mọi kiểu, cả hai chiều.
func TestProducts_SortTiesNoDupNoGap(t *testing.T) {
	t.Parallel()
	e := newSortEnv(t)
	for i := 1; i <= 7; i++ {
		p := e.product(i, "T"+strconv.Itoa(i), "ao", 1)
		v := e.variant(p, 100+i, 1000, 0, "active")
		if i <= 4 { // bốn mẫu cùng giá vốn, ba mẫu chưa có: con trỏ vượt ranh giới có → trống
			e.cost(v, 10)
		}
	}
	for _, sort := range everySort() {
		for _, desc := range []bool{false, true} {
			got := e.walk(queries.ProductFilter{Sort: sort, Desc: desc, SeeCost: true, AllWarehouses: true}, 2)
			sorted := slices.Sorted(slices.Values(got))
			if len(got) != 7 || len(slices.Compact(sorted)) != 7 {
				t.Errorf("%s desc=%t: %v", sort, desc, got)
			}
			if sort == queries.SortCost && slices.ContainsFunc(got[:4], func(c string) bool { return c > "T4" }) {
				t.Errorf("desc=%t: mẫu chưa có giá vốn phải đứng cuối: %v", desc, got)
			}
		}
	}
}

// TestProducts_StockFilters: in_stock theo tổng tồn, available theo tổng có thể bán, cộng nhiều kho và chỉ các kho
// trong phạm vi; lọc, xếp và số từng biến thể dùng cùng phạm vi.
func TestProducts_StockFilters(t *testing.T) {
	t.Parallel()
	e := newSortEnv(t)
	held := e.product(1, "HELD", "a", 1)
	e.stock(e.variant(held, 11, 1, 0, "active"), e.w1, 5, 5, 0, 0)
	short := e.product(2, "SHORT", "b", 2)
	// CSDL đang chặn on_hand âm, nên "tồn âm" là có thể bán âm: tồn 0, đang giữ 3.
	e.stock(e.variant(short, 21, 1, 0, "active"), e.w1, 0, 3, 0, 0)
	two := e.product(3, "TWO", "c", 3)
	v := e.variant(two, 31, 1, 0, "active")
	e.stock(v, e.w1, 3, 0, 1, 1)
	e.stock(v, e.w2, 4, 2, 0, 0)
	e.product(4, "NONE", "d", 4)
	mid := e.product(5, "MID", "e", 5)
	e.stock(e.variant(mid, 51, 1, 0, "active"), e.w1, 4, 0, 0, 0)

	all := queries.ProductFilter{AllWarehouses: true, Sort: queries.SortCode}
	only1 := queries.ProductFilter{WarehouseIDs: []uuid.UUID{e.w1}, Sort: queries.SortCode}
	at2 := queries.ProductFilter{AllWarehouses: true, WarehouseID: e.w2, Sort: queries.SortCode}
	for _, c := range []struct {
		name  string
		f     queries.ProductFilter
		stock string
		want  []string
	}{
		{"còn tồn, mọi kho", all, queries.StockInStock, []string{"HELD", "MID", "TWO"}},
		{"còn bán, mọi kho", all, queries.StockAvailable, []string{"MID", "TWO"}},
		{"còn tồn, kho 2", at2, queries.StockInStock, []string{"TWO"}},
		{"còn bán, kho 1", only1, queries.StockAvailable, []string{"MID", "TWO"}},
		{"không kho nào", queries.ProductFilter{Sort: queries.SortCode}, queries.StockInStock, nil},
	} {
		c.f.Stock = c.stock
		if got := e.walk(c.f, 10); !slices.Equal(got, c.want) {
			t.Errorf("%s: %v, muốn %v", c.name, got, c.want)
		}
	}
	// onHand của TWO: mọi kho 7 (đứng trên MID 4), chỉ kho 1 là 3 (đứng dưới MID).
	for _, c := range []struct {
		name  string
		f     queries.ProductFilter
		scope queries.StockScope
		top   string
		want  queries.VariantStockRow
	}{
		{
			"mọi kho",
			all,
			queries.StockScope{AllWarehouses: true},
			"TWO HELD",
			queries.VariantStockRow{OnHand: 7, InTransit: 1, OnShelf: 6, Held: 2, Damaged: 1, Available: 3},
		},
		{
			"kho 1",
			only1,
			queries.StockScope{WarehouseIDs: []uuid.UUID{e.w1}},
			"HELD MID",
			queries.VariantStockRow{OnHand: 3, InTransit: 1, OnShelf: 2, Held: 0, Damaged: 1, Available: 1},
		},
		{"ẩn tồn", all, queries.StockScope{Hidden: true}, "", queries.VariantStockRow{}},
	} {
		var got map[uuid.UUID][]queries.VariantStockRow
		e.tx(func(tx pgx.Tx) (err error) {
			got, err = queries.ProductVariants(t.Context(), tx, e.seller, []uuid.UUID{two}, c.scope)
			return err //nolint:wrapcheck // test
		})
		if len(got[two]) != 1 {
			t.Fatalf("%s: %+v", c.name, got)
		}
		g := got[two][0]
		if [6]int64{g.OnHand, g.InTransit, g.OnShelf, g.Held, g.Damaged, g.Available} !=
			[6]int64{c.want.OnHand, c.want.InTransit, c.want.OnShelf, c.want.Held, c.want.Damaged, c.want.Available} {
			t.Errorf("%s: %+v, muốn %+v", c.name, g, c.want)
		}
		if c.top != "" {
			f := c.f
			f.Sort, f.Desc, f.Limit = queries.SortOnHand, true, 2
			rows, _, _ := e.list(f)
			if codes := rows[0].Code + " " + rows[1].Code; codes != c.top {
				t.Errorf("%s xếp tồn giảm: %s, muốn %s", c.name, codes, c.top)
			}
		}
	}
}

// TestProducts_Total: total đếm mọi mẫu khớp bộ lọc (danh mục), giống nhau ở mọi trang (walk kiểm); lọc Code khớp đúng
// mã mẫu, SKU (không phân biệt hoa thường) hoặc barcode, không khớp một phần, ra cả mẫu ngừng bán khi không chọn trạng thái.
func TestProducts_Total(t *testing.T) {
	t.Parallel()
	e := newSortEnv(t)
	cat := seqID(900)
	e.exec("INSERT INTO catalog.categories (id, tenant_id, name, slug, depth) VALUES ($1, $2, 'Váy', 'vay', 1)", cat, e.tenant)
	for i := 1; i <= 5; i++ {
		p := e.product(i, "M"+strconv.Itoa(i), "ao", i)
		e.variant(p, 10+i, 1000, 0, "active")
		if i <= 3 {
			e.exec("UPDATE catalog.products SET category_id = $2 WHERE id = $1", p, cat)
		}
	}
	if got := e.walk(queries.ProductFilter{CategoryID: &cat}, 2); !slices.Equal(got, []string{"M3", "M2", "M1"}) {
		t.Errorf("lọc danh mục: %v", got)
	}
	e.exec("UPDATE catalog.products SET status = 'discontinued' WHERE code = 'M5'")
	if got := e.walk(queries.ProductFilter{}, 2); slices.Contains(got, "M5") || len(got) != 4 {
		t.Errorf("không lọc gì phải bỏ mẫu ngừng bán: %v", got)
	}
	if got := e.walk(queries.ProductFilter{Code: "M5", Status: []string{"active"}}, 2); len(got) != 0 {
		t.Errorf("có chọn trạng thái thì theo trạng thái: %v", got)
	}
	if got := e.walk(queries.ProductFilter{Code: " M4-14 "}, 2); !slices.Equal(got, []string{"M4"}) {
		t.Errorf("khoảng trắng đầu cuối phải được bỏ: %v", got)
	}
	for code, want := range map[string][]string{
		"m2": {"M2"}, "M5": {"M5"}, "m4-14": {"M4"}, "Bc0015": {"M5"}, "bc0015": nil, "M": nil, "M4-1": nil,
	} {
		if got := e.walk(queries.ProductFilter{Code: code}, 2); !slices.Equal(got, want) {
			t.Errorf("code %q: %v, muốn %v", code, got, want)
		}
	}
}

// TestProductVariants_Order: biến thể xếp theo position rồi id, có cả biến thể ngừng bán, đủ giá nhập, giá vốn; một lời
// gọi cho nhiều mẫu.
func TestProductVariants_Order(t *testing.T) {
	t.Parallel()
	e := newSortEnv(t)
	p, other := e.product(1, "A", "a", 1), e.product(2, "B", "b", 2)
	late := e.variant(p, 13, 3, 2, "active")
	first := e.variant(p, 14, 4, 1, "discontinued")
	early := e.variant(p, 12, 2, 2, "active")
	e.variant(other, 21, 9, 0, "active")
	e.cost(early, 7)
	e.exec("UPDATE catalog.variants SET cost_price = 5 WHERE id = $1", early)

	var got map[uuid.UUID][]queries.VariantStockRow
	e.tx(func(tx pgx.Tx) (err error) {
		got, err = queries.ProductVariants(t.Context(), tx, e.seller, []uuid.UUID{p, other}, queries.StockScope{AllWarehouses: true})
		return err //nolint:wrapcheck // test
	})
	var ids []uuid.UUID
	for _, v := range got[p] {
		ids = append(ids, v.ID)
	}
	if !slices.Equal(ids, []uuid.UUID{first, early, late}) || len(got[other]) != 1 {
		t.Fatalf("thứ tự: %v, mẫu kia %d", ids, len(got[other]))
	}
	v := got[p][1]
	if got[p][0].Status != "discontinued" || v.CostPrice == nil || *v.CostPrice != 5 || v.AvgCost == nil || *v.AvgCost != 7 ||
		v.SKU != "A-12" || v.Barcode != "Bc0012" || v.Price != 2 || v.OnHand != 0 || got[p][2].AvgCost != nil {
		t.Errorf("cột sai: %+v", got[p])
	}
}

// TestProductCursor (không cần database): con trỏ mọi kiểu đọc lại đúng; chuỗi hỏng → ErrInvalidInput.
func TestProductCursor(t *testing.T) {
	t.Parallel()
	id, n := seqID(1), int64(120000)
	at := time.UnixMicro(1_790_000_000_123_456).UTC()
	for _, c := range []queries.Cursor{
		{UpdatedAt: at, ID: id},
		{Sort: queries.SortUpdated, Asc: true, UpdatedAt: at, ID: id},
		{Sort: queries.SortCode, Asc: true, Text: "DAM-01.A", ID: id},
		{Sort: queries.SortName, Text: "vay | do.2", ID: id},
		{Sort: queries.SortCost, Num: &n, ID: id},
		{Sort: queries.SortPrice, Asc: true, ID: id}, // chưa có giá
		{Sort: queries.SortOnHand, Num: &n, ID: id},
	} {
		got, err := queries.ParseCursor(c.String())
		if err != nil || got.String() != c.String() || got.Sort != c.Sort || got.Asc != c.Asc || got.Text != c.Text ||
			!got.UpdatedAt.Equal(c.UpdatedAt) || got.ID != c.ID || (got.Num == nil) != (c.Num == nil) ||
			got.Num != nil && *got.Num != *c.Num {
			t.Errorf("%+v đọc lại %+v, %v", c, got, err)
		}
	}
	for _, raw := range []string{
		"2|", "2|code|a|x|A", "2|code|z|" + id.String() + "|A", "2|size|a|" + id.String() + "|1",
		"2|onHand|a|" + id.String() + "|", "2|price|a|" + id.String() + "|x", "2|name|a|" + id.String() + "|a\x00b",
		"2|name|a|" + id.String() + "|\xff", "12." + "x",
	} {
		s := base64.RawURLEncoding.EncodeToString([]byte(raw))
		if _, err := queries.ParseCursor(s); !errors.Is(err, queries.ErrInvalidInput) {
			t.Errorf("ParseCursor(%q): muốn ErrInvalidInput, nhận %v", raw, err)
		}
	}
}

// TestProductsSQL_Sort (không cần database): con trỏ khác kiểu hay khác chiều bị từ chối, xếp giá vốn cần SeeCost, chữ
// của người gọi chỉ đi qua tham số.
func TestProductsSQL_Sort(t *testing.T) {
	t.Parallel()
	old := &queries.Cursor{UpdatedAt: time.Unix(1, 0), ID: seqID(1)}
	byCode := &queries.Cursor{Sort: queries.SortCode, Asc: true, Text: "A", ID: seqID(1)}
	for name, f := range map[string]queries.ProductFilter{
		"con trỏ cũ, xếp mã":       {Sort: queries.SortCode, Cursor: old},
		"con trỏ cũ, updated tăng": {Sort: queries.SortUpdated, Cursor: old},
		"con trỏ mã, mặc định":     {Cursor: byCode},
		"con trỏ mã, chiều giảm":   {Sort: queries.SortCode, Desc: true, Cursor: byCode},
		"giá vốn không được xem":   {Sort: queries.SortCost},
		"kiểu xếp lạ":              {Sort: "p.code; DROP"},
		"lọc low thiếu kho":        {Stock: queries.StockLow},
		"lọc tồn lạ":               {Stock: "nhieu"},
	} {
		f.Limit = 10
		if _, _, err := queries.ProductsSQL(f, nil); !errors.Is(err, queries.ErrInvalidInput) {
			t.Errorf("%s: muốn ErrInvalidInput, nhận %v", name, err)
		}
	}
	const evil = "x' OR '1'='1"
	sql, args, err := queries.ProductsStatementSQL(queries.ProductFilter{
		Limit: 10, Sort: queries.SortCode, Code: evil, Cursor: &queries.Cursor{Sort: queries.SortCode, Asc: true, Text: evil, ID: seqID(1)},
	}, nil)
	if err != nil || strings.Contains(sql, "x'") || !slices.Contains(args, any(evil)) {
		t.Errorf("chữ người dùng phải là tham số: %v\n%s\n%v", err, sql, args)
	}
	// Mọi tham số đều được dùng (PostgreSQL không nhận tham số thừa), số lớn nhất bằng số tham số.
	sql, args, err = queries.ProductsStatementSQL(queries.ProductFilter{
		Limit: 10, Sort: queries.SortOnHand, Stock: queries.StockAvailable, WarehouseID: seqID(2), Q: "ao", Code: "a",
		Status: []string{"active"}, Cursor: &queries.Cursor{Sort: queries.SortOnHand, Asc: true, Num: new(int64), ID: seqID(1)},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= len(args); i++ {
		if !strings.Contains(sql, "$"+strconv.Itoa(i)) {
			t.Errorf("thiếu $%d:\n%s", i, sql)
		}
	}
	if strings.Contains(sql, "$"+strconv.Itoa(len(args)+1)) {
		t.Errorf("tham số thiếu giá trị:\n%s", sql)
	}
}

// testProductPagePlans (gọi từ TestPlansHaveNoSeqScan): câu trang của từng kiểu xếp, lọc tồn, lọc mã và câu biến thể
// trên 10.000 mẫu, 50.000 biến thể không đọc cả bảng biến thể, số dư, ảnh. Bảng mẫu được đọc hết khi đếm tổng hay xếp
// theo số tính từ biến thể: đó là kế hoạch đúng, nên chỉ lọc Code đòi thêm không đọc cả bảng mẫu.
func testProductPagePlans(t *testing.T, f *fixture) {
	t.Helper()
	big := []string{"variants", "stock_balances", "product_images"}
	check := func(name, sql string, args []any, tables []string) {
		t.Run(name, func(t *testing.T) {
			scanned, ms, err := testkit.SeqScanTables(t.Context(), f.app, f.tenantA, tables, sql, args...)
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("%s: %.1f ms", name, ms)
			if len(scanned) != 0 {
				t.Errorf("Seq Scan: %v", scanned)
			}
		})
	}
	statement := func(name string, pf queries.ProductFilter, tables []string) {
		pf.SellerID, pf.Limit, pf.SeeCost = f.sellerA, 50, true
		sql, args, err := queries.ProductsStatementSQL(pf, nil)
		if err != nil {
			t.Fatal(err)
		}
		check(name, sql, args, tables)
	}
	for _, sort := range everySort() {
		statement("trang xếp "+string(sort), queries.ProductFilter{Sort: sort, AllWarehouses: true}, big)
	}
	statement("trang còn tồn", queries.ProductFilter{Stock: queries.StockInStock, AllWarehouses: true}, big)
	statement("trang còn bán ở kho", queries.ProductFilter{Stock: queries.StockAvailable, WarehouseID: f.warehouseA}, big)
	statement("trang theo mã", queries.ProductFilter{Code: f.barcodeOfP00042S}, append([]string{"products"}, big...))

	var ids []uuid.UUID
	f.inTenant(t, f.tenantA, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT array_agg(product_id) FROM (SELECT product_id FROM catalog.products_v
			WHERE seller_id = $1 ORDER BY product_id LIMIT 50) s`, f.sellerA).Scan(&ids)
	})
	sql, args := queries.ProductVariantsSQL(f.sellerA, ids, queries.StockScope{WarehouseIDs: []uuid.UUID{f.warehouseA}})
	check("biến thể của trang", sql, args, big)
}

// speedSeed: 3.000 mẫu × 12 biến thể (3 màu, 4 size), số dư ở hai kho, giá vốn cho 9/10 số mẫu.
const speedSeed = `
INSERT INTO platform.tenants (id, name) VALUES ($1, 'T');
INSERT INTO catalog.sellers (id, tenant_id, code, name, kind) VALUES ($2, $1, 'ELIMAZ', 'ELIMAZ', 'own');
INSERT INTO inventory.warehouses (id, tenant_id, operated_by_seller_id, code, name)
	VALUES ($3, $1, $2, 'KHO1', 'Kho 1'), ($4, $1, $2, 'KHO2', 'Kho 2');
INSERT INTO catalog.products (tenant_id, seller_id, code, name, name_search, status, updated_at)
SELECT $1, $2, 'P' || lpad(g::text, 5, '0'), 'Váy mẫu ' || g, 'vay mau ' || g, 'active', now() - make_interval(secs => g)
FROM generate_series(1, 3000) AS g;
INSERT INTO catalog.variants (tenant_id, seller_id, product_id, sku, barcode, color, size, price, position)
SELECT p.tenant_id, p.seller_id, p.id, p.code || '-' || n, '89' || lpad((substr(p.code, 2)::int * 100 + n)::text, 11, '0'),
	'Màu ' || (n % 3), 'S' || (n % 4), 100000 + (substr(p.code, 2)::int % 50) * 1000 + n, n
FROM catalog.products AS p CROSS JOIN generate_series(1, 12) AS n;
INSERT INTO inventory.stock_balances (tenant_id, variant_id, warehouse_id, seller_id, on_hand, held)
SELECT v.tenant_id, v.id, w.id, v.seller_id, (v.position * 3 + v.price % 7)::int % 9, v.position % 2
FROM catalog.variants AS v CROSS JOIN inventory.warehouses AS w;
INSERT INTO inventory.variant_costs (tenant_id, variant_id, avg_cost)
SELECT tenant_id, id, price / 2 FROM catalog.variants WHERE (price / 1000) % 10 <> 0;
ANALYZE;
`

// speedBudget: một trang 50 dòng (câu mẫu và câu biến thể) trên 3.000 × 12 (plan SP-3, bước 4).
const speedBudget = 300 * time.Millisecond

// timePage đọc một trang 50 mẫu kèm biến thể (hai câu của plan) và trả thời gian; số dòng phải đúng.
func timePage(t *testing.T, app *db.DB, tenant uuid.UUID, f queries.ProductFilter) time.Duration {
	t.Helper()
	var rows []queries.ProductRow
	var variants map[uuid.UUID][]queries.VariantStockRow
	start := time.Now()
	err := tenancy.WithTenant(t.Context(), app, tenant, func(tx pgx.Tx) error {
		var err error
		if rows, _, _, err = queries.ListProducts(t.Context(), tx, f); err != nil {
			return err //nolint:wrapcheck // test
		}
		page := make([]uuid.UUID, 0, len(rows))
		for _, r := range rows {
			page = append(page, r.ProductID)
		}
		variants, err = queries.ProductVariants(t.Context(), tx, f.SellerID, page, queries.StockScope{AllWarehouses: true})
		return err //nolint:wrapcheck // test
	}, db.TxAPI)
	took := time.Since(start)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 50 || len(variants) != 50 || len(variants[rows[0].ProductID]) != 12 {
		t.Fatalf("%d dòng, %d mẫu có biến thể", len(rows), len(variants))
	}
	return took
}

// explainPage trả kế hoạch chạy thật của câu trang, để đọc trong log CI khi quá trần.
func explainPage(t *testing.T, app *db.DB, tenant uuid.UUID, f queries.ProductFilter) string {
	t.Helper()
	sql, args, err := queries.ProductsStatementSQL(f, nil)
	if err != nil {
		t.Fatal(err)
	}
	var lines []string
	err = tenancy.WithTenant(t.Context(), app, tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), "SELECT set_config('jit', 'off', true)"); err != nil { // như ListProducts
			return err //nolint:wrapcheck // test
		}
		rows, err := tx.Query(t.Context(), "EXPLAIN (ANALYZE, BUFFERS) "+sql, args...)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		lines, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err //nolint:wrapcheck // test
	}, db.TxAPI)
	if err != nil {
		t.Fatal(err)
	}
	return strings.Join(lines, "\n")
}

// TestProducts_PageSpeed đo trang đầu của mọi kiểu xếp và hai lọc tồn. Lấy lần nhanh nhất trong 5: máy CI chạy nhiều
// gói cùng một PostgreSQL, lần nhanh nhất mới phản ánh câu SQL chứ không phải tải lúc đó. Không chạy song song.
func TestProducts_PageSpeed(t *testing.T) {
	names := []string{"tenant", "seller", "w1", "w2"}
	ids := make([]uuid.UUID, len(names))
	sql := speedSeed
	for i, n := range names {
		ids[i] = testkit.FixedUUID("queries-speed/" + n)
		sql = strings.ReplaceAll(sql, "$"+strconv.Itoa(i+1), "'"+ids[i].String()+"'::uuid")
	}
	_, _, appURL := testkit.StartPostgresSeeded(t, testkit.Seed{
		Name: "queries-speed", SQL: slices.Collect(strings.SplitSeq(sql, ";\n")),
	})
	app, err := db.Open(t.Context(), appURL, db.PoolOptions{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(app.Pool.Close)

	measure := func(name string, f queries.ProductFilter) {
		f.SellerID, f.Limit, f.SeeCost, f.AllWarehouses = ids[1], 50, true, true
		best := time.Hour
		for range 5 {
			best = min(best, timePage(t, app, ids[0], f))
		}
		t.Logf("3.000 × 12, trang 50, %s: %v", name, best)
		if best >= speedBudget {
			t.Errorf("%s: %v, trần %v\n%s", name, best, speedBudget, explainPage(t, app, ids[0], f))
		}
	}
	for _, sort := range everySort() {
		for _, desc := range []bool{false, true} {
			measure(fmt.Sprintf("xếp %s desc=%t", sort, desc), queries.ProductFilter{Sort: sort, Desc: desc})
		}
	}
	measure("còn tồn, xếp tồn", queries.ProductFilter{Stock: queries.StockInStock, Sort: queries.SortOnHand, Desc: true})
	measure("còn bán, xếp giá vốn", queries.ProductFilter{Stock: queries.StockAvailable, Sort: queries.SortCost})
}
