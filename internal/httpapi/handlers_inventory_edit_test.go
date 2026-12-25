package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
)

// Sửa, xóa phiếu đã ghi sổ qua API (plan docs/plan/ky-thuat/kho-hang-may-chu.md, KHO-5).

// posted tạo và ghi sổ một phiếu; trả (id, version sau khi ghi sổ).
func (e *invAPIEnv) posted(kind string, wh uuid.UUID, lines string) (string, int) {
	e.t.Helper()
	id, ver := e.draft(invManager, kind, wh, "", lines)
	mustOK(e.t, "postStockDocument", e.post(id, ver, invManager, "p-"+uuid.NewString()), http.StatusOK)
	return id, ver + 1
}

func (e *invAPIEnv) editPosted(id string, version int, email, note, lines string) *httptest.ResponseRecorder {
	return e.do(http.MethodPut, "/api/v1/inventory/documents/"+id+"/posted", email, "e-"+uuid.NewString(),
		fmt.Sprintf(`{"version":%d,"party":"supplier","note":%q,"lines":%s}`, version, note, lines))
}

func (e *invAPIEnv) deletePosted(id string, version int, email string) *httptest.ResponseRecorder {
	return e.do(http.MethodPost, "/api/v1/inventory/documents/"+id+"/delete", email, "x-"+uuid.NewString(),
		fmt.Sprintf(`{"version":%d}`, version))
}

// unitCost đọc giá dòng v của phiếu id; −1 khi dòng không có giá.
func (e *invAPIEnv) unitCost(id string, v uuid.UUID) int {
	e.t.Helper()
	return e.staff.CountIn(e.t, e.tenant, `SELECT coalesce(unit_cost, -1)::int FROM inventory.stock_document_lines
		WHERE document_id = $1 AND variant_id = $2`, id, v)
}

func TestEditPostedAPI(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	a, b := e.variant(e.w1, 0), e.variant(e.w1, 0)
	const note = "Ghi chú kín của phiếu"
	id, ver := e.posted("import", e.w1, fmt.Sprintf(
		`[{"variantId":%q,"quantity":10,"unitCost":123457},{"variantId":%q,"quantity":10,"unitCost":123457}]`, a, b))

	// Không gửi unitCost: giữ giá; null: bỏ giá.
	d := mustOK(t, "sửa", e.editPosted(id, ver, invManager, note, fmt.Sprintf(
		`[{"variantId":%q,"quantity":12},{"variantId":%q,"quantity":10,"unitCost":null}]`, a, b)), http.StatusOK)
	if d["version"] != float64(ver+1) || d["party"] != "supplier" || d["note"] != note || d["status"] != "posted" {
		t.Errorf("phiếu sau khi sửa: %v", d)
	}
	if e.onHand(a, e.w1) != 12 || e.unitCost(id, a) != 123457 || e.unitCost(id, b) != -1 {
		t.Errorf("tồn %d, giá a %d, giá b %d", e.onHand(a, e.w1), e.unitCost(id, a), e.unitCost(id, b))
	}
	ver++

	keep := fmt.Sprintf(`[{"variantId":%q,"quantity":11}]`, a)
	expect(t, "version cũ", e.editPosted(id, ver-1, invManager, "", keep), http.StatusConflict, "version_conflict")
	expect(t, "không dòng", e.editPosted(id, ver, invManager, "", "[]"), http.StatusBadRequest, "bad_request")
	expect(t, "thiếu quyền ghi sổ", e.editPosted(id, ver, invCreator, "", keep), http.StatusForbidden, "forbidden")
	expect(t, "thiếu quyền ghi sổ, xóa", e.deletePosted(id, ver, invCreator), http.StatusForbidden, "forbidden")
	expect(t, "tenant khác", e.editPosted(id, ver, invOtherB, "", keep), http.StatusNotFound, "not_found")
	expect(t, "tenant khác, xóa", e.deletePosted(id, ver, invOtherB), http.StatusNotFound, "not_found")
	far, farVer := e.posted("import", e.w2, keep)
	expect(t, "kho khác", e.editPosted(far, farVer, invPostW1, "", keep), http.StatusForbidden, "forbidden")
	expect(t, "kho khác, xóa", e.deletePosted(far, farVer, invPostW1), http.StatusForbidden, "forbidden")
	draft, draftVer := e.draft(invManager, "import", e.w1, "", keep)
	expect(t, "phiếu nháp", e.editPosted(draft, draftVer, invManager, "", keep), http.StatusConflict, "document_not_editable")

	// Thiếu catalog.cost.read: sửa được, giá giữ nguyên, không thấy giá ở phản hồi.
	rec := e.editPosted(id, ver, invPostW1, note, keep)
	if body := rec.Body.String(); rec.Code != http.StatusOK || strings.Contains(body, "unitCost") || strings.Contains(body, "123457") {
		t.Errorf("người thiếu quyền xem giá nhận %d %s", rec.Code, body)
	}
	if got := e.unitCost(id, a); got != 123457 {
		t.Errorf("giá sau khi người thiếu quyền sửa: %d", got)
	}
	ver++

	// Thiếu hàng: thân lỗi có mã và số còn bán được, không có giá.
	e.posted("export", e.w1, fmt.Sprintf(`[{"variantId":%q,"quantity":9}]`, a))
	rec = e.editPosted(id, ver, invPostW1, note, fmt.Sprintf(`[{"variantId":%q,"quantity":5}]`, a))
	if body := rec.Body.String(); strings.Contains(body, "123457") {
		t.Errorf("lỗi lộ giá: %s", body)
	}
	if body := mustOK(t, "thiếu hàng", rec, http.StatusConflict); body["error"] != "insufficient_stock" ||
		body["variantId"] != a.String() || body["available"] != float64(2) {
		t.Errorf("thân lỗi thiếu hàng: %v", body)
	}
	if body := mustOK(t, "xóa khi đã xuất", e.deletePosted(id, ver, invManager), http.StatusConflict); body["error"] != "insufficient_stock" {
		t.Errorf("thân lỗi xóa khi đã xuất: %v", body)
	}

	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'inventory.document.edit' AND entity_id = $1`, id); n != 2 {
		t.Errorf("audit sửa phiếu: %d dòng, mong 2", n)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs
		WHERE coalesce(before::text, '') || coalesce(after::text, '') LIKE ANY (ARRAY['%123457%', '%' || $1 || '%'])`, note); n != 0 {
		t.Errorf("audit lộ giá hay ghi chú: %d dòng", n)
	}
	if logs := e.logs.text(); strings.Contains(logs, "123457") || strings.Contains(logs, note) {
		t.Error("log lộ giá hay ghi chú")
	}
}

