package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/google/uuid"
)

const (
	stkApply   = "kk-apply@elimaz.test" // đọc, đếm, áp dụng ở mọi kho
	stkCountW1 = "kk-w1@elimaz.test"    // đọc, đếm chỉ ở kho w1; không áp dụng
)

func (e *invAPIEnv) grantStocktake() {
	e.t.Helper()
	e.staff.Grant(e.t, e.tenant, e.staff.User(e.t, e.tenant, stkApply, "active"),
		[]string{"inventory.read", "inventory.stocktake", "inventory.stocktake.apply"}, "all", "")
	e.staff.Grant(e.t, e.tenant, e.staff.User(e.t, e.tenant, stkCountW1, "active"),
		[]string{"inventory.read", "inventory.stocktake"}, "warehouse", e.w1.String())
}

func (e *invAPIEnv) startStk(email string, wh fmt.Stringer, key string) *httptest.ResponseRecorder {
	return e.do(http.MethodPost, "/api/v1/inventory/stocktakes", email, key, fmt.Sprintf(`{"warehouseId":%q}`, wh))
}

func (e *invAPIEnv) countStk(email, id string, v fmt.Stringer, body, key string) *httptest.ResponseRecorder {
	return e.do(http.MethodPut, "/api/v1/inventory/stocktakes/"+id+"/lines/"+v.String(), email, key, body)
}

// openW1 cấp quyền kiểm kho, tạo biến thể on_hand 5 ở w1 và mở phiên ở w1 (stkApply); trả biến thể, phiên, mã phiên.
func (e *invAPIEnv) openW1() (uuid.UUID, map[string]any, string) {
	e.t.Helper()
	e.grantStocktake()
	v := e.variant(e.w1, 5)
	s := mustOK(e.t, "startStocktake", e.startStk(stkApply, e.w1, "s1"), http.StatusCreated)
	return v, s, s["id"].(string) //nolint:forcetypeassert // test
}

func version(t *testing.T, m map[string]any) int {
	t.Helper()
	f, ok := m["version"].(float64)
	if !ok {
		t.Fatalf("thiếu version: %v", m)
	}
	return int(f)
}

// Luồng đủ qua API: mở, đếm, xem trước, áp dụng (thiếu so với phần giữ → shortages), audit; mở trùng kho → 409.
func TestStocktakeAPI_Flow(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	v, s, id := e.openW1()
	if s["status"] != "open" || s["warehouseId"] != e.w1.String() {
		t.Fatalf("phiên tạo sai: %v", s)
	}
	expect(t, "mở phiên thứ hai cùng kho", e.startStk(stkApply, e.w1, "s2"), http.StatusConflict, "stocktake_open")

	l := mustOK(t, "recordStocktakeCount", e.countStk(stkCountW1, id, v, `{"counted":7}`, "c1"), http.StatusOK)
	if l["expectedOnShelf"] != float64(5) || l["delta"] != float64(2) || l["version"] != float64(1) {
		t.Fatalf("dòng đếm: %v", l)
	}
	expect(t, "ghi lại không lineVersion", e.countStk(stkCountW1, id, v, `{"counted":4}`, "c2"), http.StatusConflict,
		"version_conflict")
	mustOK(t, "ghi lại", e.countStk(stkCountW1, id, v, `{"counted":4,"lineVersion":1}`, "c3"), http.StatusOK)
	expect(t, "số âm", e.countStk(stkCountW1, id, v, `{"counted":-1,"lineVersion":2}`, "c4"), http.StatusBadRequest, "bad_request")

	g := mustOK(t, "getStocktake", e.do(http.MethodGet, "/api/v1/inventory/stocktakes/"+id, stkCountW1, "", ""), http.StatusOK)
	lines := g["lines"].([]any)     //nolint:forcetypeassert // test
	gl := lines[0].(map[string]any) //nolint:forcetypeassert // test
	if len(lines) != 1 || gl["delta"] != float64(-1) || gl["availableAfter"] != float64(4) || gl["onHand"] != float64(5) {
		t.Fatalf("xem trước: %v", g)
	}
	expect(t, "người chỉ có inventory.stocktake áp dụng", e.do(http.MethodPost, "/api/v1/inventory/stocktakes/"+id+"/apply",
		stkCountW1, "a1", fmt.Sprintf(`{"version":%d}`, version(t, g))), http.StatusForbidden, "forbidden")
	r := mustOK(t, "applyStocktake", e.do(http.MethodPost, "/api/v1/inventory/stocktakes/"+id+"/apply", stkApply, "a2",
		fmt.Sprintf(`{"version":%d}`, version(t, g))), http.StatusOK)
	if r["adjusted"] != float64(1) || len(r["shortages"].([]any)) != 0 || e.onHand(v, e.w1) != 4 { //nolint:forcetypeassert // test
		t.Fatalf("áp dụng: %v, on_hand %d", r, e.onHand(v, e.w1))
	}
	if st := r["stocktake"].(map[string]any); st["status"] != "applied" { //nolint:forcetypeassert // test
		t.Fatalf("trạng thái sau áp dụng: %v", r)
	}
	expect(t, "hủy phiên đã áp dụng", e.do(http.MethodPost, "/api/v1/inventory/stocktakes/"+id+"/cancel", stkApply, "x1",
		fmt.Sprintf(`{"version":%d}`, version(t, g)+1)), http.StatusConflict, "stocktake_not_open")
	expect(t, "đếm trên phiên đã áp dụng", e.countStk(stkApply, id, v, `{"counted":1,"lineVersion":2}`, "c5"),
		http.StatusConflict, "stocktake_not_open")
	for _, a := range []string{"inventory.stocktake.start", "inventory.stocktake.count", "inventory.stocktake.apply"} {
		if n := e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM identity.audit_logs WHERE action = $1", a); n < 1 {
			t.Fatalf("thiếu audit %s", a)
		}
	}
	expect(t, "tenant B đọc phiên của A", e.do(http.MethodGet, "/api/v1/inventory/stocktakes/"+id, invOtherB, "", ""),
		http.StatusNotFound, "not_found")
}

