package queries_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries"
)

// Tên biến thể đủ mẫu, màu, size, mã; mẫu đã ngừng bán vẫn có tên; mã lạ không có trong kết quả; không mã nào thì rỗng.
func TestVariantNames(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	c.exec(t, "UPDATE catalog.variants SET color = 'Đen', size = 'S', sku = 'DAM-DEN-S' WHERE id = $1", c.dress)
	c.exec(t, "UPDATE catalog.products SET status = 'discontinued' WHERE id = $1", c.productOf(t, c.dress))
	c.staff.Exec(t, c.tenant, func(tx pgx.Tx) error {
		got, err := queries.VariantNames(t.Context(), tx, []uuid.UUID{c.dress, uuid.New()})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		v := got[c.dress]
		if len(got) != 1 || v.SKU != "DAM-DEN-S" || v.Product == "" || v.Full() != v.Product+" - Đen / S" {
			t.Errorf("tên biến thể: %+v", got)
		}
		if got, err = queries.VariantNames(t.Context(), tx, nil); err != nil || len(got) != 0 {
			t.Errorf("không mã: %v, %v", got, err)
		}
		return nil
	})
}
