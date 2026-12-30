package httpapi

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

const pointsManager = "tang-diem@elimaz.test" // customer.points.adjust

// pointsEnv là customerAPIEnv có thêm người tặng, trừ điểm và một khách.
func newPointsEnv(t *testing.T) (e *customerAPIEnv, customerID string) {
	t.Helper()
	e = newCustomerAPIEnv(t)
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, pointsManager, "active"),
		[]string{"customer.points.adjust"}, "all", "")
	c := mustOK(t, "tạo khách", e.send(http.MethodPost, "/api/v1/customers", customerWriter, `{"fullName":"Chị Lan"}`),
		http.StatusCreated)
	if c["points"] != float64(0) {
		t.Fatalf("khách mới: points %v", c["points"])
	}
	return e, fmt.Sprint(c["id"])
}

// Tặng, trừ cần customer.points.adjust; điểm hiện ở chi tiết, danh sách khách và sổ (kèm tên người làm); trừ quá → 409
// kèm số đang có; số 0, quá trần, lý do trống → 400; khách không có → 404.
func TestCustomerPointsAPI(t *testing.T) {
	t.Parallel()
	e, id := newPointsEnv(t)
	base := "/api/v1/customers/" + id
	adjust := func(email string, points int, reason string) (int, map[string]any) {
		t.Helper()
		rec := e.send(http.MethodPost, base+"/points/adjust", email, fmt.Sprintf(`{"points":%d,"reason":%q}`, points, reason))
		return rec.Code, decodeJSON(t, rec)
	}
	if code, b := adjust(customerWriter, 200, "khách quen"); code != http.StatusForbidden {
		t.Fatalf("không quyền: %d %v", code, b)
	}
	if code, b := adjust(pointsManager, 200, "khách quen"); code != http.StatusOK || b["balance"] != float64(200) {
		t.Fatalf("tặng: %d %v", code, b)
	}
	if code, b := adjust(pointsManager, -201, "nhầm"); code != http.StatusConflict || b["error"] != "points_insufficient" || b["balance"] != float64(200) {
		t.Errorf("trừ quá: %d %v", code, b)
	}
	for name, c := range map[string]struct {
		points int
		reason string
		code   string
	}{
		"số 0": {0, "x", "invalid_input"}, "lý do trắng": {1, "  ", "invalid_input"},
		"thiếu lý do": {1, "", "bad_request"}, "quá trần": {100_001, "x", "bad_request"},
	} {
		if code, b := adjust(pointsManager, c.points, c.reason); code != http.StatusBadRequest || b["error"] != c.code {
			t.Errorf("%s: %d %v", name, code, b)
		}
	}
	expect(t, "khách không có", e.send(http.MethodPost, "/api/v1/customers/0197b0a0-0000-7000-8000-000000000001/points/adjust",
		pointsManager, `{"points":1,"reason":"x"}`), http.StatusNotFound, "not_found")

	if got := mustOK(t, "chi tiết", e.send(http.MethodGet, base, customerReader, ""), http.StatusOK); got["points"] != float64(200) {
		t.Errorf("chi tiết: points %v", got["points"])
	}
	page := mustOK(t, "danh sách", e.send(http.MethodGet, "/api/v1/customers", customerReader, ""), http.StatusOK)
	if items, _ := page["items"].([]any); len(items) != 1 || items[0].(map[string]any)["points"] != float64(200) { //nolint:forcetypeassert // test
		t.Errorf("danh sách: %v", page)
	}
	book := mustOK(t, "sổ điểm", e.send(http.MethodGet, base+"/point-entries", customerReader, ""), http.StatusOK)
	items, _ := book["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("sổ điểm: %v", book)
	}
	row := items[0].(map[string]any) //nolint:forcetypeassert // test
	if row["kind"] != "adjust" || row["points"] != float64(200) || row["shortfall"] != float64(0) ||
		row["balance"] != float64(200) || row["reason"] != "khách quen" || fmt.Sprint(row["actorName"]) == "" ||
		row["actorName"] == nil || row["orderId"] != nil {
		t.Errorf("dòng sổ: %v", row)
	}
	expect(t, "con trỏ hỏng", e.send(http.MethodGet, base+"/point-entries?cursor=xyz", customerReader, ""),
		http.StatusBadRequest, "invalid_input")
}

// Bấm Lưu hai lần (cùng Idempotency-Key): chỉ ghi một, trả cùng kết quả.
func TestAdjust_Idempotent(t *testing.T) {
	t.Parallel()
	e, id := newPointsEnv(t)
	for i := range 2 {
		rec := serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/customers/"+id+"/points/adjust", pointsManager,
			"tang-diem-mot-lan", `{"points":50,"reason":"khách quen"}`)
		if got := mustOK(t, "tặng", rec, http.StatusOK); got["balance"] != float64(50) {
			t.Fatalf("lần %d: %v", i+1, got)
		}
	}
	if n := e.count(`SELECT count(*) FROM promotion.point_entries`); n != 1 {
		t.Errorf("%d dòng sổ, mong 1", n)
	}
}