// Quyền theo kho: người kho w1 không mở, đếm, hủy, đọc ở kho w2.
func TestStocktakeAPI_WarehouseScope(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	e.grantStocktake()
	v := e.variant(e.w2, 3)
	expect(t, "mở ở w2 bằng quyền w1", e.startStk(stkCountW1, e.w2, "s1"), http.StatusForbidden, "forbidden")
	s := mustOK(t, "startStocktake w2", e.startStk(stkApply, e.w2, "s2"), http.StatusCreated)
	id := s["id"].(string) //nolint:forcetypeassert // test
	expect(t, "đếm ở w2 bằng quyền w1", e.countStk(stkCountW1, id, v, `{"counted":1}`, "c1"), http.StatusForbidden, "forbidden")
	expect(t, "đọc ở w2 bằng quyền w1", e.do(http.MethodGet, "/api/v1/inventory/stocktakes/"+id, stkCountW1, "", ""),
		http.StatusForbidden, "forbidden")
	expect(t, "hủy ở w2 bằng quyền w1", e.do(http.MethodPost, "/api/v1/inventory/stocktakes/"+id+"/cancel", stkCountW1, "x1",
		fmt.Sprintf(`{"version":%d}`, version(t, s))), http.StatusForbidden, "forbidden")
	c := mustOK(t, "cancelStocktake", e.do(http.MethodPost, "/api/v1/inventory/stocktakes/"+id+"/cancel", stkApply, "x2",
		fmt.Sprintf(`{"version":%d}`, version(t, s))), http.StatusOK)
	if c["status"] != "cancelled" {
		t.Fatalf("hủy: %v", c)
	}
	mustOK(t, "mở lại sau hủy", e.startStk(stkApply, e.w2, "s3"), http.StatusCreated)
	expect(t, "phiên không có", e.do(http.MethodGet, "/api/v1/inventory/stocktakes/"+e.w1.String(), stkApply, "", ""),
		http.StatusNotFound, "not_found")
}

// Áp dụng hai lần song song với hai khóa khác nhau → một 200, một 409; sổ chỉ có dòng của một lần.
func TestStocktakeAPI_ApplyTwice(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	v, _, id := e.openW1()
	mustOK(t, "đếm", e.countStk(stkApply, id, v, `{"counted":3}`, "c1"), http.StatusOK)
	g := mustOK(t, "getStocktake", e.do(http.MethodGet, "/api/v1/inventory/stocktakes/"+id, stkApply, "", ""), http.StatusOK)
	oneWinsOneConflict(t, "stocktake_not_open", func(i int) *httptest.ResponseRecorder {
		return e.do(http.MethodPost, "/api/v1/inventory/stocktakes/"+id+"/apply", stkApply, fmt.Sprintf("a-%d", i),
			fmt.Sprintf(`{"version":%d}`, version(t, g)))
	})
	if n := e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM inventory.stock_ledger WHERE doc_id = $1", id); n != 1 {
		t.Fatalf("sổ: mong 1 dòng, có %d", n)
	}
	if e.onHand(v, e.w1) != 3 {
		t.Fatalf("on_hand %d, mong 3", e.onHand(v, e.w1))
	}
}

