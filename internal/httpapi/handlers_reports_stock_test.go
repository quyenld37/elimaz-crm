package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// newReportSeed mở database thử, máy chủ khóa của thẻ truy cập, tenant A và bộ dựng dữ liệu báo cáo của tenant đó.
func newReportSeed(t *testing.T) (staff *testkit.Staff, keys *cfaccesstest.AccessKeys, tenant uuid.UUID, seed *reportseed.Seed) {
	t.Helper()
	staff, keys = testkit.OpenStaff(t), cfaccesstest.AccessKeyServer(t)
	tenant = staff.Tenant(t, "A")
	return staff, keys, tenant, reportseed.New(t, staff.Owner, tenant)
}

// GET /api/v1/reports/inventory/stock và /movements (Task 234): dạng JSON đúng hợp đồng (nguồn live, không
// firstSnapshotDay khi chưa chụp; nextCursor khi còn trang); người chỉ có kho W1 không thấy W2, lọc W2 → 403 forbidden;
// ngày đã qua chưa chụp → 404 no_snapshot; ngày mai → 400 bad_date; xuất nhập tồn kỳ 15/11 đúng số.
func TestReportsStock_Report(t *testing.T) {
	t.Parallel()
	staff, keys, tenant, seed := newReportSeed(t)
	w1, w2 := seed.Warehouse("Kho 1"), seed.Warehouse("Kho 2")
	a, b := seed.Variant(seed.Own(), "Áo A", "AO-A-S"), seed.Variant(seed.Own(), "Áo A", "AO-A-M")
	at := time.Date(2026, 11, 15, 10, 0, 0, 0, reporting.VN)
	seed.Ledger(a, w1, "on_hand", 5, "import", at)
	seed.Ledger(b, w1, "on_hand", 3, "import", at)
	seed.Ledger(a, w2, "on_hand", 7, "import", at)
	seed.Ledger(a, w1, "on_hand", -1, "order", at.Add(time.Hour))
	staff.Grant(t, tenant, staff.User(t, tenant, "chu@elimaz.test", "active"), []string{"report.inventory.read"}, "all", "")
	staff.Grant(t, tenant, staff.User(t, tenant, "k1@elimaz.test", "active"), []string{"report.inventory.read"}, "warehouse", w1.String())
	srv := testServer(t, staff, keys, 0)
	get := func(path, email string) *httptest.ResponseRecorder {
		return serveAs(srv, keys, http.MethodGet, path, email, "", "")
	}

	type stockBody struct {
		Status, Date, Source string
		FirstSnapshotDay     *string `json:"firstSnapshotDay"`
		NextCursor           *string `json:"nextCursor"`
		Rows                 []map[string]any
	}
	var stock stockBody
	decodeOK(t, get("/api/v1/reports/inventory/stock?limit=2", "chu@elimaz.test"), &stock)
	if stock.Status != "ready" || stock.Source != "live" || stock.Date != reporting.Today(time.Now()) || stock.FirstSnapshotDay != nil ||
		len(stock.Rows) != 2 || stock.NextCursor == nil {
		t.Fatalf("trang 1: %+v", stock)
	}
	first := stock.Rows[0]
	for k, v := range map[string]any{
		"sku": "AO-A-M", "productName": "Áo A", "warehouseName": "Kho 1", "onHand": 3.0, "held": 0.0,
		"inTransit": 0.0, "damaged": 0.0, "available": 3.0, "variantId": b.String(), "warehouseId": w1.String(), "color": "Mặc định", "size": "AO-A-M",
	} {
		if first[k] != v {
			t.Errorf("dòng đầu %s = %v, mong %v", k, first[k], v)
		}
	}
	cursor := *stock.NextCursor
	stock = stockBody{}
	decodeOK(t, get("/api/v1/reports/inventory/stock?limit=2&cursor="+cursor, "chu@elimaz.test"), &stock)
	if len(stock.Rows) != 1 || stock.NextCursor != nil || stock.Rows[0]["onHand"] != 7.0 {
		t.Errorf("trang 2: %+v", stock)
	}
	stock = stockBody{}
	decodeOK(t, get("/api/v1/reports/inventory/stock?q=ao-a-s", "k1@elimaz.test"), &stock)
	if len(stock.Rows) != 1 || stock.Rows[0]["onHand"] != 4.0 || stock.Rows[0]["warehouseId"] != w1.String() {
		t.Errorf("kho 1, tiền tố: %+v", stock.Rows)
	}

	expect(t, "kho ngoài phạm vi", get("/api/v1/reports/inventory/stock?warehouseId="+w2.String(), "k1@elimaz.test"), http.StatusForbidden, "forbidden")
	expect(t, "chưa chụp", get("/api/v1/reports/inventory/stock?date=2026-11-16", "chu@elimaz.test"), http.StatusNotFound, "no_snapshot")
	expect(t, "ngày mai", get("/api/v1/reports/inventory/stock?date="+reporting.Today(time.Now().Add(24*time.Hour)), "chu@elimaz.test"),
		http.StatusBadRequest, "bad_date")
	expect(t, "con trỏ hỏng", get("/api/v1/reports/inventory/stock?cursor=x", "chu@elimaz.test"), http.StatusBadRequest, "bad_params")

	checkMovementsHTTP(t, get, w1.String(), w2.String())
}

