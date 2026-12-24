package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
)

// createCosted tạo mẫu GIA01 hai biến thể (đỏ có giá nhập 100.000, đen chưa có) bằng người xem được giá, đặt Giá vốn
// 150.000 cho biến thể đỏ (KHO-2 mới có đường ghi thật) và trả mã mẫu, mã hai biến thể.
func (e *catalogAPIEnv) createCosted() (product string, variants []string) {
	t := e.t
	t.Helper()
	rec := e.do(http.MethodPost, "/api/v1/catalog/products", catalogManager, "g1", `{"code":"GIA01","name":"Áo có giá","variants":[
		{"sku":"GIA01-DO","color":"Đỏ","size":"S","price":350000,"costPrice":100000},
		{"sku":"GIA01-DEN","color":"Đen","size":"S","price":350000}]}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("createProduct: %d %s", rec.Code, rec.Body.String())
	}
	p := decodeJSON(t, rec)
	variants = variantIDsOf(t, p)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "INSERT INTO inventory.variant_costs (tenant_id, variant_id, avg_cost) VALUES ($1, $2, 150000)",
			e.tenant, variants[0])
		return err //nolint:wrapcheck // test
	})
	return p["id"].(string), variants //nolint:forcetypeassert // test
}

// version đọc version hiện tại của dòng id trong bảng catalog.<table>.
func (e *catalogAPIEnv) version(table, id string) int {
	e.t.Helper()
	return e.staff.CountIn(e.t, e.tenant, "SELECT version FROM catalog."+table+" WHERE id = $1", id)
}

// TestCatalogAPI_CostHidden (SP-2): sáu thao tác sản phẩm, biến thể trả kèm giá. Người thiếu catalog.cost.read nhận thân không có
// khóa costPrice, avgCost (không phải null hay 0); người có quyền nhận đúng số. Mỗi thao tác chạy cho cả hai người.
func TestCatalogAPI_CostHidden(t *testing.T) {
	t.Parallel()
	e := newCatalogAPIEnv(t)
	pid, vs := e.createCosted()
	products, product, red := "/api/v1/catalog/products", "/api/v1/catalog/products/"+pid, "/api/v1/catalog/variants/"+vs[0]
	const cost, avg = `"costPrice":100000`, `"avgCost":150000`
	for _, c := range []struct {
		op     string
		status int
		call   func(who, key string, seesCost bool) *httptest.ResponseRecorder
		want   []string // người có quyền phải thấy
	}{
		{"getProduct", http.StatusOK, func(who, _ string, _ bool) *httptest.ResponseRecorder {
			return e.do(http.MethodGet, product, who, "", "")
		}, []string{cost, avg}},
		{"createProduct", http.StatusCreated, func(who, key string, seesCost bool) *httptest.ResponseRecorder {
			return e.do(http.MethodPost, products, who, key, fmt.Sprintf(`{"code":"MOI-%s","name":"Mới","variants":[
				{"sku":"MOI-%s","color":"Đỏ","size":"S","price":1%s}]}`, key, key, costField(seesCost)))
		}, []string{cost}},
		{"updateProduct", http.StatusOK, func(who, key string, _ bool) *httptest.ResponseRecorder {
			return e.do(http.MethodPatch, product, who, key, fmt.Sprintf(`{"version":%d,"name":"Tên %s"}`, e.version("products", pid), key))
		}, []string{cost, avg}},
		{"addVariant", http.StatusCreated, func(who, key string, seesCost bool) *httptest.ResponseRecorder {
			return e.do(http.MethodPost, product+"/variants", who, key, fmt.Sprintf(
				`{"productVersion":%d,"sku":"GIA01-%s","color":"Màu %s","size":"S","price":1%s}`,
				e.version("products", pid), key, key, costField(seesCost)))
		}, []string{cost}},
		{"updateVariant", http.StatusOK, func(who, key string, _ bool) *httptest.ResponseRecorder {
			return e.do(http.MethodPatch, red, who, key, fmt.Sprintf(`{"version":%d,"price":360000}`, e.version("variants", vs[0])))
		}, []string{cost, avg}},
		{"reorderProductVariants", http.StatusOK, func(who, key string, _ bool) *httptest.ResponseRecorder {
			ids := variantIDsOf(t, decodeJSON(t, e.do(http.MethodGet, product, who, "", "")))
			ids[0], ids[1] = ids[1], ids[0]
			return e.do(http.MethodPut, product+"/variants/order", who, key,
				fmt.Sprintf(`{"productVersion":%d,"variantIds":%s}`, e.version("products", pid), idsJSON(ids)))
		}, []string{cost, avg}},
	} {
		for _, who := range []string{catalogNoCost, catalogManager} {
			sees := who == catalogManager
			key := fmt.Sprintf("%s-%t", c.op, sees)
			want := c.want
			if !sees {
				want = nil
			}
			checkCosts(t, key, c.call(who, key, sees), c.status, want...)
		}
	}
	// Biến thể đen chưa có giá nhập, giá vốn: người có quyền cũng không nhận khóa nào.
	checkCosts(t, "biến thể chưa có giá", e.do(http.MethodPatch, "/api/v1/catalog/variants/"+vs[1], catalogManager, "den",
		fmt.Sprintf(`{"version":%d,"price":1}`, e.version("variants", vs[1]))), http.StatusOK)
}

// checkCosts: thân câu trả lời có đủ các mẩu want; want rỗng thì không được có khóa costPrice hay avgCost nào.
func checkCosts(t *testing.T, name string, rec *httptest.ResponseRecorder, status int, want ...string) {
	t.Helper()
	body := rec.Body.String()
	if rec.Code != status {
		t.Errorf("%s: %d %s, mong %d", name, rec.Code, body, status)
		return
	}
	if len(want) == 0 && (strings.Contains(body, "costPrice") || strings.Contains(body, "avgCost")) {
		t.Errorf("%s: không được có giá nhập, giá vốn: %s", name, body)
	}
	for _, w := range want {
		if !strings.Contains(body, w) {
			t.Errorf("%s: thiếu %s: %s", name, w, body)
		}
	}
}

// costField là phần giá nhập gửi kèm biến thể mới (chỉ người có quyền gửi được).
func costField(sees bool) string {
	if sees {
		return `,"costPrice":100000`
	}
	return ""
}

// TestCatalogAPI_UpdateVariant_KeepsCostWithoutPermission (SP-2): người thiếu quyền đổi giá bán thì giá nhập giữ nguyên;
// gửi costPrice (số hay null) → 403 và không trường nào khác trong yêu cầu được ghi; người có quyền sửa, bỏ được.
func TestCatalogAPI_UpdateVariant_KeepsCostWithoutPermission(t *testing.T) {
	t.Parallel()
	e := newCatalogAPIEnv(t)
	_, vs := e.createCosted()
	path := "/api/v1/catalog/variants/" + vs[0]
	state := func(name, want string) {
		t.Helper()
		if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM catalog.variants
			WHERE id = $1 AND concat_ws('/', price, coalesce(cost_price::text, 'null'), version) = $2`, vs[0], want); n != 1 {
			t.Errorf("%s: dòng trong database khác %s (giá bán/giá nhập/version)", name, want)
		}
	}
	expect(t, "đổi giá bán", e.do(http.MethodPatch, path, catalogNoCost, "k1", `{"version":1,"price":390000}`), http.StatusOK, "")
	state("đổi giá bán", "390000/100000/2")
	expect(t, "gửi giá nhập", e.do(http.MethodPatch, path, catalogNoCost, "k2", `{"version":2,"price":1,"costPrice":5}`),
		http.StatusForbidden, "forbidden")
	expect(t, "bỏ giá nhập", e.do(http.MethodPatch, path, catalogNoCost, "k3", `{"version":2,"price":1,"costPrice":null}`),
		http.StatusForbidden, "forbidden")
	state("sau hai lần 403", "390000/100000/2")
	// 403 không giữ khóa chống trùng: sửa yêu cầu rồi gửi lại cùng khóa vẫn chạy.
	expect(t, "gửi lại cùng khóa", e.do(http.MethodPatch, path, catalogNoCost, "k2", `{"version":2,"price":380000}`), http.StatusOK, "")
	expect(t, "người có quyền bỏ giá nhập", e.do(http.MethodPatch, path, catalogManager, "k4", `{"version":3,"costPrice":null}`),
		http.StatusOK, "")
	state("người có quyền bỏ giá nhập", "380000/null/4")
}

