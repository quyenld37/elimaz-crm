package inventory

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory/internal/store"
)

// AverageCosts trả Giá vốn (đồng) của từng biến thể trong variantIDs, trong tx của bên gọi (tenancy.WithTenant). Biến
// thể chưa có Giá vốn (chưa nhập kho lần nào có giá) không có khóa trong map: thiếu khóa khác với Giá vốn 0 đồng. Hàm
// không kiểm quyền: bên gọi chỉ trả số này cho người có quyền catalog.cost.read.
func AverageCosts(ctx context.Context, tx pgx.Tx, variantIDs []uuid.UUID) (map[uuid.UUID]int64, error) {
	rows, err := store.New(tx).ListAverageCosts(ctx, variantIDs)
	if err != nil {
		return nil, fmt.Errorf("đọc giá vốn: %w", err)
	}
	out := make(map[uuid.UUID]int64, len(rows))
	for i := range rows {
		out[rows[i].VariantID] = rows[i].AvgCost
	}
	return out, nil
}
