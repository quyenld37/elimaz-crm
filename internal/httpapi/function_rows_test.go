package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// Bảng chức năng (ADR-50): mỗi dòng dùng được, tích một mình, là dùng được.

// modifierRows là các dòng chỉ bổ nghĩa cho một việc khác (khóa kiểm trong handler): khóa của dòng → khóa của dòng nền phải
// tích cùng và API của việc đó.
func modifierRows() map[identity.Permission]splitRoute {
	return map[identity.Permission]splitRoute{
		"order.copy":                     {"order.create", "createOrder"},
		"order.discount":                 {"order.create", "createOrder"},
		"order.price":                    {"order.create", "createOrder"},
		"catalog.cost.read":              {"catalog.read", "listProducts"},
		"customer.phone.read":            {"order.read", "listOrders"},
		"inventory.documents.note":       {"inventory.documents.update", "editPostedStockDocument"},
		"inventory.move_lines.update":    {"inventory.documents.update", "editPostedStockDocument"},
		"inventory.move_lines.delete":    {"inventory.documents.update", "editPostedStockDocument"},
		"affiliate.attribution.override": {"affiliate.attribution.manage", "setAffiliateOrderAttribution"},
	}
}

// handlerRows là các dòng mà route chỉ đòi khóa kèm, khóa chính kiểm trong handler: khóa của dòng → API.
func handlerRows() map[identity.Permission]string {
	return map[identity.Permission]string{
		"catalog.status":                      "updateProduct",
		"inventory.documents.update":          "editPostedStockDocument",
		"inventory.supplier_documents.update": "editPostedStockDocument",
		"inventory.receipt.create":            "createStockDocument",
		"inventory.supplier_return.create":    "createStockDocument",
		"report.source.read":                  "getOrderSourceFunnel",
		"report.channel.read":                 "getOrderSourceFunnel",
		"affiliate.attribution.release":       "decideAffiliateChangeRequest",
		"pos.sell":                            "getCurrentPosShift", // Q-3 có createPosSale thì bỏ dòng này
	}
}

// readyRows là các dòng dùng được, theo khóa chính.
func readyRows() map[identity.Permission]identity.FunctionRow {
	out := map[identity.Permission]identity.FunctionRow{}
	for _, r := range identity.Functions() {
		if r.State == identity.FunctionReady && r.Key != "" {
			out[r.Key] = r
		}
	}
	return out
}

// opsOf là API đại diện của dòng có khóa key: mọi route kiểm đúng khóa đó, không có thì theo handlerRows.
func opsOf(key identity.Permission) []string {
	var ops []string
	for _, rt := range Routes {
		if rt.Permission == string(key) {
			ops = append(ops, rt.OperationID)
		}
	}
	if op, ok := handlerRows()[key]; ok && len(ops) == 0 {
		ops = append(ops, op)
	}
	return ops
}

// Không cần database: chỉ tích một dòng thì route của mọi API đại diện cho qua; dòng bổ nghĩa thì tích cùng dòng nền. Dòng
// mới mà không có API nào nhận khóa của nó làm test đỏ.
func TestFunctionRows_OneTickPassesGuard(t *testing.T) {
	t.Parallel()
	pass := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	rows, modifiers := readyRows(), modifierRows()
	for key, row := range rows {
		ticked, ops := []string{row.ID}, opsOf(key)
		if m, ok := modifiers[key]; ok {
			if len(ops) != 0 {
				t.Errorf("%s có route riêng %v, không phải dòng bổ nghĩa", key, ops)
			}
			ticked, ops = append(ticked, rows[m.key].ID), []string{m.op}
		}
		if len(ops) == 0 {
			t.Errorf("%s (%s): không API nào nhận khóa này", row.ID, key)
		}
		u := identity.AuthUser{}
		for _, p := range identity.PermissionsOf(ticked) {
			u.Grants = append(u.Grants, identity.Grant{Permission: p, Scope: identity.Scope{Type: identity.ScopeAll}})
		}
		for _, op := range ops {
			rt := routeOf(t, op)
			rec := httptest.NewRecorder()
			req := httptest.NewRequestWithContext(context.WithValue(t.Context(), authUserKey{}, u), rt.Method, "/", http.NoBody)
			guard(rt, pass).ServeHTTP(rec, req)
			if rec.Code != http.StatusNoContent {
				t.Errorf("chỉ tích %s mà %s trả %d", row.ID, op, rec.Code)
			}
		}
	}
}

