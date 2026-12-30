package httpapi

import (
	"bytes"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/xuri/excelize/v2"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/files"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit/shiptest"
)

const statementCSV = "ma_van_don,tien_cod,phi_van_chuyen,phi_khac,thuc_nhan\n" +
	"FK0001,630.000,32.000,0,598.000\nFK0002,0,25.000,0,-25.000\nNHANH9999,450000,30000,0,420000\n"

// shopAccount dựng cửa hàng shiptest trong tenant của e và trả tài khoản hãng giả của người bán ELIMAZ.
func (e *m3Env) shopAccount() uuid.UUID {
	e.t.Helper()
	var account uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		account = shiptest.NewShop(e.t, tx, e.tenant).Account
		return nil
	})
	return account
}

// uploadStatement tải body lên tenant của e (mục đích cod_statement) như kế toán và trả mã tệp.
func (e *m3Env) uploadStatement(name string, body []byte) uuid.UUID {
	e.t.Helper()
	return uploadCSV(e.t, e.staff.App, e.files, e.tenant, name, body)
}

// uploadCSV tải body (text/csv, mục đích cod_statement) lên tenant qua kho tệp store và trả mã tệp đã tải xong.
func uploadCSV(t *testing.T, app *db.DB, store *files.MemStore, tenant uuid.UUID, name string, body []byte) uuid.UUID {
	t.Helper()
	var f files.File
	if err := tenancy.WithTenant(t.Context(), app, tenant, func(tx pgx.Tx) error {
		var err error
		f, _, err = files.CreateUpload(t.Context(), tx, store, files.UploadInput{
			TenantID: tenant, Purpose: cash.StatementPurposeKey, FileName: name, ContentType: "text/csv",
			SizeBytes: int64(len(body)),
		}, uuid.Nil)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatalf("CreateUpload: %v", err)
	}
	if err := store.Put(t.Context(), files.BucketTmp, files.TmpKey(tenant, f.ID), bytes.NewReader(body),
		int64(len(body)), "text/csv"); err != nil {
		t.Fatal(err)
	}
	if _, err := files.CompleteUpload(t.Context(), app, store, queue.NewQueue(), tenant, f.ID); err != nil {
		t.Fatalf("CompleteUpload: %v", err)
	}
	return f.ID
}

func importBody(account, file uuid.UUID, format string) string {
	if format != "" {
		return fmt.Sprintf(`{"carrierAccountId":%q,"fileId":%q,"format":%q}`, account, file, format)
	}
	return fmt.Sprintf(`{"carrierAccountId":%q,"fileId":%q}`, account, file)
}

// Bảng kê COD qua HTTP (Task M3-31, TI04): kế toán nhập → 202 imported kèm người nhập, audit cash.statement.import;
// cùng nội dung tải lên lại (tên khác) → 409 statement_duplicate kèm statementId của bảng kê cũ; tài khoản lạ → 404;
// định dạng lạ → 422 invalid_input; tệp chưa tải xong → 409 file_not_ready; Kho (không có cash.statements.import) →
// 403. Sau khi lệnh đọc tệp chạy: GET → parsed, 3 dòng, tổng pending; trang 2 dòng có nextCursor, con trỏ sai → 400;
// bảng kê lạ → 404; danh sách mới nhất trước.
func TestCodStatementsAPI(t *testing.T) {
	t.Parallel()
	e := newM3Env(t)
	account := e.shopAccount()
	file := e.uploadStatement("bang-ke.csv", []byte(statementCSV))
	code, got := e.send(http.MethodPost, "/api/v1/cod-statements", m3Accounter, importBody(account, file, ""))
	imported, _ := got["importedBy"].(map[string]any)
	if code != http.StatusAccepted || got["status"] != "imported" || got["format"] != "elimaz_v1" ||
		got["carrierKey"] != shiptest.CarrierKey || got["carrierAccountName"] != "Hãng giả" || imported["id"] == nil {
		t.Fatalf("nhập: %d %v", code, got)
	}
	id, _ := got["id"].(string)
	var audits int64
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT count(*) FROM identity.audit_logs WHERE action = 'cash.statement.import'
			AND entity_id = $1`, id).Scan(&audits)
	})
	if audits != 1 {
		t.Errorf("%d dòng audit", audits)
	}

	again := e.uploadStatement("doi-ten.csv", []byte(statementCSV))
	if code, b := e.send(http.MethodPost, "/api/v1/cod-statements", m3Accounter, importBody(account, again, "")); code != http.StatusConflict ||
		b["error"] != "statement_duplicate" || b["statementId"] != id {
		t.Errorf("nhập lại: %d %v", code, b)
	}
	checkImportRefusals(t, e, account)
	checkStatementRead(t, e, id)
}

// checkImportRefusals: tài khoản lạ, định dạng lạ, tệp chưa tải xong, tệp không có, người không có quyền nhập.
func checkImportRefusals(t *testing.T, e *m3Env, account uuid.UUID) {
	t.Helper()
	other := e.uploadStatement("khac.csv", []byte("ma_van_don,tien_cod,phi_van_chuyen,thuc_nhan\nFK9,1,0,1\n"))
	var pending files.File
	if err := tenancy.WithTenant(t.Context(), e.staff.App, e.tenant, func(tx pgx.Tx) error {
		var err error
		pending, _, err = files.CreateUpload(t.Context(), tx, e.files, files.UploadInput{
			TenantID: e.tenant, Purpose: cash.StatementPurposeKey, FileName: "cho.csv", ContentType: "text/csv", SizeBytes: 5,
		}, uuid.Nil)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name, email, body, code string
		status                  int
	}{
		{"tài khoản lạ", m3Accounter, importBody(uuid.New(), other, ""), "not_found", http.StatusNotFound},
		{"định dạng lạ", m3Accounter, importBody(account, other, "khong_co"), "invalid_input", http.StatusUnprocessableEntity},
		{"tệp chưa tải xong", m3Accounter, importBody(account, pending.ID, ""), "file_not_ready", http.StatusConflict},
		{"tệp không có", m3Accounter, importBody(account, uuid.New(), ""), "not_found", http.StatusNotFound},
		{"Kho", m3Warehouse, importBody(account, other, ""), "forbidden", http.StatusForbidden},
	} {
		if code, b := e.send(http.MethodPost, "/api/v1/cod-statements", c.email, c.body); code != c.status || b["error"] != c.code {
			t.Errorf("%s: %d %v, mong %d %s", c.name, code, b, c.status, c.code)
		}
	}
}

// checkStatementRead chạy lệnh đọc tệp rồi đọc bảng kê id (3 dòng) và danh sách qua HTTP.
func checkStatementRead(t *testing.T, e *m3Env, id string) {
	t.Helper()
	wk := queue.NewWorker(e.staff.App, nil, queue.WorkerOptions{
		WorkerID: "w-" + uuid.NewString(), Poll: 50 * time.Millisecond,
		Commands: commands.NewRunner(e.staff.App, e.cash.CommandHandlers()),
	})
	e.staff.DrainJobs(t, wk)
	code, got := e.send(http.MethodGet, "/api/v1/cod-statements/"+id+"?limit=2", m3Accounter, "")
	head, _ := got["statement"].(map[string]any)
	lines, _ := got["lines"].([]any)
	totals, _ := got["totals"].([]any)
	if code != http.StatusOK || head["status"] != "parsed" || head["lineCount"] != float64(3) || len(lines) != 2 ||
		got["nextCursor"] != "3" || len(totals) != 1 {
		t.Fatalf("đọc bảng kê: %d %v", code, got)
	}
	first, _ := lines[0].(map[string]any)
	total, _ := totals[0].(map[string]any)
	if first["trackingCode"] != "FK0001" || first["codAmount"] != float64(630000) || first["netAmount"] != float64(598000) ||
		first["matchStatus"] != "pending" || first["orderId"] != nil || first["orderCode"] != nil ||
		total["count"] != float64(3) || total["codAmount"] != float64(1080000) || total["feeAmount"] != float64(87000) ||
		total["shortAmount"] != float64(0) || head["carrierAccountName"] != "Hãng giả" {
		t.Errorf("dòng đầu %v, tổng %v", first, total)
	}
	if code, got := e.send(http.MethodGet, "/api/v1/cod-statements/"+id+"?limit=2&cursor=3", m3Accounter, ""); code != http.StatusOK {
		t.Errorf("trang 2: %d %v", code, got)
	} else if ls, _ := got["lines"].([]any); len(ls) != 1 || got["nextCursor"] != nil {
		t.Errorf("trang 2: %v", got)
	}
	if code, b := e.send(http.MethodGet, "/api/v1/cod-statements/"+id+"?cursor=x", m3Accounter, ""); code != http.StatusBadRequest || b["error"] != "invalid_input" {
		t.Errorf("con trỏ sai: %d %v", code, b)
	}
	if code, b := e.send(http.MethodGet, "/api/v1/cod-statements/"+uuid.NewString(), m3Accounter, ""); code != http.StatusNotFound || b["error"] != "not_found" {
		t.Errorf("bảng kê lạ: %d %v", code, b)
	}
	code, got = e.send(http.MethodGet, "/api/v1/cod-statements?status=parsed", m3Manager, "")
	items, _ := got["items"].([]any)
	if code != http.StatusOK || len(items) != 1 || items[0].(map[string]any)["id"] != id { //nolint:forcetypeassert // test
		t.Errorf("danh sách: %d %v", code, got)
	}
	if code, b := e.send(http.MethodGet, "/api/v1/cod-statements?cursor=x", m3Manager, ""); code != http.StatusBadRequest || b["error"] != "invalid_input" {
		t.Errorf("con trỏ danh sách sai: %d %v", code, b)
	}
}

// Chốt bảng kê, lệch đối soát, quá hạn qua HTTP (Task M3-32, TI07): bảng kê sau khi đọc tệp tự khớp (tenant chưa có vận
// đơn: mọi dòng external) → matched; chốt sai version → 409 statement_changed; Kho → 403; bảng kê lạ → 404; đúng
// version → 200 confirmed kèm người chốt, cảnh báo rỗng, audit cash.statement.confirm; chốt lại cùng version → 409.
// Lệch đối soát có 3 dòng ngoài hệ thống (trang 2 mục có nextCursor); quá hạn rỗng; con trỏ sai → 400.
func TestCodStatementConfirmAPI(t *testing.T) {
	t.Parallel()
	e := newM3Env(t)
	// DS-4: bảng kê phải có ít nhất một dòng khớp vận đơn mới chốt được → thêm vận đơn FK0009 đã giao, COD 100.000.
	shop, user := e.newCodShop()
	account := shop.Account
	sid := e.codShipment(shop, user, 100000, []string{"picked_up", "delivered"})
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE fulfillment.shipments SET tracking_code = 'FK0009', carrier_account_id = $2,
			carrier_key = $3, status = 'delivered', partial = false, delivered_at = now() WHERE id = $1`,
			sid, account, shiptest.CarrierKey)
		return err //nolint:wrapcheck // test
	})
	wk := queue.NewWorker(e.staff.App, e.events.JobHandlers(), queue.WorkerOptions{
		WorkerID: "w-" + uuid.NewString(), Commands: commands.NewRunner(e.staff.App, e.cash.CommandHandlers()),
	})
	checkConfirmNothingToPost(t, e, wk, account)
	code, got := e.send(http.MethodPost, "/api/v1/cod-statements", m3Accounter,
		importBody(account, e.uploadStatement("bk.csv", []byte(statementCSV+"FK0009,100000,10000,0,90000\n")), ""))
	if code != http.StatusAccepted {
		t.Fatalf("nhập: %d %v", code, got)
	}
	id, _ := got["id"].(string)
	e.staff.DrainJobs(t, wk)
	_, got = e.send(http.MethodGet, "/api/v1/cod-statements/"+id, m3Accounter, "")
	head, _ := got["statement"].(map[string]any)
	version, _ := head["version"].(float64)
	if head["status"] != "matched" {
		t.Fatalf("sau khi đọc tệp: %v, mong matched", head)
	}
	confirm := "/api/v1/cod-statements/" + id + "/confirm"
	for _, c := range []struct {
		name, email, path, body, code string
		status                        int
	}{
		{"sai version", m3Accounter, confirm, fmt.Sprintf(`{"version":%d}`, int64(version)-1), "statement_changed", http.StatusConflict},
		{"Kho", m3Warehouse, confirm, fmt.Sprintf(`{"version":%d}`, int64(version)), "forbidden", http.StatusForbidden},
		{"bảng kê lạ", m3Accounter, "/api/v1/cod-statements/" + uuid.NewString() + "/confirm", `{"version":1}`, "not_found", http.StatusNotFound},
	} {
		if code, b := e.send(http.MethodPost, c.path, c.email, c.body); code != c.status || b["error"] != c.code {
			t.Errorf("%s: %d %v, mong %d %s", c.name, code, b, c.status, c.code)
		}
	}
	code, got = e.send(http.MethodPost, confirm, m3Accounter, fmt.Sprintf(`{"version":%d}`, int64(version)))
	st, _ := got["statement"].(map[string]any)
	warnings, ok := got["warnings"].([]any)
	if code != http.StatusOK || st["status"] != "confirmed" || st["confirmedBy"] == nil || !ok || len(warnings) != 0 {
		t.Fatalf("chốt: %d %v", code, got)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'cash.statement.confirm'
		AND entity_id = $1`, id); n != 1 {
		t.Errorf("%d dòng audit chốt", n)
	}
	if code, b := e.send(http.MethodPost, confirm, m3Accounter, fmt.Sprintf(`{"version":%d}`, int64(version))); code != http.StatusConflict ||
		b["error"] != "statement_changed" {
		t.Errorf("chốt lại: %d %v", code, b)
	}
	e.staff.DrainJobs(t, wk)
	checkCodLists(t, e, id)
}

// checkConfirmNothingToPost (DS-4): bảng kê toàn dòng ngoài hệ thống → chốt 409 statement_nothing_to_post, bảng kê vẫn
// matched, không audit chốt; sai version vẫn là statement_changed.
func checkConfirmNothingToPost(t *testing.T, e *m3Env, wk *queue.Worker, account uuid.UUID) {
	t.Helper()
	code, got := e.send(http.MethodPost, "/api/v1/cod-statements", m3Accounter,
		importBody(account, e.uploadStatement("ngoai.csv", []byte(statementCSV)), ""))
	if code != http.StatusAccepted {
		t.Fatalf("nhập bảng kê toàn dòng ngoài hệ thống: %d %v", code, got)
	}
	id, _ := got["id"].(string)
	e.staff.DrainJobs(t, wk)
	path := "/api/v1/cod-statements/" + id
	_, got = e.send(http.MethodGet, path, m3Accounter, "")
	head, _ := got["statement"].(map[string]any)
	version, _ := head["version"].(float64)
	if head["status"] != "matched" {
		t.Fatalf("bảng kê toàn dòng ngoài hệ thống: %v, mong matched", head)
	}
	if code, b := e.send(http.MethodPost, path+"/confirm", m3Accounter, fmt.Sprintf(`{"version":%d}`, int64(version)-1)); code != http.StatusConflict || b["error"] != "statement_changed" {
		t.Errorf("sai version: %d %v", code, b)
	}
	if code, b := e.send(http.MethodPost, path+"/confirm", m3Accounter, fmt.Sprintf(`{"version":%d}`, int64(version))); code != http.StatusConflict || b["error"] != "statement_nothing_to_post" {
		t.Errorf("chốt bảng kê không ghi được dòng nào: %d %v", code, b)
	}
	_, got = e.send(http.MethodGet, path, m3Accounter, "")
	if after, _ := got["statement"].(map[string]any); after["status"] != "matched" || after["version"] != version || after["confirmedBy"] != nil {
		t.Errorf("bảng kê bị đổi sau khi từ chối: %v", after)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'cash.statement.confirm'
		AND entity_id = $1`, id); n != 0 {
		t.Errorf("%d dòng audit chốt cho bảng kê bị từ chối", n)
	}
}

