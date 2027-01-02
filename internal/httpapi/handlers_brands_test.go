package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
)

const catalogFull = "du@elimaz.test" // đủ khóa của việc 15 (thương hiệu, giá sỉ, lịch sử sửa, khuyến mại)

func newDetailsAPIEnv(t *testing.T) *catalogAPIEnv {
	t.Helper()
	e := newCatalogAPIEnv(t)
	u := e.staff.User(t, e.tenant, catalogFull, "active")
	e.staff.Grant(t, e.tenant, u, withSplit("catalog.manage", "catalog.read", "catalog.cost.read", "catalog.brand.manage",
		"catalog.wholesale.read", "catalog.log.read", "promotion.read", "inventory.read"), "all", "")
	return e
}

func (e *catalogAPIEnv) list(path, email string) []map[string]any {
	e.t.Helper()
	rec := e.do(http.MethodGet, path, email, "", "")
	var out []map[string]any
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &out) != nil {
		e.t.Fatalf("GET %s: %d %s", path, rec.Code, rec.Body.String())
	}
	return out
}

// Thương hiệu qua API: người chỉ có catalog.manage đọc được, không ghi được; tạo, sửa, xóa; còn mẫu gắn → 409 kèm số mẫu;
// shop khác không thấy.
func TestBrandAPI(t *testing.T) {
	t.Parallel()
	e := newDetailsAPIEnv(t)
	const path = "/api/v1/catalog/brands"
	expect(t, "thiếu khóa thương hiệu", e.do(http.MethodPost, path, catalogManager, "b0", `{"name":"Elimaz"}`),
		http.StatusForbidden, "forbidden")
	rec := e.do(http.MethodPost, path, catalogFull, "b1", `{"name":"Elimaz","code":"ELZ","note":"của shop"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("createBrand: %d %s", rec.Code, rec.Body.String())
	}
	id := decodeJSON(t, rec)["id"].(string) //nolint:forcetypeassert // test
	expect(t, "trùng tên", e.do(http.MethodPost, path, catalogFull, "b2", `{"name":"Elimaz"}`), http.StatusConflict, "already_exists")
	body := strings.Replace(dam01Body, `"code":"DAM01"`, `"code":"DAM01","brandId":"`+id+`"`, 1)
	if rec := e.do(http.MethodPost, "/api/v1/catalog/products", catalogManager, "p1", body); rec.Code != http.StatusCreated ||
		decodeJSON(t, rec)["brandId"] != id {
		t.Fatalf("tạo mẫu kèm thương hiệu: %d %s", rec.Code, rec.Body.String())
	}
	upd := e.do(http.MethodPut, path+"/"+id, catalogFull, "b3", `{"version":1,"name":"Elimaz VN","status":"hidden"}`)
	if b := decodeJSON(t, upd); upd.Code != http.StatusOK || b["version"] != float64(2) || b["productCount"] != float64(1) || b["code"] != "" {
		t.Errorf("updateBrand: %d %v", upd.Code, b)
	}
	inUse := e.do(http.MethodPost, path+"/"+id+"/delete", catalogFull, "b4", `{"version":2}`)
	if b := decodeJSON(t, inUse); inUse.Code != http.StatusConflict || b["error"] != "brand_in_use" || b["products"] != float64(1) {
		t.Errorf("xóa khi còn mẫu: %d %v", inUse.Code, b)
	}
	if got := e.list(path, catalogViewer); len(got) != 1 || got[0]["name"] != "Elimaz VN" || got[0]["status"] != "hidden" {
		t.Errorf("listBrands: %v", got)
	}
	if got := e.list(path, catalogOtherB); len(got) != 0 {
		t.Errorf("shop khác thấy thương hiệu: %v", got)
	}
}

// Trường thêm của mẫu qua API: nhà cung cấp kèm tên, người tạo, giá sỉ; thiếu catalog.wholesale.read thì không thấy giá sỉ và
// gửi giá sỉ (cả null) → 403, không ghi gì; nhà cung cấp cũng vậy với inventory.read; null bỏ từng trường; lịch sử sửa chỉ có tên trường và cần khóa riêng.
func TestProductDetailsAPI(t *testing.T) {
	t.Parallel()
	e := newDetailsAPIEnv(t)
	supplier := uuid.New()
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO inventory.suppliers (id, tenant_id, name, name_search)
		VALUES ($1, $2, 'Xưởng Hà Nội', 'xuong ha noi')`, supplier, e.tenant)
	with := func(extra string) string {
		return strings.Replace(dam01Body, `"code":"DAM01"`, `"code":"DAM01",`+extra, 1)
	}
	const path = "/api/v1/catalog/products"
	expect(t, "tạo kèm giá sỉ, thiếu quyền", e.do(http.MethodPost, path, catalogManager, "p0", with(`"wholesalePrice":250000`)),
		http.StatusForbidden, "forbidden")
	expect(t, "tạo kèm nhà cung cấp, thiếu quyền", e.do(http.MethodPost, path, catalogManager, "p00",
		with(`"supplierId":"`+supplier.String()+`"`)), http.StatusForbidden, "forbidden")
	rec := e.do(http.MethodPost, path, catalogFull, "p1",
		with(`"wholesalePrice":250000,"barcode":"2000000029245","supplierId":"`+supplier.String()+`"`))
	p := decodeJSON(t, rec)
	if rec.Code != http.StatusCreated || p["wholesalePrice"] != float64(250000) || p["barcode"] != "2000000029245" ||
		p["supplierName"] != "Xưởng Hà Nội" || p["createdAt"] == nil || p["createdByName"] == nil {
		t.Fatalf("createProduct: %d %v", rec.Code, p)
	}
	one := path + "/" + p["id"].(string) //nolint:forcetypeassert // test
	if got := decodeJSON(t, e.do(http.MethodGet, one, catalogManager, "", "")); got["wholesalePrice"] != nil || got["barcode"] != "2000000029245" ||
		got["supplierId"] != nil || got["supplierName"] != nil {
		t.Errorf("người thiếu quyền giá sỉ, nhà cung cấp: %v", got)
	}
	expect(t, "bỏ giá sỉ, thiếu quyền", e.do(http.MethodPatch, one, catalogManager, "u0", `{"version":1,"wholesalePrice":null}`),
		http.StatusForbidden, "forbidden")
	expect(t, "bỏ nhà cung cấp, thiếu quyền", e.do(http.MethodPatch, one, catalogManager, "u00", `{"version":1,"supplierId":null}`),
		http.StatusForbidden, "forbidden")
	upd := e.do(http.MethodPatch, one, catalogFull, "u1", `{"version":1,"wholesalePrice":null,"supplierId":null,"barcode":""}`)
	if got := decodeJSON(t, upd); upd.Code != http.StatusOK || got["wholesalePrice"] != nil || got["supplierId"] != nil || got["barcode"] != "" {
		t.Errorf("bỏ trường thêm: %d %v", upd.Code, got)
	}
	expect(t, "lịch sử sửa, thiếu quyền", e.do(http.MethodGet, one+"/history", catalogManager, "", ""), http.StatusForbidden, "forbidden")
	h := e.list(one+"/history", catalogFull)
	if len(h) < 2 || h[0]["action"] != "catalog.product.update" || h[len(h)-1]["action"] == "catalog.product.update" {
		t.Fatalf("lịch sử sửa: %v", h)
	}
	fields, _ := json.Marshal(h[0]["changedFields"])
	if s := string(fields); !strings.Contains(s, "wholesalePrice") || !strings.Contains(s, "supplierId") || strings.Contains(s, "250000") {
		t.Errorf("trường đã sửa: %s", s)
	}
	expect(t, "shop khác", e.do(http.MethodGet, one+"/history", catalogOtherB, "", ""), http.StatusForbidden, "forbidden")
}

