package queries_test

import (
	"testing"

	"elimaz.com.vn/crm/internal/queries"
)

// Câu SQL của return_tracking_dynsql.go chạy trên PostgreSQL thật trong TestShipmentIDsByTrackingCode
// (shipment_of_order_dynsql_test.go); ở đây chỉ chuẩn hóa mã.
func TestNormalizeTrackingCode(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{"": "", "  ": "", " spx 12ab\t34\n": "SPX12AB34", "VTP1": "VTP1"} {
		if got := queries.NormalizeTrackingCode(in); got != want {
			t.Errorf("%q → %q, muốn %q", in, got, want)
		}
	}
}