// checkCodLists: lệch đối soát có 3 dòng ngoài hệ thống của bảng kê id (trang 2 mục, con trỏ), quá hạn rỗng, con trỏ
// sai → 400.
func checkCodLists(t *testing.T, e *m3Env, id string) {
	t.Helper()
	code, got := e.send(http.MethodGet, "/api/v1/cod/discrepancies?limit=2", m3Accounter, "")
	items, _ := got["items"].([]any)
	if code != http.StatusOK || len(items) != 2 || got["nextCursor"] == nil {
		t.Fatalf("lệch đối soát: %d %v", code, got)
	}
	first, _ := items[0].(map[string]any)
	if first["kind"] != "statement_line" || first["matchStatus"] != "external" || first["statementId"] != id ||
		first["lineNo"] != float64(4) || first["trackingCode"] != "NHANH9999" || first["shipmentId"] != nil ||
		first["carrierKey"] != shiptest.CarrierKey || first["orderId"] != nil {
		t.Errorf("mục đầu: %v", first)
	}
	checkCodDiscrepancySummary(t, got)
	cur, _ := got["nextCursor"].(string)
	if code, got := e.send(http.MethodGet, "/api/v1/cod/discrepancies?limit=2&cursor="+cur, m3Accounter, ""); code != http.StatusOK {
		t.Errorf("trang 2: %d %v", code, got)
	} else if ls, _ := got["items"].([]any); len(ls) != 1 || got["nextCursor"] != nil || got["summary"] != nil {
		t.Errorf("trang 2 (không tổng): %v", got)
	}
	checkCodDiscrepancyFilters(t, e)
	checkCodOverdue(t, e)
	for _, path := range []string{"/api/v1/cod/discrepancies?cursor=x", "/api/v1/cod/overdue?cursor=x"} {
		if code, b := e.send(http.MethodGet, path, m3Accounter, ""); code != http.StatusBadRequest || b["error"] != "invalid_input" {
			t.Errorf("%s: %d %v", path, code, b)
		}
	}
}