// TestCatalogAPI_CreateWithCostNeedsPermission (SP-2): tạo mẫu, thêm biến thể kèm costPrice (chỉ cần một biến thể có) khi
// thiếu quyền → 403, không mẫu, không biến thể, không dòng nhật ký nào được ghi.
func TestCatalogAPI_CreateWithCostNeedsPermission(t *testing.T) {
	t.Parallel()
	e := newCatalogAPIEnv(t)
	pid, _ := e.createCosted()
	count := func() [3]int {
		return [3]int{
			e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM catalog.products"),
			e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM catalog.variants"),
			e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM identity.audit_logs"),
		}
	}
	before := count()
	expect(t, "createProduct", e.do(http.MethodPost, "/api/v1/catalog/products", catalogNoCost, "n1", `{"code":"GIA02","name":"X","variants":[
		{"sku":"GIA02-A","color":"Đỏ","size":"S","price":1},{"sku":"GIA02-B","color":"Đen","size":"S","price":1,"costPrice":0}]}`),
		http.StatusForbidden, "forbidden")
	expect(t, "addVariant", e.do(http.MethodPost, "/api/v1/catalog/products/"+pid+"/variants", catalogNoCost, "n2",
		`{"productVersion":1,"sku":"GIA01-X","color":"Xanh","size":"S","price":1,"costPrice":5}`), http.StatusForbidden, "forbidden")
	if after := count(); after != before {
		t.Errorf("403 mà vẫn ghi (mẫu, biến thể, nhật ký): %v → %v", before, after)
	}
}
