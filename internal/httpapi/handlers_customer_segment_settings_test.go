package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
)

const customerSegManager = "quan-ly-nhom-khach@elimaz.test" // customer.read, order.settings.manage

func segmentSettingsBody(version int64, frequent int, big int64, lapsed int) string {
	return fmt.Sprintf(`{"frequentMinDelivered":%d,"bigSpendMin":%d,"lapsedDays":%d,"version":%d}`, frequent, big, lapsed, version)
}

// Ngưỡng nhóm khách (Task 573, HV19): chưa lưu → mặc định version 0; sửa cần order.settings.manage (sale 403); ngoài khoảng
// → 422 setting_out_of_range; version cũ → 409; lưu rồi thì countCustomers và listCustomers dùng ngưỡng mới.
func TestCustomerSegmentSettingsAPI(t *testing.T) {
	t.Parallel()
	e := newCustomerAPIEnv(t)
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, customerSegManager, "active"),
		[]string{"customer.read", "order.settings.manage"}, "all", "")
	const path = "/api/v1/customer-segment-settings"

	got := mustOK(t, "get mặc định", e.send(http.MethodGet, path, customerReader, ""), http.StatusOK)
	if got["frequentMinDelivered"] != float64(3) || got["bigSpendMin"] != float64(5_000_000) || got["lapsedDays"] != float64(90) ||
		got["version"] != float64(0) {
		t.Errorf("mặc định: %v", got)
	}
	expect(t, "không customer.read", e.send(http.MethodGet, path, customerNoRead, ""), http.StatusForbidden, "forbidden")
	expect(t, "người chỉ xem không sửa được", e.send(http.MethodPut, path, customerWriter, segmentSettingsBody(0, 5, 9_000_000, 60)),
		http.StatusForbidden, "forbidden")
	for name, body := range map[string]string{
		"frequent 0": segmentSettingsBody(0, 0, 9_000_000, 60), "big 0": segmentSettingsBody(0, 5, 0, 60),
		"lapsed 3651": segmentSettingsBody(0, 5, 9_000_000, 3651), "frequent 1001": segmentSettingsBody(0, 1001, 9_000_000, 60),
	} {
		expect(t, name, e.send(http.MethodPut, path, customerSegManager, body), http.StatusUnprocessableEntity, "setting_out_of_range")
	}

	saved := mustOK(t, "put", e.send(http.MethodPut, path, customerSegManager, segmentSettingsBody(0, 5, 9_000_000, 60)), http.StatusOK)
	if saved["version"] != float64(1) || saved["frequentMinDelivered"] != float64(5) {
		t.Errorf("sau khi lưu: %v", saved)
	}
	expect(t, "version cũ", e.send(http.MethodPut, path, customerSegManager, segmentSettingsBody(0, 4, 8_000_000, 70)),
		http.StatusConflict, "version_conflict")
	c := mustOK(t, "countCustomers", e.send(http.MethodGet, "/api/v1/customers/counts", customerReader, ""), http.StatusOK)
	th, _ := c["thresholds"].(map[string]any)
	if th["frequentMinDelivered"] != float64(5) || th["bigSpendMin"] != float64(9_000_000) || th["lapsedDays"] != float64(60) {
		t.Errorf("counts không dùng ngưỡng đã lưu: %v", th)
	}
	var n int
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT count(*) FROM identity.audit_logs WHERE action = 'customer.segment_settings.update'`).Scan(&n)
	})
	if n != 1 {
		t.Errorf("audit: %d dòng, muốn 1", n)
	}
}
