package inventory_test

import (
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
)

// Task 275: EnsureWarehouse tạo kho theo mã (kho trống thứ hai của bản thử), chạy lại trả cùng kho, không đổi tên kho
// đã có, không đụng kho MAIN; mã hay tên rỗng → ErrInvalidInput.
func TestEnsureWarehouse(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	first, again := e.warehouse, e.warehouse
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		var err error
		if first, err = inventory.EnsureWarehouse(t.Context(), tx, e.tenant, e.seller, "KHO2", "Kho thử hai"); err != nil {
			return err //nolint:wrapcheck // test
		}
		again, err = inventory.EnsureWarehouse(t.Context(), tx, e.tenant, e.seller, "KHO2", "Tên khác")
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		for _, bad := range [][2]string{{"", "x"}, {"K", " "}} {
			if _, err := inventory.EnsureWarehouse(t.Context(), tx, e.tenant, e.seller, bad[0], bad[1]); err == nil {
				t.Errorf("mã %q, tên %q phải bị từ chối", bad[0], bad[1])
			}
		}
		return nil
	})
	if first == e.warehouse || first != again {
		t.Fatalf("kho thứ hai %v, lần hai %v, MAIN %v", first, again, e.warehouse)
	}
	if n := e.count(`SELECT count(*) FROM inventory.warehouses_v WHERE code = 'KHO2' AND name = 'Kho thử hai'`); n != 1 {
		t.Errorf("mong 1 kho KHO2 giữ tên cũ, có %d", n)
	}
	if n := e.count(`SELECT count(*) FROM inventory.warehouses_v WHERE code = 'MAIN'`); n != 1 {
		t.Errorf("kho MAIN phải còn nguyên, có %d", n)
	}
}