// checkCodDiscrepancySummary: tổng chỉ ở trang đầu; ba dòng ngoài hệ thống của một hãng, không tiền (Task 636).
func checkCodDiscrepancySummary(t *testing.T, got map[string]any) {
	t.Helper()
	sum, _ := got["summary"].([]any)
	if len(sum) != 1 {
		t.Fatalf("tổng lệch đối soát: %v", got["summary"])
	}
	if r, _ := sum[0].(map[string]any); r["kind"] != "statement_line" || r["carrierKey"] != shiptest.CarrierKey ||
		r["items"] != float64(3) || r["shortAmount"] != float64(0) || r["overAmount"] != float64(0) {
		t.Errorf("dòng tổng: %v", sum[0])
	}
}

// checkCodDiscrepancyFilters: lọc loại, hãng nằm trong câu SQL (Task 636); loại sai → 400.
func checkCodDiscrepancyFilters(t *testing.T, e *m3Env) {
	t.Helper()
	for _, c := range []struct {
		query string
		items int
	}{
		{"kind=statement_line", 3},
		{"kind=open_remainder", 0},
		{"carrierKey=" + shiptest.CarrierKey, 3},
		{"carrierKey=khong_co", 0},
		{"kind=statement_line&carrierKey=khong_co", 0},
	} {
		code, got := e.send(http.MethodGet, "/api/v1/cod/discrepancies?"+c.query+"&limit=50", m3Accounter, "")
		if ls, _ := got["items"].([]any); code != http.StatusOK || len(ls) != c.items {
			t.Errorf("lọc %s: %d, %d mục, mong %d", c.query, code, len(ls), c.items)
		}
	}
	if code, b := e.send(http.MethodGet, "/api/v1/cod/discrepancies?kind=bogus", m3Accounter, ""); code != http.StatusBadRequest {
		t.Errorf("loại sai: %d %v", code, b)
	}
}

