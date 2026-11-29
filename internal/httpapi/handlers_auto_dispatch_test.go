package httpapi

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
)

// putBody dựng thân PUT từ kết quả GET: bỏ catalog, sửa bằng edit, đặt version.
func adBody(t *testing.T, got map[string]any, version int64, edit func(m map[string]any)) string {
	t.Helper()
	m := map[string]any{}
	for k, v := range got {
		m[k] = v
	}
	delete(m, "catalog")
	m["version"] = version
	if edit != nil {
		edit(m)
	}
	b, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

const adPath = "/api/v1/fulfillment-auto-dispatch/settings"

// Cài đặt tự gửi (Task 580): mặc định TẮT/chạy bóng version 0 kèm danh mục; Kho không đọc, không sửa (403); Quản lý sửa
// được, đổi có nhật ký (ai, trường, cũ/mới) và audit; version cũ 409; ngoài khoảng 422; lưu y nguyên không ghi gì;
// bật gửi thật chỉ Chủ (Quản lý 403, không đổi gì).
func TestAutoDispatchSettingsAPI(t *testing.T) {
	t.Parallel()
	e := newM3Env(t)
	if code, _ := e.send(http.MethodGet, adPath, m3Warehouse, ""); code != http.StatusForbidden {
		t.Fatalf("Kho đọc: mong 403, có %d", code)
	}
	code, got := e.send(http.MethodGet, adPath, m3Manager, "")
	cat, _ := got["catalog"].([]any)
	if code != http.StatusOK || got["version"] != float64(0) || got["enabled"] != false || got["shadow"] != true || len(cat) < 20 {
		t.Fatalf("mặc định: %d %v", code, got)
	}
	if code, _ := e.send(http.MethodPut, adPath, m3Warehouse, adBody(t, got, 0, nil)); code != http.StatusForbidden {
		t.Fatalf("Kho sửa: mong 403, có %d", code)
	}
	body := adBody(t, got, 0, func(m map[string]any) {
		m["enabled"] = true
		m["rules"].(map[string]any)["D1"].(map[string]any)["params"].(map[string]any)["codAmount"] = 2000000
	})
	code, saved := e.send(http.MethodPut, adPath, m3Manager, body)
	if code != http.StatusOK || saved["version"] != float64(1) || saved["enabled"] != true {
		t.Fatalf("lưu: %d %v", code, saved)
	}
	if code, again := e.send(http.MethodPut, adPath, m3Manager, adBody(t, saved, 1, nil)); code != http.StatusOK || again["version"] != float64(1) {
		t.Fatalf("lưu y nguyên: %d %v", code, again)
	}
	if code, b := e.send(http.MethodPut, adPath, m3Manager, body); code != http.StatusConflict || b["error"] != "version_conflict" {
		t.Fatalf("version cũ: %d %v", code, b)
	}
	bad := adBody(t, saved, 1, func(m map[string]any) { m["holdMinutes"] = 99 })
	if code, b := e.send(http.MethodPut, adPath, m3Manager, bad); code != http.StatusUnprocessableEntity || b["error"] != "setting_out_of_range" {
		t.Fatalf("ngoài khoảng: %d %v", code, b)
	}
	adGoLive(t, e, saved)
	adHistory(t, e)
}

// Bật gửi thật: Quản lý 403 (không đổi gì), Chủ được; Quản lý vẫn tắt được khi đang chạy thật.
func adGoLive(t *testing.T, e *m3Env, saved map[string]any) {
	t.Helper()
	live := adBody(t, saved, 1, func(m map[string]any) { m["shadow"] = false })
	if code, b := e.send(http.MethodPut, adPath, m3Manager, live); code != http.StatusForbidden {
		t.Fatalf("Quản lý bật gửi thật: mong 403, có %d %v", code, b)
	}
	if _, g := e.send(http.MethodGet, adPath, m3Owner, ""); g["version"] != float64(1) || g["shadow"] != true {
		t.Fatalf("lần bị từ chối không được đổi: %v", g)
	}
	if code, b := e.send(http.MethodPut, adPath, m3Owner, live); code != http.StatusOK || b["version"] != float64(2) || b["shadow"] != false {
		t.Fatalf("Chủ bật gửi thật: %d %v", code, b)
	}
	off := adBody(t, saved, 2, func(m map[string]any) { m["shadow"] = false; m["enabled"] = false })
	if code, b := e.send(http.MethodPut, adPath, m3Manager, off); code != http.StatusOK || b["enabled"] != false {
		t.Fatalf("Quản lý tắt: %d %v", code, b)
	}
}

// Nhật ký: 3 lần (bật, gửi thật, tắt), mới nhất trước, kèm người làm, giá trị cũ/mới, phân trang; audit 3 dòng.
func adHistory(t *testing.T, e *m3Env) {
	t.Helper()
	const changes = "/api/v1/fulfillment-auto-dispatch/changes"
	code, hist := e.send(http.MethodGet, changes+"?limit=2", m3Manager, "")
	items, _ := hist["items"].([]any)
	if code != http.StatusOK || len(items) != 2 || hist["nextBeforeVersion"] != float64(2) {
		t.Fatalf("nhật ký trang 1: %d %v", code, hist)
	}
	first, _ := items[0].(map[string]any)
	if first["versionAfter"] != float64(3) || first["changedByName"] == nil || first["changedById"] == nil {
		t.Errorf("dòng mới nhất: %v", first)
	}
	_, hist = e.send(http.MethodGet, changes+"?beforeVersion=2", m3Manager, "")
	items, _ = hist["items"].([]any)
	if len(items) != 1 || hist["nextBeforeVersion"] != nil {
		t.Fatalf("nhật ký trang 2: %v", hist)
	}
	one, _ := items[0].(map[string]any)
	list, _ := one["changes"].([]any)
	found := false
	for _, c := range list {
		m, _ := c.(map[string]any)
		found = found || (m["field"] == "rules.D1.params.codAmount" && m["old"] == "1500000" && m["new"] == "2000000")
	}
	if !found {
		t.Errorf("thiếu thay đổi D1 trong nhật ký lần 1: %v", list)
	}
	if code, _ := e.send(http.MethodGet, changes, m3Warehouse, ""); code != http.StatusForbidden {
		t.Errorf("Kho đọc nhật ký: mong 403, có %d", code)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'fulfillment.auto_dispatch.update'`); n != 3 {
		t.Errorf("audit: mong 3 dòng, có %d", n)
	}
}

// Báo cáo chạy thử bóng (Task 585): Kho 403; Quản lý đọc được; chưa có đơn → không ngày nào, chưa ready kèm lý do và
// ngưỡng bật thật; days ngoài 1–31 dùng mặc định thay vì lỗi.
func TestAutoDispatchShadowReportAPI(t *testing.T) {
	t.Parallel()
	e := newM3Env(t)
	const path = "/api/v1/fulfillment-auto-dispatch/shadow-report"
	if code, _ := e.send(http.MethodGet, path, m3Warehouse, ""); code != http.StatusForbidden {
		t.Fatalf("Kho đọc: mong 403, có %d", code)
	}
	for _, q := range []string{"", "?days=1", "?days=31", "?days=0", "?days=99"} {
		code, got := e.send(http.MethodGet, path+q, m3Manager, "")
		if q == "?days=0" || q == "?days=99" {
			if code != http.StatusBadRequest && code != http.StatusUnprocessableEntity {
				t.Fatalf("%s: mong lỗi tham số, có %d %v", q, code, got)
			}
			continue
		}
		days, _ := got["days"].([]any)
		total, _ := got["total"].(map[string]any)
		why, _ := got["notReadyReasons"].([]any)
		if code != http.StatusOK || len(days) != 0 || got["ready"] != false || len(why) == 0 ||
			total["resolved"] != float64(0) || total["matchRateBp"] != nil ||
			got["requiredMatchRateBp"] != float64(9800) || got["requiredDays"] != float64(7) {
			t.Fatalf("%s: %d %v", q, code, got)
		}
	}
}

// Cầu dao tự gửi trên màn (Task 602): Kho 403; chưa có dòng → danh sách rỗng kèm ngưỡng; cầu dao đang mở hiện trạng
// thái open + mã lỗi, cầu dao hết hạn hiện half_open; mở lại chỉ Chủ (Quản lý 403, không đổi gì), đóng về 0 lỗi, ghi
// audit, mở lại lần hai vẫn 200, hãng chưa có dòng 404.
func TestAutoDispatchBreakersAPI(t *testing.T) {
	t.Parallel()
	e := newM3Env(t)
	const list = "/api/v1/fulfillment-auto-dispatch/breakers"
	if code, _ := e.send(http.MethodGet, list, m3Warehouse, ""); code != http.StatusForbidden {
		t.Fatalf("Kho đọc: mong 403, có %d", code)
	}
	code, got := e.send(http.MethodGet, list, m3Manager, "")
	if items, _ := got["items"].([]any); code != http.StatusOK || len(items) != 0 || got["threshold"] != float64(3) || got["openForMinutes"] != float64(10) {
		t.Fatalf("chưa có cầu dao: %d %v", code, got)
	}
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO fulfillment.auto_dispatch_breakers (tenant_id, carrier_key, failures, opened_at, open_until, last_failure)
			VALUES ($1, 'viettelpost', 3, now(), now() + interval '1 hour', 'timeout'),
			       ($1, 'cu', 4, now() - interval '2 hour', now() - interval '1 hour', 'rate_limited')`, e.tenant)
		return err //nolint:wrapcheck // test
	})
	_, got = e.send(http.MethodGet, list, m3Manager, "")
	items, _ := got["items"].([]any)
	if len(items) != 2 {
		t.Fatalf("2 cầu dao: %v", got)
	}
	byKey := map[string]map[string]any{}
	for _, it := range items {
		m, _ := it.(map[string]any)
		byKey[m["carrierKey"].(string)] = m //nolint:forcetypeassert // test
	}
	if v := byKey["viettelpost"]; v["status"] != "open" || v["failures"] != float64(3) || v["lastFailure"] != "timeout" || v["openUntil"] == nil {
		t.Errorf("viettelpost: %v", v)
	}
	if v := byKey["cu"]; v["status"] != "half_open" {
		t.Errorf("cu: %v", v)
	}
	reset := list + "/viettelpost/reset"
	if code, _ := e.send(http.MethodPost, reset, m3Manager, ""); code != http.StatusForbidden {
		t.Fatalf("Quản lý mở lại: mong 403, có %d", code)
	}
	if _, g := e.send(http.MethodGet, list, m3Manager, ""); g["items"].([]any)[0].(map[string]any)["status"] == "closed" { //nolint:forcetypeassert // test
		t.Fatalf("lần bị từ chối không được đổi: %v", g)
	}
	code, b := e.send(http.MethodPost, reset, m3Owner, "")
	if code != http.StatusOK || b["status"] != "closed" || b["failures"] != float64(0) || b["carrierKey"] != "viettelpost" {
		t.Fatalf("Chủ mở lại: %d %v", code, b)
	}
	if code, b = e.send(http.MethodPost, reset, m3Owner, ""); code != http.StatusOK || b["status"] != "closed" {
		t.Fatalf("mở lại lần hai: %d %v", code, b)
	}
	if code, b = e.send(http.MethodPost, list+"/khong-co/reset", m3Owner, ""); code != http.StatusNotFound || b["error"] != "not_found" {
		t.Fatalf("hãng chưa có dòng: %d %v", code, b)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'fulfillment.auto_dispatch.breaker_reset'`); n != 2 {
		t.Errorf("audit: mong 2 dòng (hai lần mở lại thành công), có %d", n)
	}
}
