package httpapi

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	lossUser = "ghi-mat-hang@elimaz.test"
	// lossOtherWh có đủ quyền ghi nhưng chỉ xem vận đơn của kho khác.
	lossOtherWh = "kho-khac-ghi-mat@elimaz.test"
	// lossCorrect sửa sai được vận đơn, nhưng không xử lý được sự cố.
	lossCorrect = "sua-sai-van-don@elimaz.test"
)

// reportLoss mở việc hãng báo mất hàng của vận đơn như ApplyTracking.
func (e *shipAPIEnv) reportLoss(shipment string) {
	e.t.Helper()
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(e.t.Context(), "UPDATE fulfillment.shipments SET needs_review = true WHERE id = $1",
			shipment); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(e.t.Context(), `INSERT INTO fulfillment.shipment_anomalies (tenant_id, shipment_id, kind, detail)
			VALUES ($1, $2, 'lost_or_damaged', '{"canonical": "lost"}')`, e.shop.Tenant, shipment)
		return err //nolint:wrapcheck // test
	})
}

// Hãng báo mất → getShipment có lossReport. Thiếu fulfillment.incidents.work → 403; vận đơn kho khác → 403 (như đọc
// vận đơn); kết quả lạ → 400;
// ghi mất → 200, lossReport hết, một audit có ghi chú đã che SĐT; cùng khóa → cùng thân; khóa khác → 409
// invalid_transition.
func TestRecordShipmentLossAPI(t *testing.T) {
	t.Parallel()
	e := newShipAPIEnv(t)
	tenant := e.shop.Tenant
	e.staff.Grant(t, tenant, e.staff.User(t, tenant, lossUser, "active"),
		[]string{"fulfillment.read", "fulfillment.incidents.work"}, "all", "")
	e.staff.Grant(t, tenant, e.staff.User(t, tenant, lossOtherWh, "active"),
		[]string{"fulfillment.read", "fulfillment.incidents.work"}, "warehouse", uuid.NewString())
	e.staff.Grant(t, tenant, e.staff.User(t, tenant, lossCorrect, "active"), []string{"fulfillment.read", "fulfillment.correct"}, "all", "")
	id := e.awaitingShipment("a")
	path := "/api/v1/shipments/" + id + "/loss"
	body := `{"outcome":"lost","note":"SPX hẹn trả lời, gọi 0912345678"}`
	do := func(user, key, b string) (int, string) {
		rec := serveAs(e.srv, e.keys, http.MethodPost, path, user, key, b)
		return rec.Code, rec.Body.String()
	}
	if c, b := do(lossUser, "k0", body); c != http.StatusConflict || !strings.Contains(b, "invalid_transition") {
		t.Fatalf("hãng chưa báo mất = %d %s", c, b)
	}
	e.reportLoss(id)
	_, s := e.get("/api/v1/shipments/" + id)
	if r, _ := s["lossReport"].(map[string]any); r["kind"] != "lost" || r["reportedAt"] == nil {
		t.Fatalf("lossReport = %v", s["lossReport"])
	}
	for _, u := range []string{shipAll, lossCorrect, lossOtherWh} {
		if c, b := do(u, "k-"+u[:4], body); c != http.StatusForbidden {
			t.Fatalf("%s = %d %s, muốn 403", u, c, b)
		}
	}
	if c, b := do(lossUser, "k1", `{"outcome":"la"}`); c != http.StatusBadRequest {
		t.Fatalf("kết quả lạ = %d %s", c, b)
	}
	c1, b1 := do(lossUser, "k2", body)
	c2, b2 := do(lossUser, "k2", body)
	if c1 != http.StatusOK || c2 != http.StatusOK || b1 != b2 || strings.Contains(b1, "lossReport") {
		t.Fatalf("ghi mất = %d %s\nlần hai = %d %s", c1, b1, c2, b2)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'fulfillment.shipment.loss'
		AND after->>'outcome' = 'lost' AND after->>'reason' LIKE 'SPX%' AND after->>'reason' NOT LIKE '%0912345678%'`); n != 1 {
		t.Fatalf("audit = %d, muốn 1", n)
	}
	if n := e.count(`SELECT count(*) FROM ord.returns WHERE shipment_id = $1 AND kind = 'carrier_return' AND carrier_fault
		AND status = 'restocked'`, id); n != 1 {
		t.Fatalf("phiếu hoàn lỗi hãng = %d, muốn 1", n)
	}
	if c, b := do(lossUser, "k3", body); c != http.StatusConflict || !strings.Contains(b, "invalid_transition") {
		t.Fatalf("ghi lần hai = %d %s", c, b)
	}
}

// Danh sách sự cố: mỗi việc có tên khách, trạng thái và hãng của vận đơn; kinds lọc danh sách, không đổi kindCounts.
func TestShipmentReviewKindsAPI(t *testing.T) {
	t.Parallel()
	e, srv, _, _, inDoubt, missing := newListsAPI(t)
	e.staff.Grant(t, e.shop.Tenant, e.staff.User(t, e.shop.Tenant, lossUser, "active"),
		[]string{"fulfillment.read", "customer.read"}, "all", "")
	// Không có customer.read → không có tên khách.
	if rec := serveAs(srv, e.keys, http.MethodGet, "/api/v1/shipments/review", shipAll, "", ""); rec.Code != http.StatusOK ||
		strings.Contains(rec.Body.String(), "customerName") {
		t.Fatalf("thiếu customer.read = %d %s", rec.Code, rec.Body.String())
	}
	read := func(query string) (items []map[string]any, counts map[string]any) {
		t.Helper()
		rec := serveAs(srv, e.keys, http.MethodGet, "/api/v1/shipments/review"+query, lossUser, "", "")
		body := decodeJSON(t, rec)
		if rec.Code != http.StatusOK {
			t.Fatalf("review%s = %d %v", query, rec.Code, body)
		}
		rows, _ := body["items"].([]any)
		for _, r := range rows {
			m, _ := r.(map[string]any)
			items = append(items, m)
		}
		counts, _ = body["kindCounts"].(map[string]any)
		return items, counts
	}
	want := map[string]any{"in_doubt_create": float64(1), "missing_items": float64(1)}
	for query, ids := range map[string][]uuid.UUID{
		"": {inDoubt, missing}, "?kinds=missing_items": {missing},
		"?kinds=missing_items&kinds=in_doubt_create": {inDoubt, missing}, "?kinds=lost_or_damaged": nil,
	} {
		items, counts := read(query)
		if len(items) != len(ids) || fmt.Sprint(counts) != fmt.Sprint(want) {
			t.Fatalf("review%s: %v, đếm %v", query, items, counts)
		}
		for i, it := range items {
			if it["anomalyId"] != ids[i].String() || it["customerName"] == nil || it["carrierKey"] == nil ||
				it["shipmentStatus"] != "creating" {
				t.Errorf("review%s dòng %d: %v", query, i, it)
			}
		}
	}
}

// requestManualCancel đưa vận đơn về đang chờ hủy, có việc hủy tay mở.
func (e *shipAPIEnv) requestManualCancel(shipment string) {
	e.t.Helper()
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), `WITH s AS (UPDATE fulfillment.shipments SET status = 'cancel_requested', needs_review = true
				WHERE id = $1 RETURNING tenant_id, id)
			INSERT INTO fulfillment.shipment_anomalies (tenant_id, shipment_id, kind) SELECT tenant_id, id, 'manual_cancel' FROM s`, shipment)
		return err //nolint:wrapcheck // test
	})
}

// Hãng không hủy qua API: người có quyền xử lý sự cố ghi được kết quả hủy, không ghi tay được trạng thái, không giao một phần.
// Thiếu quyền, vận đơn kho khác → 403; lý do khoảng trắng → 422; không có việc hủy tay → 409; ghi rồi → vận đơn đổi, việc
// đóng, audit đã che SĐT; cùng khóa → cùng thân; khóa khác → 409.
func TestResolveShipmentCancelAPI(t *testing.T) {
	t.Parallel()
	e := newShipAPIEnv(t)
	tenant := e.shop.Tenant
	perms := []string{"fulfillment.read", "fulfillment.incidents.work"}
	e.staff.Grant(t, tenant, e.staff.User(t, tenant, lossUser, "active"), perms, "all", "")
	e.staff.Grant(t, tenant, e.staff.User(t, tenant, lossOtherWh, "active"), perms, "warehouse", uuid.NewString())
	do := func(user, path, key, b string) (int, string) {
		rec := serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/shipments/"+path, user, key, b)
		return rec.Code, rec.Body.String()
	}
	const body = `{"result":"cancelled","reason":"SPX báo đã hủy, gọi 0912345678"}`
	for i, c := range []struct{ body, status string }{
		{body, "cancelled"}, {`{"result":"not_cancelled","reason":"Hàng ở bưu cục"}`, "shipping"},
	} {
		key := fmt.Sprintf("c%d-", i)
		id := e.awaitingShipment(key)
		path := id + "/resolve-cancel"
		if code, b := do(lossUser, path, key+"0", c.body); code != http.StatusConflict || !strings.Contains(b, "invalid_transition") {
			t.Fatalf("không có việc hủy tay = %d %s", code, b)
		}
		e.requestManualCancel(id)
		for _, u := range []string{shipAll, lossOtherWh} {
			if code, b := do(u, path, key+u[:4], c.body); code != http.StatusForbidden {
				t.Fatalf("%s = %d %s, muốn 403", u, code, b)
			}
		}
		manual := fmt.Sprintf(`{"to":"cancelled","at":%q,"reason":"x"}`, time.Now().UTC().Format(time.RFC3339))
		if code, b := do(lossUser, id+"/manual-status", key+"m", manual); code != http.StatusForbidden {
			t.Fatalf("ghi tay trạng thái = %d %s, muốn 403", code, b)
		}
		if code, b := do(lossUser, path, key+"1", `{"result":"cancelled","reason":"  "}`); code != http.StatusUnprocessableEntity {
			t.Fatalf("lý do khoảng trắng = %d %s", code, b)
		}
		c1, b1 := do(lossUser, path, key+"2", c.body)
		c2, b2 := do(lossUser, path, key+"2", c.body)
		if c1 != http.StatusOK || c2 != http.StatusOK || b1 != b2 || !strings.Contains(b1, `"status":"`+c.status+`"`) {
			t.Fatalf("ghi kết quả = %d %s\nlần hai = %d %s", c1, b1, c2, b2)
		}
		e.wantCancelRecorded(id)
		if code, b := do(lossUser, path, key+"3", c.body); code != http.StatusConflict {
			t.Fatalf("ghi lần hai = %d %s", code, b)
		}
	}
}

// wantCancelRecorded: việc hủy tay đã đóng, có đúng một dòng audit đã che SĐT.
func (e *shipAPIEnv) wantCancelRecorded(shipment string) {
	e.t.Helper()
	if n := e.count(`SELECT count(*) FROM fulfillment.shipment_anomalies WHERE shipment_id = $1 AND status = 'resolved'`, shipment); n != 1 {
		e.t.Fatalf("việc đã đóng = %d, muốn 1", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'fulfillment.shipment.resolve_cancel'
		AND entity_id = $1 AND after->>'reason' NOT LIKE '%0912345678%'`, shipment); n != 1 {
		e.t.Fatalf("audit = %d, muốn 1", n)
	}
}