// checkCodOverdue: quá hạn rỗng; tổng ở trang đầu là mảng rỗng (không phải thiếu khóa) (Task 636).
func checkCodOverdue(t *testing.T, e *m3Env) {
	t.Helper()
	if code, got := e.send(http.MethodGet, "/api/v1/cod/overdue", m3Manager, ""); code != http.StatusOK {
		t.Errorf("quá hạn: %d %v", code, got)
	} else if ls, ok := got["items"].([]any); !ok || len(ls) != 0 {
		t.Errorf("quá hạn: %v", got)
	} else if sm, ok := got["summary"].([]any); !ok || len(sm) != 0 {
		t.Errorf("tổng quá hạn rỗng phải là mảng rỗng ở trang đầu: %v", got["summary"])
	}
}

// Tải tệp mẫu bảng kê qua HTTP (DS-2): người có cash.statements.import (kế toán của bộ thử) → 200, kiểu .xlsx, tên tệp
// mau-doi-soat-cod.xlsx, thân là tệp .xlsx mở được; Kho và Quản lý (không có
// cash.statements.import, dù Quản lý đọc được sổ COD) → 403.
func TestTemplate_PermissionRequired(t *testing.T) {
	t.Parallel()
	e := newM3Env(t)
	const path = "/api/v1/cod-statements/template"
	rec := serveAs(e.srv, e.keys, http.MethodGet, path, m3Accounter, "", "")
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != countXlsx {
		t.Fatalf("kế toán tải mẫu: %d %s", rec.Code, rec.Header().Get("Content-Type"))
	}
	if cd := rec.Header().Get("Content-Disposition"); cd != `attachment; filename="mau-doi-soat-cod.xlsx"` {
		t.Errorf("Content-Disposition %q", cd)
	}
	if _, err := excelize.OpenReader(bytes.NewReader(rec.Body.Bytes())); err != nil {
		t.Errorf("tệp mẫu không mở được: %v", err)
	}
	for _, email := range []string{m3Warehouse, m3Manager} {
		if code, b := e.send(http.MethodGet, path, email, ""); code != http.StatusForbidden || b["error"] != "forbidden" {
			t.Errorf("%s tải mẫu: %d %v, mong 403", email, code, b)
		}
	}
}