// oneWinsOneConflict gửi hai yêu cầu song song (do(0), do(1), hai khóa chống trùng khác nhau) → đúng một 200 và một 409
// với mã conflictCode.
func oneWinsOneConflict(t *testing.T, conflictCode string, do func(i int) *httptest.ResponseRecorder) {
	t.Helper()
	pair := make([]*httptest.ResponseRecorder, 2)
	var wg sync.WaitGroup
	for i := range pair {
		wg.Go(func() { pair[i] = do(i) })
	}
	wg.Wait()
	codes := map[int]int{pair[0].Code: 1}
	codes[pair[1].Code]++
	if codes[http.StatusOK] != 1 || codes[http.StatusConflict] != 1 {
		t.Fatalf("hai khóa: %d %s / %d %s", pair[0].Code, pair[0].Body.String(), pair[1].Code, pair[1].Body.String())
	}
	for _, rec := range pair {
		if rec.Code == http.StatusConflict && errCode(t, rec) != conflictCode {
			t.Fatalf("409 phải %s: %s", conflictCode, rec.Body.String())
		}
	}
}

// Task 695 (ca 1–5 của docs/yeu-cau/2026-12-16-kho-khach-may-chu.md): danh sách lần kiểm mới nhất trước, số gộp từ
// dòng đếm, không gồm phiên mở sổ, phiên chưa đếm ra 0, chỉ kho người gọi được xem, trang theo con trỏ.
func TestStocktakeAPI_List(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	e.grantStocktake()
	e.grantOpening()
	const onlyW2 = "kk-chi-w2@elimaz.test"
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, onlyW2, "active"), []string{"inventory.read"}, "warehouse", e.w2.String())
	// Ca 2: phiên mở sổ ở kho w2 (kho trống) không vào danh sách.
	mustOK(t, "mở sổ w2", e.createOpening(openAll, e.w2, "o1"), http.StatusCreated)

	// Ca 1: A ghi sổ (2 mã đếm: +2 và 0), B hủy, C đang mở chưa đếm (ca 3).
	v1, v2 := e.variant(e.w1, 5), e.variant(e.w1, 3)
	a := mustOK(t, "mở A", e.startStk(stkApply, e.w1, "a"), http.StatusCreated)
	aID := a["id"].(string) //nolint:forcetypeassert // test
	mustOK(t, "đếm v1", e.countStk(stkApply, aID, v1, `{"counted":7}`, "c1"), http.StatusOK)
	mustOK(t, "đếm v2", e.countStk(stkApply, aID, v2, `{"counted":3}`, "c2"), http.StatusOK)
	ga := mustOK(t, "đọc A", e.do(http.MethodGet, "/api/v1/inventory/stocktakes/"+aID, stkApply, "", ""), http.StatusOK)
	mustOK(t, "ghi sổ A", e.do(http.MethodPost, "/api/v1/inventory/stocktakes/"+aID+"/apply", stkApply, "ap",
		fmt.Sprintf(`{"version":%d}`, version(t, ga))), http.StatusOK)
	b := mustOK(t, "mở B", e.startStk(stkApply, e.w1, "b"), http.StatusCreated)
	mustOK(t, "hủy B", e.do(http.MethodPost, "/api/v1/inventory/stocktakes/"+b["id"].(string)+"/cancel", stkApply, "x", //nolint:forcetypeassert // test
		fmt.Sprintf(`{"version":%d}`, version(t, b))), http.StatusOK)
	c := mustOK(t, "mở C", e.startStk(stkCountW1, e.w1, "c"), http.StatusCreated)

	l := mustOK(t, "listStocktakes", e.do(http.MethodGet, "/api/v1/inventory/stocktakes", stkApply, "", ""), http.StatusOK)
	items := l["items"].([]any) //nolint:forcetypeassert // test
	if len(items) != 3 || l["nextCursor"] != nil {
		t.Fatalf("danh sách: %v", l)
	}
	got := make([]map[string]any, 0, 3)
	for _, it := range items {
		got = append(got, it.(map[string]any)) //nolint:forcetypeassert // test
	}
	if got[0]["id"] != c["id"] || got[1]["id"] != b["id"] || got[2]["id"] != aID {
		t.Fatalf("thứ tự mới nhất trước: %v", items)
	}
	if got[0]["status"] != "open" || got[0]["linesCounted"] != float64(0) || got[0]["unitsDelta"] != float64(0) ||
		got[0]["linesDiff"] != float64(0) || got[0]["appliedAt"] != nil {
		t.Fatalf("phiên chưa đếm: %v", got[0])
	}
	if got[1]["status"] != "cancelled" {
		t.Fatalf("phiên hủy: %v", got[1])
	}
	sa := got[2]
	by, _ := sa["startedBy"].(map[string]any)
	if sa["status"] != "applied" || sa["linesCounted"] != float64(2) || sa["unitsDelta"] != float64(2) ||
		sa["linesDiff"] != float64(1) || sa["appliedAt"] == nil || sa["warehouseId"] != e.w1.String() || by == nil || by["name"] == "" {
		t.Fatalf("phiên đã ghi sổ: %v", sa)
	}

	e.assertStkListScope(onlyW2)
	e.assertStkListPages(aID)
}