// Audit có điểm trước, sau, số tặng và lý do; SĐT, địa chỉ gõ trong lý do bị che ở audit và không vào log.
func TestAdjust_AuditNoPhone(t *testing.T) {
	t.Parallel()
	e, id := newPointsEnv(t)
	mustOK(t, "tặng", e.send(http.MethodPost, "/api/v1/customers/"+id+"/points/adjust", pointsManager,
		fmt.Sprintf(`{"points":30,"reason":"khách quen, gọi %s"}`, testkit.FakePhone)), http.StatusOK)
	const mine = `SELECT count(*) FROM identity.audit_logs WHERE action = 'customer.points_adjust' AND entity_id = $1`
	if n := e.count(mine+` AND before->>'balance' = '0' AND after->>'balance' = '30' AND after->>'points' = '30'
		AND after->>'reason' LIKE 'khách quen%'`, id); n != 1 {
		t.Errorf("%d dòng audit đủ số, mong 1", n)
	}
	if n := e.count(mine+` AND (before::text || after::text) LIKE '%' || $2 || '%'`, id, testkit.FakePhone); n != 0 {
		t.Error("audit còn SĐT")
	}
	if strings.Contains(e.logs.String(), testkit.FakePhone) {
		t.Error("log còn SĐT")
	}
}

// Dòng trừ lại theo đơn mang nguyên nhân nằm trong enum của hợp đồng; dòng khác không có trường cause.
func TestPointEntryOut_Cause(t *testing.T) {
	t.Parallel()
	for _, cause := range []string{
		promotion.PointsCauseReturned, promotion.PointsCauseCarrierReturn, promotion.PointsCauseCancelled,
		promotion.PointsCauseDeliveryReversed,
	} {
		out := pointEntryOut(promotion.PointEntry{Kind: promotion.PointsEarnReversal, Cause: cause}, nil, nil)
		if err := out.Validate(); err != nil || string(out.Cause.Value) != cause || !out.Cause.Set {
			t.Errorf("%s: %+v, %v", cause, out.Cause, err)
		}
	}
	if out := pointEntryOut(promotion.PointEntry{Kind: promotion.PointsEarn}, nil, nil); out.Cause.Set {
		t.Errorf("dòng cộng có cause: %+v", out.Cause)
	}
}

// Sổ điểm thuộc hồ sơ khách: chỉ có customer.read → 403. Không có order.read thì dòng theo đơn vẫn hiện nhưng không có
// orderId, orderCode; có order.read thì có đủ.
func TestCustomerPointEntries_Permissions(t *testing.T) {
	t.Parallel()
	e, id := newPointsEnv(t)
	const listOnly, orderReader = "chi-xem-danh-sach-khach@elimaz.test", "xem-don-va-khach@elimaz.test"
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, listOnly, "active"), []string{"customer.read", "order.read"}, "all", "")
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, orderReader, "active"), []string{"customer.detail", "order.read"}, "all", "")
	seed := reportseed.New(t, e.staff.Owner, e.tenant)
	orderID := seed.Order(reportseed.OrderSpec{
		Items:   []reportseed.Item{{Variant: seed.Variant(seed.Own(), "Đầm", "D-S"), Qty: 1, Price: 100000}},
		History: []reportseed.Step{{To: "new", At: time.Date(2026, 11, 20, 3, 0, 0, 0, time.UTC)}},
	})
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO promotion.point_entries (tenant_id, customer_id, order_id, kind, points)
		VALUES ($1, $2, $3, 'earn', 9)`, e.tenant, uuid.MustParse(id), orderID)

	path := "/api/v1/customers/" + id + "/point-entries"
	expect(t, "chỉ có customer.read", e.send(http.MethodGet, path, listOnly, ""), http.StatusForbidden, "forbidden")
	row := func(email string) map[string]any {
		t.Helper()
		items, _ := mustOK(t, email, e.send(http.MethodGet, path, email, ""), http.StatusOK)["items"].([]any)
		if len(items) != 1 {
			t.Fatalf("%s: %d dòng, mong 1", email, len(items))
		}
		m, _ := items[0].(map[string]any)
		if m["kind"] != "earn" || m["points"] != float64(9) {
			t.Errorf("%s: %v", email, m)
		}
		return m
	}
	if m := row(customerReader); m["orderId"] != nil || m["orderCode"] != nil {
		t.Errorf("không có order.read mà thấy đơn: %v", m)
	}
	if m := row(orderReader); m["orderId"] != orderID.String() || m["orderCode"] == nil {
		t.Errorf("có order.read mà thiếu đơn: %v", m)
	}
}
