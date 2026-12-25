package reporting_test

import (
	"errors"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/reporting"
)

// withCost thêm quyền xem giá vốn (catalog.cost.read) cho u.
func withCost(u identity.AuthUser) identity.AuthUser {
	u.Grants = append(u.Grants, identity.Grant{Permission: "catalog.cost.read", Scope: identity.Scope{Type: identity.ScopeAll}})
	return u
}

// checkMoney so một ô giá trị có thể vắng.
func checkMoney(t *testing.T, name string, got, want *int64) {
	t.Helper()
	if (got == nil) != (want == nil) || got != nil && *got != *want {
		t.Errorf("%s: %s, mong %s", name, money(got), money(want))
	}
}

func money(v *int64) string {
	if v == nil {
		return "vắng"
	}
	return strconv.FormatInt(*v, 10)
}

func skus(rows []reporting.StockRow) []string {
	out := []string{}
	for _, r := range rows {
		out = append(out, r.SKU)
	}
	return out
}

func searching(search string, level reporting.StockLevel) reporting.StockParams {
	return reporting.StockParams{StockMatch: reporting.StockMatch{Search: search, Level: level}}
}

// Tìm theo tên không dấu (các từ theo thứ tự), SKU và mã mẫu theo tiền tố, mã vạch đúng cả chuỗi; % _ là chữ thường.
// Mức tồn lọc theo cột Tồn (on_hand); dòng mọi ngăn bằng 0 vẫn ẩn.
func TestStock_SearchByName(t *testing.T) {
	t.Parallel()
	e := newStockEnv(t)
	at := vnAt(15, 10, 0, 0)
	dress := e.seed.Variant(e.seed.Own(), "Đầm Lụa Xòe", "DL-1")
	tee := e.seed.Variant(e.seed.Own(), "Áo Thun", "AT-9")
	gone := e.seed.Variant(e.seed.Own(), "Áo Cũ", "AC-0")
	e.ownerExec(t, "UPDATE catalog.variants SET barcode = '8930001112223' WHERE id = $1", dress)
	e.ownerExec(t, "UPDATE catalog.products SET code = 'MAU-77' WHERE id = (SELECT product_id FROM catalog.variants WHERE id = $1)", dress)
	e.seed.Ledger(dress, e.wh, "on_hand", 4, "import", at)
	e.seed.Ledger(tee, e.wh, "held", 1, "order", at) // Tồn 0 mà còn tạm giữ
	e.seed.Ledger(gone, e.wh, "on_hand", 1, "import", at)
	e.seed.Ledger(gone, e.wh, "on_hand", -1, "export", at)
	u := e.invUser()
	all := []string{"AT-9", "DL-1"}
	for _, c := range []struct {
		search string
		level  reporting.StockLevel
		want   []string
	}{
		{"", "", all},
		{"   ", "", all},
		{"dam lua", "", []string{"DL-1"}},
		{"  ĐẦM   xoè ", "", []string{"DL-1"}},
		{"xoe dam", "", []string{}},
		{"dl-", "", []string{"DL-1"}},
		{"mau-7", "", []string{"DL-1"}},
		{"8930001112223", "", []string{"DL-1"}},
		{"893000111", "", []string{}},
		{"%", "", []string{}},
		{"_", "", []string{}},
		{"ao cu", "", []string{}},
		{"", reporting.StockInStock, []string{"DL-1"}},
		{"", reporting.StockOutOfStock, []string{"AT-9"}},
		{"", reporting.StockNegative, []string{}}, // on_hand có CHECK >= 0
		{"dam", reporting.StockOutOfStock, []string{}},
	} {
		if got := skus(e.mustStock(t, u, searching(c.search, c.level)).Rows); !slices.Equal(got, c.want) {
			t.Errorf("tìm %q mức %q: %v, mong %v", c.search, c.level, got, c.want)
		}
	}
	for _, p := range []reporting.StockParams{searching(strings.Repeat("a", 101), ""), searching("", "het")} {
		if _, err := e.stock(t, u, p); !errors.Is(err, reporting.ErrBadParams) {
			t.Errorf("%+v: %v, mong ErrBadParams", p.StockMatch, err)
		}
	}
	if _, err := reporting.DecodeParams(reporting.KeyStock, []byte(`{"search":"dam","stockLevel":"in_stock"}`)); err != nil {
		t.Errorf("tham số lần chạy tồn: %v", err)
	}
	if _, err := reporting.DecodeParams(reporting.KeyStockMovements,
		[]byte(`{"from":"2026-11-15","to":"2026-11-15","search":"dam"}`)); !errors.Is(err, reporting.ErrBadParams) {
		t.Errorf("xuất nhập tồn không có ô tìm: %v", err)
	}
}

