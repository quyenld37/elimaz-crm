package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

const dispatchNoRead = "khong-doc-cho-duyet@elimaz.test"

type drSeeded struct {
	id   uuid.UUID
	code string
}

// drSeed tạo một đơn và ghi quyết định "Cần duyệt" cho nó với các luật results.
func drSeed(t *testing.T, e *orderAPIEnv, name string, results ...fulfillment.RuleResult) drSeeded {
	t.Helper()
	v := e.variant(e.shop.Seller, 250000, 5)
	o := e.mustCreate(name, orderBody(30000, line(v, 1)))
	s := drSeeded{id: uuid.MustParse(fmt.Sprint(o["id"])), code: fmt.Sprint(o["code"])}
	ver, _ := o["version"].(float64)
	d := fulfillment.DispatchDecision{OrderID: s.id, OrderVersion: int64(ver), SettingsVersion: 1, Outcome: fulfillment.OutcomeReview, Results: results}
	if err := tenancy.WithTenant(t.Context(), e.staff.App, e.shop.Tenant, func(tx pgx.Tx) error {
		return fulfillment.RecordDispatchDecision(t.Context(), tx, e.shop.Seller, fulfillment.DispatchFacts{OrderID: s.id, CarrierKey: "viettelpost"}, d)
	}); err != nil {
		t.Fatal(err)
	}
	return s
}

func drBlock(code, reason string) fulfillment.RuleResult {
	return fulfillment.RuleResult{Code: code, Level: fulfillment.RuleLevelBlock, Status: fulfillment.RuleStatusBlock, Reason: reason}
}

// drGet đọc danh sách với user và query; trả mã, thân, số đơn và số đếm.
func drGet(t *testing.T, e *orderAPIEnv, srv http.Handler, user, query string) (code int, body map[string]any, items []any, counts map[string]any) {
	t.Helper()
	rec := serveAs(srv, e.keys, http.MethodGet, "/api/v1/fulfillment-dispatch-reviews"+query, user, "", "")
	body = decodeJSON(t, rec)
	items, _ = body["items"].([]any)
	counts, _ = body["counts"].(map[string]any)
	return rec.Code, body, items, counts
}

func drSetOrder(t *testing.T, e *orderAPIEnv, id uuid.UUID, set string) {
	t.Helper()
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE ord.orders SET `+set+` WHERE id = $1`, id)
		return err //nolint:wrapcheck // test
	})
}

// Danh sách "Cần duyệt trước khi gửi" qua HTTP (Task 583): fulfillment.read toàn shop thấy đơn bị chặn kèm mọi lý do,
// nhóm, số đếm; lọc nhóm, mã đơn, "đã đổi"; nhóm lạ 400; kho khác không thấy và không đếm; không có fulfillment.read
// 403; đơn đã hủy rời danh sách.
func TestListDispatchReviewsAPI(t *testing.T) {
	t.Parallel()
	e := newOrderAPIEnv(t)
	tenant := e.shop.Tenant
	e.staff.Grant(t, tenant, e.staff.User(t, tenant, shipAll, "active"), []string{"fulfillment.read"}, "all", "")
	e.staff.Grant(t, tenant, e.staff.User(t, tenant, shipW2, "active"), []string{"fulfillment.read"}, "warehouse", uuid.New().String())
	e.staff.User(t, tenant, dispatchNoRead, "active")
	srv := NewServer(testServerDeps(t, e.staff, e.keys, 0))
	a := drSeed(t, e, "dr-a", drBlock("K1", "Khách hoàn 2/5 đơn (40%)"), drBlock("D1", "COD vượt ngưỡng"))
	b := drSeed(t, e, "dr-b", drBlock("A1", "Thiếu số nhà"))

	code, body, items, counts := drGet(t, e, srv, shipAll, "")
	if code != http.StatusOK || len(items) != 2 || counts["total"] != float64(2) || counts["customer"] != float64(1) || counts["address"] != float64(1) {
		t.Fatalf("danh sách = %d %v", code, body)
	}
	first, _ := items[0].(map[string]any)
	reasons, _ := first["reasons"].([]any)
	if first["orderCode"] != a.code || len(reasons) != 2 || first["carrierKey"] != "viettelpost" || first["changed"] != false || first["orderVersion"] == nil {
		t.Fatalf("đơn đầu = %v", first)
	}
	if r0, _ := reasons[0].(map[string]any); r0["code"] != "K1" || r0["status"] != "block" || r0["reason"] != "Khách hoàn 2/5 đơn (40%)" {
		t.Fatalf("lý do đầu = %v", r0)
	}
	checkDispatchFilters(t, e, srv, b)
	drSetOrder(t, e, a.id, `status = 'cancelled'`)
	if code, body, items, _ := drGet(t, e, srv, shipAll, ""); code != http.StatusOK || len(items) != 1 {
		t.Fatalf("sau hủy = %d %v", code, body)
	}
}

func checkDispatchFilters(t *testing.T, e *orderAPIEnv, srv http.Handler, b drSeeded) {
	t.Helper()
	if code, body, items, _ := drGet(t, e, srv, shipAll, "?group=address"); code != http.StatusOK || len(items) != 1 {
		t.Fatalf("lọc nhóm = %d %v", code, body)
	}
	if code, body, items, _ := drGet(t, e, srv, shipAll, "?code="+b.code); code != http.StatusOK || len(items) != 1 {
		t.Fatalf("lọc mã = %d %v", code, body)
	}
	if code, _, _, _ := drGet(t, e, srv, shipAll, "?group=khac"); code != http.StatusBadRequest {
		t.Fatalf("nhóm lạ = %d, muốn 400", code)
	}
	drSetOrder(t, e, b.id, `version = version + 1`)
	if code, body, items, counts := drGet(t, e, srv, shipAll, "?changed=true"); code != http.StatusOK || len(items) != 1 || counts["changed"] != float64(1) {
		t.Fatalf("đã đổi = %d %v", code, body)
	}
	// Kho khác: không thấy, không đếm. Không có fulfillment.read: 403.
	if code, body, items, counts := drGet(t, e, srv, shipW2, ""); code != http.StatusOK || len(items) != 0 || counts["total"] != float64(0) {
		t.Fatalf("kho khác = %d %v", code, body)
	}
	if code, _, _, _ := drGet(t, e, srv, dispatchNoRead, ""); code != http.StatusForbidden {
		t.Fatalf("không quyền = %d, muốn 403", code)
	}
}
