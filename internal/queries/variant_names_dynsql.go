package queries

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// VariantName là tên một biến thể, cả khi đã ngừng bán hay mẫu đã xóa (Chăm sóc khách: khách chờ hàng, báo cáo).
type VariantName struct {
	SKU, Product, Color, Size string
}

// Full là tên như trên đơn: "<mẫu> - <màu> / <size>".
func (v VariantName) Full() string { return v.Product + " - " + v.Color + " / " + v.Size }

const variantNamesSQL = `SELECT variant_id, sku, product_name, color, size FROM catalog.variants_v WHERE variant_id = ANY ($1)`

// VariantNames trả tên các biến thể ids của tenant; mã không có thì không có trong kết quả. Chạy trong tenancy.WithTenant.
func VariantNames(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]VariantName, error) {
	out := make(map[uuid.UUID]VariantName, len(ids))
	rows, err := tx.Query(ctx, variantNamesSQL, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc tên biến thể: %w", err)
	}
	var id uuid.UUID
	var v VariantName
	if _, err := pgx.ForEachRow(rows, []any{&id, &v.SKU, &v.Product, &v.Color, &v.Size}, func() error {
		out[id] = v
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc tên biến thể: %w", err)
	}
	return out, nil
}
