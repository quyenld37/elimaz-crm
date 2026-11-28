package httpapi

import (
	"bytes"
	"fmt"
	"net/http"
	"regexp"
	"testing"

	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"

	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/files"
)

// Bảng tính đơn dự phòng qua API (kế hoạch M7, Task 268 = M7-23): tải mẫu (200, tệp .xlsx, tên theo ngày), tạo bản
// nhập (202 queued), cùng tệp lần hai (409 import_exists kèm existingId, thân chỉ ba trường), đọc kết quả, tenant khác
// 404, tệp sai tiêu đề 400.

const (
	fbOwner  = "chu-du-phong@elimaz.test"
	fbOtherB = "du-phong-b@elimaz.test"
)

func newFallbackAPIEnv(t *testing.T) (*invAPIEnv, *files.MemStore) {
	t.Helper()
	e := newInvAPIEnv(t)
	order.RegisterFallbackPurpose()
	store := e.withFiles()
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, fbOwner, "active"), []string{"order.fallback.import"}, "all", "")
	var b uuid.UUID
	if err := e.staff.Owner.Pool.QueryRow(t.Context(), `SELECT tenant_id FROM platform.tenant_routes
		WHERE kind = 'staff_email' AND external_key = $1`, invOtherB).Scan(&b); err != nil {
		t.Fatal(err)
	}
	e.staff.Grant(t, b, e.staff.User(t, b, fbOtherB, "active"), []string{"order.fallback.import"}, "all", "")
	return e, store
}

// uploadFallback tải tệp có tiêu đề header và một dòng row như nhân viên; trả mã tệp.
func uploadFallback(e *invAPIEnv, store *files.MemStore, header []string, row []string) uuid.UUID {
	e.t.Helper()
	f := excelize.NewFile()
	head, cells := make([]any, len(header)), make([]any, len(row))
	for i, h := range header {
		head[i] = h
	}
	for i, c := range row {
		cells[i] = c
	}
	_ = f.SetSheetRow("Sheet1", "A1", &head)
	_ = f.SetSheetRow("Sheet1", "A2", &cells)
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		e.t.Fatal(err)
	}
	_ = f.Close()
	return e.uploadXlsx(store, order.FallbackImportPurposeKey, "du-phong.xlsx", buf.Bytes())
}

func TestFallbackAPI_TemplateImportAndConflict(t *testing.T) {
	t.Parallel()
	e, store := newFallbackAPIEnv(t)

	rec := e.do(http.MethodGet, "/api/v1/order-fallback/template", fbOwner, "", "")
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != countXlsx {
		t.Fatalf("mẫu: %d %s", rec.Code, rec.Header().Get("Content-Type"))
	}
	if cd := rec.Header().Get("Content-Disposition"); !regexp.MustCompile(`^attachment; filename="don-du-phong-\d{8}\.xlsx"$`).MatchString(cd) {
		t.Errorf("Content-Disposition %q", cd)
	}
	if _, err := excelize.OpenReader(bytes.NewReader(rec.Body.Bytes())); err != nil {
		t.Errorf("mẫu không mở được: %v", err)
	}

	id := uploadFallback(e, store, order.FallbackOrderHeader(), []string{
		"DP-1", "", "manual", "", "Chị A", "0901234567",
		"1 Phố Thử", "", "", "", "QK01-1", "1",
	})
	body := fmt.Sprintf(`{"fileId":%q}`, id)
	rec = e.do(http.MethodPost, "/api/v1/order-fallback/imports", fbOwner, uuid.NewString(), body)
	got := decodeJSON(t, rec)
	impID, _ := got["id"].(string)
	if rec.Code != http.StatusAccepted || got["status"] != "queued" || impID == "" || got["ordersInFile"] != float64(0) {
		t.Fatalf("tạo bản nhập: %v", got)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM platform.jobs WHERE kind = 'order.fallback_import'`); n != 1 {
		t.Errorf("mong 1 lệnh order.fallback_import, có %d", n)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs
		WHERE action = 'order.fallback_import.create' AND entity_id = $1`, impID); n != 1 {
		t.Errorf("mong 1 audit tạo bản nhập, có %d", n)
	}

	rec = e.do(http.MethodPost, "/api/v1/order-fallback/imports", fbOwner, uuid.NewString(), body)
	b := decodeJSON(t, rec)
	if rec.Code != http.StatusConflict || b["error"] != "import_exists" || b["existingId"] != impID || len(b) != 3 {
		t.Fatalf("mong 409 import_exists existingId %s, có %d %s", impID, rec.Code, rec.Body.String())
	}

	got = decodeJSON(t, e.do(http.MethodGet, "/api/v1/order-fallback/imports/"+impID, fbOwner, "", ""))
	if got["id"] != impID || got["status"] != "queued" {
		t.Errorf("đọc bản nhập: %v", got)
	}
	rec = e.do(http.MethodGet, "/api/v1/order-fallback/imports/"+impID, fbOtherB, "", "")
	if rec.Code != http.StatusNotFound {
		t.Errorf("tenant khác đọc bản nhập: %d", rec.Code)
	}

	bad := uploadFallback(e, store, []string{"Mã dòng", "SĐT"}, []string{"DP-2", "0901234567"})
	rec = e.do(http.MethodPost, "/api/v1/order-fallback/imports", fbOwner, uuid.NewString(), fmt.Sprintf(`{"fileId":%q}`, bad))
	if rec.Code != http.StatusBadRequest || decodeJSON(t, rec)["error"] != "invalid_input" {
		t.Errorf("tệp thiếu cột: mong 400 invalid_input, có %d %s", rec.Code, rec.Body.String())
	}
}