// totalsAPIEnv dựng áo giá bán 100.000, Giá vốn 60.000: kho 1 tồn 5, giữ 1; kho 2 tồn 1, giữ 3 (có thể bán −2); quần tồn 3
// ở kho 1, chưa có Giá vốn. Trả hàm GET tổng tồn theo email và mã hai kho.
func totalsAPIEnv(t *testing.T) (get func(query, email string) *httptest.ResponseRecorder, w1, w2 uuid.UUID) {
	t.Helper()
	staff, keys := testkit.OpenStaff(t), cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	seed := reportseed.New(t, staff.Owner, tenant)
	w1, w2 = seed.Warehouse("Kho 1"), seed.Warehouse("Kho 2")
	a, b := seed.Variant(seed.Own(), "Áo A", "AO-A"), seed.Variant(seed.Own(), "Quần B", "QU-B")
	staff.ExecSQL(t, tenant, "INSERT INTO inventory.variant_costs (tenant_id, variant_id, avg_cost) VALUES ($1, $2, 60000)", tenant, a)
	at := time.Date(2026, 11, 15, 10, 0, 0, 0, reporting.VN)
	seed.Ledger(a, w1, "on_hand", 5, "import", at)
	seed.Ledger(a, w1, "held", 1, "order", at)
	seed.Ledger(a, w2, "on_hand", 1, "import", at)
	seed.Ledger(a, w2, "held", 3, "order", at)
	seed.Ledger(b, w1, "on_hand", 3, "import", at)
	for email, g := range map[string]struct {
		perms     []string
		scope, id string
	}{
		"chu@elimaz.test":      {[]string{"report.inventory.read", "catalog.cost.read"}, "all", ""},
		"khonggia@elimaz.test": {[]string{"report.inventory.read"}, "all", ""},
		"k1@elimaz.test":       {[]string{"report.inventory.read"}, "warehouse", w1.String()},
		"giavon@elimaz.test":   {[]string{"catalog.cost.read", "report.sales.read"}, "all", ""},
	} {
		staff.Grant(t, tenant, staff.User(t, tenant, email, "active"), g.perms, g.scope, g.id)
	}
	srv := testServer(t, staff, keys, 0)
	return func(query, email string) *httptest.ResponseRecorder {
		return serveAs(srv, keys, http.MethodGet, "/api/v1/reports/inventory/stock/totals"+query, email, "", "")
	}, w1, w2
}

// GET /api/v1/reports/inventory/stock/totals: người có catalog.cost.read nhận đủ số, kể cả giá trị âm; lọc nhiều kho; kho
// ngoài phạm vi → 403 forbidden; tham số sai → 400 bad_params; thiếu report.inventory.read → 403.
func TestStockTotals_API(t *testing.T) {
	t.Parallel()
	get, w1, w2 := totalsAPIEnv(t)
	for _, c := range []struct{ name, query, email, want string }{
		{"mọi kho", "", "chu@elimaz.test", `{"quantity":9,"held":4,"inTransit":0,"available":5,"saleValue":500000,"costValue":120000,"missingCost":1,"rowCount":3,"missingCostRows":1}`},
		{"hai kho", "?warehouseIds=" + w1.String() + "&warehouseIds=" + w2.String(), "chu@elimaz.test", `{"quantity":9,"held":4,"inTransit":0,"available":5,"saleValue":500000,"costValue":120000,"missingCost":1,"rowCount":3,"missingCostRows":1}`},
		{"kho 2 âm", "?warehouseIds=" + w2.String(), "chu@elimaz.test", `{"quantity":1,"held":3,"inTransit":0,"available":-2,"saleValue":-200000,"costValue":-120000,"missingCost":0,"rowCount":1,"missingCostRows":0}`},
		{"tiền tố SKU", "?q=qu-", "chu@elimaz.test", `{"quantity":3,"held":0,"inTransit":0,"available":3,"saleValue":300000,"costValue":0,"missingCost":1,"rowCount":1,"missingCostRows":1}`},
		{"sản phẩm không có", "?productId=" + uuid.NewString(), "chu@elimaz.test", `{"quantity":0,"held":0,"inTransit":0,"available":0,"saleValue":0,"costValue":0,"missingCost":0,"rowCount":0,"missingCostRows":0}`},
		{"tìm theo tên, còn hàng", "?search=quan&stockLevel=in_stock", "chu@elimaz.test", `{"quantity":3,"held":0,"inTransit":0,"available":3,"saleValue":300000,"costValue":0,"missingCost":1,"rowCount":1,"missingCostRows":1}`},
	} {
		rec := get(c.query, c.email)
		if got := strings.TrimSpace(rec.Body.String()); rec.Code != http.StatusOK || got != c.want {
			t.Errorf("%s: %d %s, mong %s", c.name, rec.Code, got, c.want)
		}
	}
	expect(t, "kho ngoài phạm vi", get("?warehouseIds="+w1.String()+"&warehouseIds="+w2.String(), "k1@elimaz.test"), http.StatusForbidden, "forbidden")
	expect(t, "mã kho sai", get("?warehouseIds=kho", "chu@elimaz.test"), http.StatusBadRequest, "bad_params")
	expect(t, "tiền tố quá dài", get("?q="+strings.Repeat("A", 65), "chu@elimaz.test"), http.StatusBadRequest, "bad_params")
	expect(t, "mức tồn lạ", get("?stockLevel=het", "chu@elimaz.test"), http.StatusBadRequest, "bad_params")
	expect(t, "chữ tìm quá dài", get("?search="+strings.Repeat("a", 101), "chu@elimaz.test"), http.StatusBadRequest, "bad_params")
	expect(t, "không quyền tồn", get("", "giavon@elimaz.test"), http.StatusForbidden, "forbidden")
}

