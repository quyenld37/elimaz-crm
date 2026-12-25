package httpapi

import (
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const catalogKho1 = "kho1@elimaz.test" // xem sản phẩm, xem kho 1; không xem được giá nhập, giá vốn

const productsPath = "/api/v1/catalog/products"

// newListEnv: GIA01 (createCosted) có biến thể đỏ tồn 3 ở kho 1, 4 ở kho 2; Quản lý xem mọi kho, kho1@ chỉ kho 1,
// "xem@" không có quyền kho. Trả mã hai kho và barcode của biến thể đỏ.
func newListEnv(t *testing.T) (e *catalogAPIEnv, w1, w2, barcode string) {
	t.Helper()
	e = newCatalogAPIEnv(t)
	_, vs := e.createCosted()
	seller, first := seedSellerWarehouse(t, e.staff, e.tenant)
	w1 = first.String()
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		if err := tx.QueryRow(t.Context(), `INSERT INTO inventory.warehouses (tenant_id, operated_by_seller_id, code, name)
			VALUES ($1, $2, 'W2', 'Kho phụ') RETURNING id::text`, e.tenant, seller).Scan(&w2); err != nil {
			return err //nolint:wrapcheck // test
		}
		if err := tx.QueryRow(t.Context(), "SELECT barcode FROM catalog.variants WHERE id = $1", vs[0]).Scan(&barcode); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), `INSERT INTO inventory.stock_balances (tenant_id, variant_id, warehouse_id, seller_id, on_hand)
			VALUES ($1, $2, $3, $5, 3), ($1, $2, $4, $5, 4)`, e.tenant, vs[0], w1, w2, seller)
		return err //nolint:wrapcheck // test
	})
	var manager uuid.UUID
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT id FROM identity.users WHERE email = $1", catalogManager).Scan(&manager)
	})
	e.staff.Grant(t, e.tenant, manager, []string{"inventory.read"}, "all", "")
	k := e.staff.User(t, e.tenant, catalogKho1, "active")
	e.staff.Grant(t, e.tenant, k, []string{"catalog.read"}, "all", "")
	e.staff.Grant(t, e.tenant, k, []string{"inventory.read"}, "warehouse", w1)
	return e, w1, w2, barcode
}

// TestProducts_SortCostNeedsPermission (SP-3): sort=cost thiếu catalog.cost.read → 403, cả hai chiều; có quyền → 200.
func TestProducts_SortCostNeedsPermission(t *testing.T) {
	t.Parallel()
	e, _, _, _ := newListEnv(t)
	for _, who := range []string{catalogViewer, catalogNoCost, catalogKho1} {
		for _, q := range []string{"?sort=cost", "?sort=cost&dir=desc&include=variants"} {
			expect(t, who+" "+q, e.do(http.MethodGet, productsPath+q, who, "", ""), http.StatusForbidden, "forbidden")
		}
	}
	expect(t, "Quản lý xếp giá vốn", e.do(http.MethodGet, productsPath+"?sort=cost&dir=desc", catalogManager, "", ""),
		http.StatusOK, "")
}

// TestCatalogAPI_ListWithoutInventoryRead (SP-3): thiếu quyền xem kho thì variants không có khóa stock; stock=,
// sort=onHand, warehouseId → 403. Thiếu quyền xem giá thì không có costPrice, avgCost.
func TestCatalogAPI_ListWithoutInventoryRead(t *testing.T) {
	t.Parallel()
	e, w1, _, _ := newListEnv(t)
	rec := e.do(http.MethodGet, productsPath+"?include=variants", catalogViewer, "", "")
	body := rec.Body.String()
	if rec.Code != http.StatusOK || !strings.Contains(body, `"variants":[`) || !strings.Contains(body, `"total":1`) {
		t.Fatalf("danh sách: %d %s", rec.Code, body)
	}
	for _, key := range []string{`"stock"`, "costPrice", "avgCost"} {
		if strings.Contains(body, key) {
			t.Errorf("không được có %s: %s", key, body)
		}
	}
	for _, q := range []string{
		"?stock=in_stock", "?stock=available", "?stock=low", "?sort=onHand", "?warehouseId=" + w1,
	} {
		expect(t, q, e.do(http.MethodGet, productsPath+q, catalogViewer, "", ""), http.StatusForbidden, "forbidden")
	}
}

// TestCatalogAPI_ListVariants (SP-3): include=variants đủ giá và tồn theo quyền, chỉ các kho người gọi được xem; không
// gửi include thì không có khóa variants; lọc code theo SKU, barcode; con trỏ đổi chiều → 400.
func TestCatalogAPI_ListVariants(t *testing.T) {
	t.Parallel()
	e, w1, w2, barcode := newListEnv(t)
	get := func(name, who, query string, want ...string) string {
		t.Helper()
		rec := e.do(http.MethodGet, productsPath+query, who, "", "")
		body := rec.Body.String()
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", name, rec.Code, body)
		}
		for _, w := range want {
			if !strings.Contains(body, w) {
				t.Errorf("%s: thiếu %s: %s", name, w, body)
			}
		}
		return body
	}
	get("Quản lý, mọi kho", catalogManager, "?include=variants", `"costPrice":100000`, `"avgCost":150000`,
		`"stock":{"onHand":7,"inTransit":0,"onShelf":7,"held":0,"damaged":0,"available":7}`)
	get("Quản lý, kho 2", catalogManager, "?include=variants&warehouseId="+w2, `"onHand":4`)
	body := get("chỉ kho 1", catalogKho1, "?include=variants&sort=onHand&dir=desc&stock=in_stock", `"onHand":3`)
	if strings.Contains(body, "costPrice") || strings.Contains(body, "avgCost") || strings.Contains(body, `"onHand":7`) {
		t.Errorf("kho1 thấy giá hay tồn kho khác: %s", body)
	}
	get("kho 1 gửi kho của mình", catalogKho1, "?include=variants&warehouseId="+w1, `"onHand":3`)
	expect(t, "kho ngoài phạm vi", e.do(http.MethodGet, productsPath+"?warehouseId="+w2, catalogKho1, "", ""),
		http.StatusForbidden, "forbidden")
	if body := get("không include", catalogManager, "", `"total":1`); strings.Contains(body, `"variants"`) {
		t.Errorf("không gửi include mà có variants: %s", body)
	}
	get("theo SKU", catalogManager, "?code=gia01-den", `"total":1`, `"code":"GIA01"`)
	get("theo barcode", catalogManager, "?code="+barcode, `"total":1`)
	get("mã không có", catalogManager, "?code=GIA0", `"total":0`)

	rec := e.do(http.MethodPost, productsPath, catalogManager, "list-2",
		`{"code":"GIA02","name":"Áo nữa","variants":[{"sku":"GIA02-S","color":"Đỏ","size":"S","price":1}]}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("createProduct: %d %s", rec.Code, rec.Body.String())
	}
	page := decodeJSON(t, e.do(http.MethodGet, productsPath+"?sort=code&limit=1", catalogManager, "", ""))
	next, _ := page["nextCursor"].(string)
	if next == "" || page["total"] != float64(2) {
		t.Fatalf("trang đầu: %v", page)
	}
	get("trang sau", catalogManager, "?sort=code&limit=1&cursor="+next, `"code":"GIA02"`, `"total":2`)
	for _, q := range []string{"?sort=code&dir=desc&cursor=", "?sort=name&cursor=", "?cursor="} {
		expect(t, "con trỏ khác thứ tự "+q, e.do(http.MethodGet, productsPath+q+next, catalogManager, "", ""),
			http.StatusBadRequest, "invalid_input")
	}
}