// rowCall là một yêu cầu thật của một dòng.
type rowCall struct{ method, path, body string }

// realCalls: yêu cầu có dữ liệu thật cho các dòng có kiểm thêm trong handler (kho, loại phiếu, phần sửa). Dòng khác gọi route
// với mã ngẫu nhiên.
func realCalls(t *testing.T, e *invAPIEnv) map[identity.Permission]rowCall {
	t.Helper()
	const docs = "/api/v1/inventory/documents"
	v := e.variant(e.w1, 10)
	lines := fmt.Sprintf(`[{"variantId":%q,"quantity":2}]`, v)
	other, otherVer := e.posted("import", e.w1, lines)
	supplier, supplierVer := e.supplierDraft("import", e.w1, v)
	mustOK(t, "ghi sổ phiếu nhà cung cấp", e.post(supplier, supplierVer, invManager, "rows-post"), http.StatusOK)
	gone, goneVer := e.posted("import", e.w1, lines)
	edit := func(id string, version int, party string) rowCall {
		return rowCall{http.MethodPut, docs + "/" + id + "/posted", fmt.Sprintf(`{"version":%d,"party":%q,"note":"","lines":%s}`, version, party, lines)}
	}
	at := "?warehouseId=" + e.w1.String()
	return map[identity.Permission]rowCall{
		"inventory.balance.read":              {http.MethodGet, "/api/v1/inventory/balances" + at, ""},
		"inventory.documents.read":            {http.MethodGet, docs + at, ""},
		"inventory.documents.detail":          {http.MethodGet, docs + "/" + other, ""},
		"inventory.move_lines.read":           {http.MethodGet, "/api/v1/inventory/move-lines" + at, ""},
		"inventory.stocktake.read":            {http.MethodGet, "/api/v1/inventory/stocktakes" + at, ""},
		"inventory.receipt.create":            {http.MethodPost, docs, supplierDocBody("import", e.w1)},
		"inventory.supplier_return.create":    {http.MethodPost, docs, supplierDocBody("export", e.w1)},
		"inventory.documents.update":          edit(other, otherVer, "other"),
		"inventory.supplier_documents.update": edit(supplier, supplierVer+1, "supplier"),
		"inventory.documents.delete":          {http.MethodPost, docs + "/" + gone + "/delete", versionBody(goneVer)},
		"catalog.status":                      {http.MethodPatch, "/api/v1/catalog/products/" + e.product.String(), `{"version":1,"status":"out_of_stock"}`},
		"report.source.read":                  {http.MethodGet, "/api/v1/reports/sales/source-funnel" + statusDays + "&sourceId=" + uuid.NewString(), ""},
		"report.channel.read":                 {http.MethodGet, "/api/v1/reports/sales/source-funnel" + statusDays + "&channel=facebook", ""},
	}
}

// Qua HTTP: mỗi dòng dùng được có một người chỉ tích dòng đó; API đại diện không trả 403. Dòng có yêu cầu thật phải thành
// công.
func TestFunctionRows_OneTickAPI(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	calls := realCalls(t, e)
	modifiers := modifierRows()
	param := regexp.MustCompile(`\{[^}]+\}`)
	i := 0
	for key, row := range readyRows() {
		if _, ok := modifiers[key]; ok {
			continue
		}
		i++
		email := fmt.Sprintf("dong-%d@elimaz.test", i)
		var perms []string
		for _, p := range identity.PermissionsOf([]string{row.ID}) {
			perms = append(perms, string(p))
		}
		e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, email, "active"), perms, "all", "")
		c, isReal := calls[key]
		if !isReal {
			rt := routeOf(t, opsOf(key)[0])
			_, path, _ := strings.Cut(rt.Pattern, " ")
			c = rowCall{rt.Method, param.ReplaceAllString(path, uuid.NewString()), ""}
		}
		idem := ""
		if c.method != http.MethodGet {
			idem = fmt.Sprintf("row-%d", i)
		}
		rec := e.do(c.method, c.path, email, idem, c.body)
		if rec.Code == http.StatusForbidden || isReal && rec.Code >= http.StatusBadRequest {
			t.Errorf("chỉ tích %s: %s %s trả %d %s", row.ID, c.method, c.path, rec.Code, rec.Body.String())
		}
	}
}