// assertStkListScope (ca 4): chỉ kho được xem; lọc kho không quyền 403; tenant khác rỗng.
func (e *invAPIEnv) assertStkListScope(onlyW2 string) {
	t := e.t
	t.Helper()
	// Ca 4: chỉ kho được xem. Người chỉ có quyền ở w1 thấy đúng 3 phiên của w1; lọc kho có quyền ra đúng kho đó.
	for _, q := range []struct{ who, path string }{
		{stkCountW1, "/api/v1/inventory/stocktakes"},
		{stkApply, "/api/v1/inventory/stocktakes?warehouseId=" + e.w1.String()},
	} {
		r := mustOK(t, "list w1 "+q.who, e.do(http.MethodGet, q.path, q.who, "", ""), http.StatusOK)
		its := r["items"].([]any) //nolint:forcetypeassert // test
		if len(its) != 3 {
			t.Fatalf("%s %s: mong 3 phiên w1, có %v", q.who, q.path, r)
		}
		for _, it := range its {
			if it.(map[string]any)["warehouseId"] != e.w1.String() { //nolint:forcetypeassert // test
				t.Fatalf("phiên ngoài w1: %v", it)
			}
		}
	}
	if r := mustOK(t, "lọc w2", e.do(http.MethodGet, "/api/v1/inventory/stocktakes?warehouseId="+e.w2.String(), stkApply, "", ""),
		http.StatusOK); len(r["items"].([]any)) != 0 { //nolint:forcetypeassert // test
		t.Fatalf("lọc w2 (chỉ có phiên mở sổ): %v", r)
	}
	w2 := mustOK(t, "list chỉ w2", e.do(http.MethodGet, "/api/v1/inventory/stocktakes", onlyW2, "", ""), http.StatusOK)
	if n := len(w2["items"].([]any)); n != 0 { //nolint:forcetypeassert // test
		t.Fatalf("người chỉ xem w2 thấy %d phiên của w1", n)
	}
	expect(t, "lọc w2 bằng quyền w1", e.do(http.MethodGet, "/api/v1/inventory/stocktakes?warehouseId="+e.w2.String(), stkCountW1, "", ""),
		http.StatusForbidden, "forbidden")
	if ob := mustOK(t, "tenant B", e.do(http.MethodGet, "/api/v1/inventory/stocktakes", invOtherB, "", ""), http.StatusOK); len(ob["items"].([]any)) != 0 { //nolint:forcetypeassert // test
		t.Fatalf("tenant B thấy phiên của A: %v", ob)
	}
}

// assertStkListPages (ca 5): 3 phiên, limit 2 → trang 1 có con trỏ, trang 2 còn phiên cũ nhất aID.
func (e *invAPIEnv) assertStkListPages(aID string) {
	t := e.t
	t.Helper()
	// Ca 5: trang theo con trỏ.
	p1 := mustOK(t, "trang 1", e.do(http.MethodGet, "/api/v1/inventory/stocktakes?limit=2", stkApply, "", ""), http.StatusOK)
	cur, _ := p1["nextCursor"].(string)
	if len(p1["items"].([]any)) != 2 || cur == "" { //nolint:forcetypeassert // test
		t.Fatalf("trang 1: %v", p1)
	}
	p2 := mustOK(t, "trang 2", e.do(http.MethodGet, "/api/v1/inventory/stocktakes?limit=2&cursor="+cur, stkApply, "", ""), http.StatusOK)
	if it := p2["items"].([]any); len(it) != 1 || it[0].(map[string]any)["id"] != aID || p2["nextCursor"] != nil { //nolint:forcetypeassert // test
		t.Fatalf("trang 2: %v", p2)
	}
}