// Người thiếu catalog.cost.read: thân không có chuỗi costValue, missingCost (không phải null hay 0), các số khác vẫn đủ.
func TestStockTotals_NoCostPermission(t *testing.T) {
	t.Parallel()
	get, _, _ := totalsAPIEnv(t)
	for email, want := range map[string]string{
		"khonggia@elimaz.test": `{"quantity":9,"held":4,"inTransit":0,"available":5,"saleValue":500000,"rowCount":3}`,
		"k1@elimaz.test":       `{"quantity":8,"held":1,"inTransit":0,"available":7,"saleValue":700000,"rowCount":2}`,
	} {
		rec := get("", email)
		body := strings.TrimSpace(rec.Body.String())
		if rec.Code != http.StatusOK || body != want {
			t.Errorf("%s: %d %s, mong %s", email, rec.Code, body, want)
		}
		if strings.Contains(body, "costValue") || strings.Contains(body, "missingCost") {
			t.Errorf("%s thiếu quyền mà thấy giá vốn: %s", email, body)
		}
	}
}

// checkMovementsHTTP: GET xuất nhập tồn kỳ 15/11 của người chỉ có kho 1 (áo A-S: nhập 5, bán 1) đúng số; kho 2 ngoài
// phạm vi → 403; from sau to → 400 bad_date.
func checkMovementsHTTP(t *testing.T, get func(path, email string) *httptest.ResponseRecorder, w1, w2 string) {
	t.Helper()
	var mv struct {
		Status     string
		Period     map[string]string
		NextCursor *string `json:"nextCursor"`
		Rows       []map[string]any
	}
	decodeOK(t, get("/api/v1/reports/inventory/movements?from=2026-11-15&to=2026-11-15&warehouseId="+w1+"&q=AO-A-S", "k1@elimaz.test"), &mv)
	if mv.Status != "ready" || mv.Period["from"] != "2026-11-15" || mv.Period["to"] != "2026-11-15" || len(mv.Rows) != 1 || mv.NextCursor != nil {
		t.Fatalf("xuất nhập tồn: %+v", mv)
	}
	for k, v := range map[string]any{
		"opening": 0.0, "imported": 5.0, "returnedIn": 0.0, "sold": 1.0, "exportedOther": 0.0,
		"adjusted": 0.0, "closing": 4.0, "damagedClosing": 0.0, "sku": "AO-A-S", "warehouseId": w1,
	} {
		if mv.Rows[0][k] != v {
			t.Errorf("xuất nhập tồn %s = %v, mong %v", k, mv.Rows[0][k], v)
		}
	}
	expect(t, "xuất nhập tồn kho ngoài phạm vi", get("/api/v1/reports/inventory/movements?from=2026-11-15&to=2026-11-15&warehouseId="+w2,
		"k1@elimaz.test"), http.StatusForbidden, "forbidden")
	expect(t, "xuất nhập tồn from sau to", get("/api/v1/reports/inventory/movements?from=2026-11-16&to=2026-11-15", "chu@elimaz.test"),
		http.StatusBadRequest, "bad_date")
}

// decodeOK đọc thân 200 vào v.
func decodeOK(t *testing.T, rec *httptest.ResponseRecorder, v any) {
	t.Helper()
	if rec.Code != http.StatusOK {
		t.Fatalf("mã %d (%s)", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), v); err != nil {
		t.Fatal(err)
	}
}
