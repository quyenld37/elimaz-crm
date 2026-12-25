package queries

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Danh sách sản phẩm kèm từng màu, size và tồn (SP-3, plan docs/plan/ky-thuat/san-pham-may-chu.md).

// Lọc tồn của ProductFilter.Stock trong phạm vi kho (không cần kho cụ thể).
const (
	StockInStock   = "in_stock"  // còn tồn: tổng tồn của mọi biến thể > 0
	StockAvailable = "available" // còn có thể bán: tổng có thể bán của mọi biến thể > 0
)

// stockSumCond trả điều kiện SQL (trên bí danh p) của lọc StockInStock, StockAvailable; scope là điều kiện phạm vi kho
// trên ta.warehouse_id. Lọc lạ → ErrInvalidInput.
func stockSumCond(st, scope string) (string, error) {
	var col string
	switch st {
	case StockInStock:
		col = "ta.on_hand"
	case StockAvailable:
		col = "ta.available"
	default:
		return "", fmt.Errorf("lọc tồn %q: %w", st, ErrInvalidInput)
	}
	return `(SELECT coalesce(sum(` + col + `), 0)
		FROM catalog.variants_v AS tv
		JOIN inventory.stock_available_v AS ta ON ta.variant_id = tv.variant_id
		WHERE tv.seller_id = p.seller_id AND tv.product_id = p.product_id` + scope + `) > 0`, nil
}

// StockScope là phạm vi kho của số tồn từng biến thể: mọi kho, hoặc đúng các kho WarehouseIDs (rỗng: mọi số là 0).
// Hidden: người gọi không có quyền xem kho, không đọc số dư (mọi số là 0, bên gọi không trả ra).
type StockScope struct {
	AllWarehouses bool
	WarehouseIDs  []uuid.UUID
	Hidden        bool
}

// VariantStockRow là một biến thể kèm số tồn cộng trong phạm vi kho. OnShelf = OnHand − InTransit ("Tồn trong kho"),
// Available = OnShelf − Held − Damaged ("Có thể bán"). CostPrice (Giá nhập), AvgCost (Giá vốn): nil khi chưa có; bên
// gọi kiểm quyền xem giá trước khi trả ra.
type VariantStockRow struct {
	ID, ProductID                     uuid.UUID
	SKU, Barcode, Color, Size, Status string
	Price                             int64
	CostPrice, AvgCost                *int64

	OnHand, InTransit, OnShelf, Held, Damaged, Available int64
}

// ProductVariants trả mọi biến thể (cả ngừng bán) của các mẫu productIDs của người bán sellerID, theo mẫu, mỗi mẫu xếp
// theo position rồi id. Một câu cho cả trang. Mẫu không có biến thể: không có khóa. Chạy trong tenancy.WithTenant.
func ProductVariants(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, productIDs []uuid.UUID, f StockScope) (map[uuid.UUID][]VariantStockRow, error) {
	out := make(map[uuid.UUID][]VariantStockRow, len(productIDs))
	if len(productIDs) == 0 {
		return out, nil
	}
	sql, args := productVariantsSQL(sellerID, productIDs, f)
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return nil, fmt.Errorf("đọc biến thể của trang: %w", err)
	}
	list, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (VariantStockRow, error) {
		var v VariantStockRow
		err := r.Scan(&v.ID, &v.ProductID, &v.SKU, &v.Barcode, &v.Color, &v.Size, &v.Status, &v.Price, &v.CostPrice,
			&v.AvgCost, &v.OnHand, &v.InTransit, &v.OnShelf, &v.Held, &v.Damaged, &v.Available)
		return v, err //nolint:wrapcheck // bọc ở dưới
	})
	if err != nil {
		return nil, fmt.Errorf("đọc biến thể của trang: %w", err)
	}
	for _, v := range list {
		out[v.ProductID] = append(out[v.ProductID], v)
	}
	return out, nil
}

// productVariantsSQL: $1 người bán, $2 các mẫu, $3 các kho (khi phạm vi không phải mọi kho). Số dư đọc bằng LATERAL theo
// biến thể (index khóa chính của số dư).
func productVariantsSQL(sellerID uuid.UUID, productIDs []uuid.UUID, f StockScope) (string, []any) {
	args := []any{sellerID, productIDs}
	numbers, lateral := "0, 0, 0, 0, 0, 0", ""
	if !f.Hidden {
		scope := ""
		if !f.AllWarehouses {
			args = append(args, f.WarehouseIDs)
			scope = " AND a.warehouse_id = ANY($3::uuid[])"
		}
		numbers = "s.on_hand, s.in_transit, s.on_hand - s.in_transit, s.held, s.damaged, s.available"
		lateral = `
CROSS JOIN LATERAL (
	SELECT coalesce(sum(a.on_hand), 0)::bigint AS on_hand, coalesce(sum(a.in_transit), 0)::bigint AS in_transit,
		coalesce(sum(a.held), 0)::bigint AS held, coalesce(sum(a.damaged), 0)::bigint AS damaged,
		coalesce(sum(a.available), 0)::bigint AS available
	FROM inventory.stock_available_v AS a
	WHERE a.variant_id = v.variant_id` + scope + `
) AS s`
	}
	return `SELECT v.variant_id, v.product_id, v.sku, v.barcode, v.color, v.size, v.variant_status, v.price, v.cost_price,
	c.avg_cost, ` + numbers + `
FROM catalog.variants_v AS v
LEFT JOIN inventory.variant_costs_v AS c ON c.variant_id = v.variant_id` + lateral + `
WHERE v.seller_id = $1 AND v.product_id = ANY($2::uuid[])
ORDER BY v.product_id, v.position, v.variant_id`, args
}