// Số viết tay trên valuesSeed: giá trị = Có thể bán × giá, có mã âm; mã chưa có Giá vốn không có CostValue; người thiếu
// catalog.cost.read không nhận CostValue ở dòng nào; bản chụp ngày cũ không có cả hai giá trị.
func TestStock_Values(t *testing.T) {
	t.Parallel()
	e := newStockEnv(t)
	e.valuesSeed(t)
	type key struct {
		sku string
		wh  uuid.UUID
	}
	type value struct{ sale, cost *int64 }
	want := map[key]value{
		{"AO-A-S", e.wh}:  {new(int64(800_000)), new(int64(480_000))},
		{"AO-A-S", e.wh2}: {new(int64(-400_000)), new(int64(-240_000))},
		{"AO-A-M", e.wh}:  {new(int64(750_000)), nil},
		{"AO-A-M", e.wh2}: {new(int64(150_000)), nil},
		{"QU-1", e.wh2}:   {new(int64(600_000)), new(int64(200_000))},
	}
	for _, seeCost := range []bool{true, false} {
		u := e.invUser()
		if seeCost {
			u = withCost(u)
		}
		rows := e.mustStock(t, u, reporting.StockParams{}).Rows
		if len(rows) != len(want) {
			t.Fatalf("số dòng %d: %+v", len(rows), rows)
		}
		products := map[string]uuid.UUID{}
		for _, r := range rows {
			w := want[key{r.SKU, r.WarehouseID}]
			if !seeCost {
				w.cost = nil
			}
			checkMoney(t, r.SKU+" giá bán", r.SaleValue, w.sale)
			checkMoney(t, r.SKU+" giá vốn", r.CostValue, w.cost)
			products[r.SKU] = r.ProductID
		}
		if products["AO-A-S"] == uuid.Nil || products["AO-A-S"] != products["AO-A-M"] || products["AO-A-S"] == products["QU-1"] {
			t.Errorf("mã mẫu của dòng: %v", products)
		}
	}
	e.run0(t)
	old := e.mustStock(t, withCost(e.invUser()), reporting.StockParams{Date: "2026-11-15", StockMatch: reporting.StockMatch{Search: "quan"}})
	row := onlyRow(t, old)
	if row.SaleValue != nil || row.CostValue != nil || row.ProductID == uuid.Nil {
		t.Errorf("bản chụp: %+v", row)
	}
}

// Đi hết các trang (2 dòng một trang) của một lượt tìm: đủ, đúng thứ tự SKU, không lặp, không lẫn mã không khớp.
func TestStock_SearchPagination(t *testing.T) {
	t.Parallel()
	e := newStockEnv(t)
	at := vnAt(15, 10, 0, 0)
	want := []string{"D-1", "D-2", "D-3", "D-4", "D-5"}
	for _, sku := range want {
		e.seed.Ledger(e.seed.Variant(e.seed.Own(), "Đầm "+sku, sku), e.wh, "on_hand", 1, "import", at)
		e.seed.Ledger(e.seed.Variant(e.seed.Own(), "Áo "+sku, "A"+sku), e.wh, "on_hand", 1, "import", at)
	}
	p := searching("dam", reporting.StockInStock)
	p.Limit = 2
	var got []string
	for pages := 0; ; pages++ {
		if pages > len(want) {
			t.Fatalf("con trỏ không tiến: %v", got)
		}
		r := e.mustStock(t, e.invUser(), p)
		got = append(got, skus(r.Rows)...)
		if r.Next == nil {
			break
		}
		p.Cursor = r.Next.String()
	}
	if !slices.Equal(got, want) {
		t.Errorf("các trang: %v, mong %v", got, want)
	}
}

// Câu dựng ra (không cần database): Giá vốn chỉ được đọc khi có quyền và đọc số dư hiện tại; % _ \ trong chữ tìm được
// thoát; mức tồn lạ không vào câu.
func TestStockQuery_CostAndSearch(t *testing.T) {
	t.Parallel()
	s := reporting.DataScope{SellerID: uuid.New(), AllWarehouses: true}
	for _, c := range []struct {
		seeCost  bool
		day      string
		wantCost bool
	}{{true, "", true}, {false, "", false}, {true, "2026-11-15", false}} {
		s.SeeCost = c.seeCost
		q, _, err := reporting.StockQuery(s, reporting.StockPage{}, c.day)
		if err != nil || strings.Contains(q, "variant_costs_v") != c.wantCost {
			t.Errorf("seeCost %v ngày %q: %v %s", c.seeCost, c.day, err, q)
		}
	}
	q, args, err := reporting.StockMatchQuery(s, reporting.StockMatch{Search: ` Đầm  50%_\ `, Level: reporting.StockOutOfStock})
	if err != nil || !strings.Contains(q, "x.on_hand = 0") || !slices.Contains(args, any(`%dam%50\%\_\\%`)) ||
		!slices.Contains(args, any(`Đầm  50%_\`)) {
		t.Errorf("câu tìm: %v %v %s", err, args, q)
	}
	if _, _, err := reporting.StockMatchQuery(s, reporting.StockMatch{Level: "x.on_hand"}); !errors.Is(err, reporting.ErrBadParams) {
		t.Errorf("mức tồn lạ: %v", err)
	}
}