// Xóa → 204, tồn trở lại; phiếu không còn ở danh sách, mở lại → 404, xóa hay sửa lần nữa → 409. Gửi lại cùng khóa chống
// trùng không xóa hai lần.
func TestDeletePostedAPI(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	v := e.variant(e.w1, 5)
	lines := fmt.Sprintf(`[{"variantId":%q,"quantity":10,"unitCost":100000}]`, v)
	id, ver := e.posted("import", e.w1, lines)
	path := "/api/v1/inventory/documents/" + id
	for range 2 {
		rec := e.do(http.MethodPost, path+"/delete", invPostW1, "xoa-1", fmt.Sprintf(`{"version":%d}`, ver))
		if rec.Code != http.StatusNoContent || rec.Body.Len() != 0 {
			t.Fatalf("xóa: %d %s", rec.Code, rec.Body.String())
		}
	}
	if got := e.onHand(v, e.w1); got != 5 {
		t.Errorf("tồn sau khi xóa: %d, mong 5", got)
	}
	expect(t, "mở lại", e.do(http.MethodGet, path, invManager, "", ""), http.StatusNotFound, "not_found")
	expect(t, "mở phiếu ở danh sách gộp", e.do(http.MethodGet, "/api/v1/inventory/moves/doc:"+id, invManager, "", ""), http.StatusNotFound, "not_found")
	if body := e.do(http.MethodGet, "/api/v1/inventory/documents", invManager, "", "").Body.String(); strings.Contains(body, id) {
		t.Errorf("danh sách phiếu còn phiếu đã xóa: %s", body)
	}
	if _, body := e.moves(invManager, ""); strings.Contains(fmt.Sprint(body), id) {
		t.Errorf("danh sách gộp còn phiếu đã xóa: %v", body)
	}
	expect(t, "xóa lần nữa", e.deletePosted(id, ver+1, invManager), http.StatusConflict, "document_not_editable")
	expect(t, "sửa phiếu đã xóa", e.editPosted(id, ver+1, invManager, "", lines), http.StatusConflict, "document_not_editable")
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'inventory.document.delete' AND entity_id = $1`, id); n != 1 {
		t.Errorf("audit xóa phiếu: %d dòng, mong 1", n)
	}
}