// insertCampaign thêm chiến dịch giảm 20% đang chạy; kind khác rỗng thì nhắm vào target.
func insertCampaign(t *testing.T, tx pgx.Tx, tenant, seller uuid.UUID, name, scope, kind string, target uuid.UUID, deleted bool) {
	t.Helper()
	id := uuid.New()
	if _, err := tx.Exec(t.Context(), `INSERT INTO promotion.web_campaigns (id, tenant_id, seller_id, name, percent, scope, state, starts_at,
		ends_at, created_by, deleted_at) VALUES ($1, $2, $3, $4, 20, $5, 'enabled', now() - interval '1 hour', now() + interval '1 day',
		$6, CASE WHEN $7 THEN now() END)`, id, tenant, seller, name, scope, uuid.New(), deleted); err != nil {
		t.Fatal(err)
	}
	if kind == "" {
		return
	}
	if _, err := tx.Exec(t.Context(), `INSERT INTO promotion.web_campaign_targets (tenant_id, campaign_id, target_kind, target_id)
		VALUES ($1, $2, $3, $4)`, tenant, id, kind, target); err != nil {
		t.Fatal(err)
	}
}

// Khuyến mại của mẫu: chiến dịch cả shop, theo danh mục cha của mẫu, đợt flash có biến thể của mẫu đều hiện; chiến dịch của mẫu
// khác và chiến dịch đã xóa thì không.
func TestProductPromotionsAPI(t *testing.T) {
	t.Parallel()
	e := newDetailsAPIEnv(t)
	p := e.createDam01()
	id := uuid.MustParse(p["id"].(string)) //nolint:forcetypeassert // test
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		ctx := t.Context()
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		parent, child, flash, wh := uuid.New(), uuid.New(), uuid.New(), uuid.New()
		campaign := func(name, scope, kind string, target uuid.UUID, deleted bool) {
			insertCampaign(t, tx, e.tenant, seller, name, scope, kind, target, deleted)
		}
		for _, q := range []struct {
			sql  string
			args []any
		}{
			{`INSERT INTO catalog.categories (id, tenant_id, name, slug, depth) VALUES ($1, $2, 'Nữ', 'nu', 1)`, []any{parent, e.tenant}},
			{`INSERT INTO catalog.categories (id, tenant_id, parent_id, name, slug, depth) VALUES ($1, $2, $3, 'Đầm', 'dam', 2)`, []any{child, e.tenant, parent}},
			{`UPDATE catalog.products SET category_id = $1 WHERE id = $2`, []any{child, id}},
			{`INSERT INTO inventory.warehouses (id, tenant_id, operated_by_seller_id, code, name)
				VALUES ($1, $2, $3, 'KFL', 'Kho flash')`, []any{wh, e.tenant, seller}},
			{`INSERT INTO promotion.flash_sales (id, tenant_id, name, starts_at, ends_at, status, created_by)
				VALUES ($1, $2, 'Flash', now() - interval '2 hours', now() + interval '1 hour', 'open', $3)`, []any{flash, e.tenant, uuid.New()}},
			{`INSERT INTO promotion.flash_sale_items (tenant_id, flash_sale_id, seller_id, variant_id, warehouse_id, sale_price, quantity)
				SELECT $1, $2, v.seller_id, v.id, $3, 100000, 5 FROM catalog.variants AS v WHERE v.product_id = $4`, []any{e.tenant, flash, wh, id}},
		} {
			if _, err := tx.Exec(ctx, q.sql, q.args...); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		campaign("Cả shop", "all", "", uuid.Nil, false)
		campaign("Danh mục cha", "categories", "category", parent, false)
		campaign("Đúng mẫu", "products", "product", id, false)
		campaign("Mẫu khác", "products", "product", uuid.New(), false)
		campaign("Đã xóa", "all", "", uuid.Nil, true)
		return nil
	})
	got := e.list("/api/v1/catalog/products/"+id.String()+"/promotions", catalogFull)
	names := map[string]map[string]any{}
	for _, g := range got {
		names[g["name"].(string)] = g //nolint:forcetypeassert // test
	}
	if len(got) != 4 || names["Cả shop"] == nil || names["Danh mục cha"] == nil || names["Đúng mẫu"] == nil {
		t.Fatalf("khuyến mại của mẫu: %v", got)
	}
	if f := names["Flash"]; f["kind"] != "flash" || f["status"] != "active" || f["salePrice"] != float64(100000) {
		t.Errorf("đợt flash: %v", f)
	}
	if c := names["Cả shop"]; c["percent"] != float64(20) || c["status"] != "active" {
		t.Errorf("chiến dịch: %v", c)
	}
	expect(t, "thiếu promotion.read", e.do(http.MethodGet, "/api/v1/catalog/products/"+id.String()+"/promotions", catalogViewer, "", ""),
		http.StatusForbidden, "forbidden")
}
