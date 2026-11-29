package webcatalog_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries/webcatalog"
)

// Món flash sale của mẫu đã xóa mềm (Task 570, ADR-49) không ra website; món của mẫu khác trong cùng đợt vẫn ra.
func TestFlashCurrent_SkipsDeletedProduct(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	now := time.Now().UTC()
	var keep, gone uuid.UUID
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		var sale uuid.UUID
		if err := tx.QueryRow(t.Context(), `INSERT INTO promotion.flash_sales (tenant_id, name, starts_at, ends_at, status,
			created_by) VALUES ($1, 'Đợt thử', $2, $3, 'scheduled', $4) RETURNING id`,
			e.tenant, now.Add(time.Hour), now.Add(2*time.Hour), uuid.New()).Scan(&sale); err != nil {
			return err //nolint:wrapcheck // test
		}
		for code, dst := range map[string]*uuid.UUID{"W001": &keep, "W002": &gone} {
			if err := tx.QueryRow(t.Context(), `SELECT id FROM catalog.products WHERE code = $1`, code).Scan(dst); err != nil {
				return err //nolint:wrapcheck // test
			}
			if _, err := tx.Exec(t.Context(), `INSERT INTO promotion.flash_sale_items (tenant_id, flash_sale_id, seller_id,
				variant_id, warehouse_id, sale_price, quantity)
				SELECT v.tenant_id, $2, v.seller_id, v.id, $3, 1000, 5 FROM catalog.variants AS v
				WHERE v.tenant_id = $1 AND v.product_id = $4 AND v.size = 'S'`,
				e.tenant, sale, e.warehouse, *dst); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		_, err := tx.Exec(t.Context(), `UPDATE catalog.products SET deleted_at = now() WHERE code = 'W002'`)
		return err //nolint:wrapcheck // test
	})
	var sales []webcatalog.WebFlashSale
	e.read(func(tx pgx.Tx) error {
		var err error
		sales, err = webcatalog.FlashCurrent(t.Context(), tx, now)
		return err //nolint:wrapcheck // test
	})
	if len(sales) != 1 || len(sales[0].Items) != 1 || sales[0].Items[0].ProductID != keep {
		t.Fatalf("đợt cho website: %+v (giữ %s, bỏ %s)", sales, keep, gone)
	}
}
