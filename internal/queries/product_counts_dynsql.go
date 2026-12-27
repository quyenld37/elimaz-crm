package queries

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Nhãn lọc nhanh và cột "Bán 30 ngày" của màn Sản phẩm, "Mã sắp hết hàng" của Việc cần làm (Task 576, rà UI 29/11).

// Lọc tồn của ProductFilter.Stock (ở một kho).
const (
	StockLow      = "low"      // mẫu chưa ngừng bán có ít nhất một biến thể đang bán còn 1..LowStockMax cái có thể bán
	StockOut      = "out"      // mẫu chưa ngừng bán không biến thể đang bán nào còn có thể bán > 0
	StockShortage = "shortage" // mẫu có biến thể có thể bán âm (thiếu so với phần giữ)
)

// LowStockMax là "sắp hết" của màn CRM: còn 1–2 cái có thể bán (mockup 29/11: size ≤ 2 viền đỏ, "≤ 2 cái có thể bán").
const LowStockMax = 2

// SoldWindow là cửa sổ của "Bán 30 ngày".
const SoldWindow = 30 * 24 * time.Hour

// variantAt là câu con "biến thể của mẫu p với số dư ở kho w" (thêm điều kiện sau).
func variantAt(w string) string {
	return `SELECT 1 FROM catalog.variants_v AS sv
		JOIN inventory.stock_available_v AS sa ON sa.variant_id = sv.variant_id AND sa.warehouse_id = ` + w + `
		WHERE sv.seller_id = p.seller_id AND sv.product_id = p.product_id`
}

// stockCond trả điều kiện SQL (trên bí danh p của catalog.products_v) của lọc tồn st ở kho w (chỗ giữ $n). Lọc lạ →
// ErrInvalidInput. Một nguồn cho cả lọc (productsSQL) và số đếm (ProductCounts).
func stockCond(st, w string) (string, error) {
	switch st {
	case StockLow:
		return "(p.status <> 'discontinued' AND EXISTS (" + variantAt(w) + " AND sv.variant_status = 'active' AND sa.available BETWEEN 1 AND " +
			fmt.Sprint(LowStockMax) + "))", nil
	case StockOut:
		return "(p.status <> 'discontinued' AND NOT EXISTS (" + variantAt(w) + " AND sv.variant_status = 'active' AND sa.available > 0))", nil
	case StockShortage:
		return "EXISTS (" + variantAt(w) + " AND sa.available < 0)", nil
	}
	return "", fmt.Errorf("lọc tồn %q: %w", st, ErrInvalidInput)
}

// missingImageCond: mẫu chưa ngừng bán chưa có ảnh nào (ảnh chưa xóa của catalog.product_images_v).
const missingImageCond = "(p.status <> 'discontinued' AND NOT EXISTS (SELECT 1 FROM catalog.product_images_v AS mi " +
	"WHERE mi.product_id = p.product_id))"

// ProductStockCounts là số mẫu theo lọc tồn ở một kho.
type ProductStockCounts struct {
	Low, Out, Shortage int
}

// ProductCountsResult là số mẫu chưa xóa của một người bán theo trạng thái, thiếu ảnh, và (khi có kho) theo tồn. Total
// gồm cả ngừng bán.
type ProductCountsResult struct {
	Total, Draft, Active, OutOfStock, Discontinued, MissingImage int
	Stock                                                        *ProductStockCounts
}

// ProductCounts đếm mẫu chưa xóa của người bán sellerID; warehouseID khác uuid.Nil thêm số theo tồn ở kho đó (bên gọi
// đã kiểm quyền xem kho). Chạy trong tenancy.WithTenant.
func ProductCounts(ctx context.Context, tx pgx.Tx, sellerID, warehouseID uuid.UUID) (ProductCountsResult, error) {
	args := []any{sellerID}
	stock := ", 0, 0, 0"
	if warehouseID != uuid.Nil {
		args = append(args, warehouseID)
		stock = ""
		for _, st := range []string{StockLow, StockOut, StockShortage} {
			cond, err := stockCond(st, "$2")
			if err != nil {
				return ProductCountsResult{}, err
			}
			stock += ",\n\tcount(*) FILTER (WHERE " + cond + ")"
		}
	}
	sql := `SELECT count(*), count(*) FILTER (WHERE p.status = 'draft'), count(*) FILTER (WHERE p.status = 'active'),
	count(*) FILTER (WHERE p.status = 'out_of_stock'), count(*) FILTER (WHERE p.status = 'discontinued'),
	count(*) FILTER (WHERE ` + missingImageCond + `)` + stock + `
FROM catalog.products_v AS p
WHERE p.seller_id = $1 AND p.deleted_at IS NULL`
	var n [9]int64
	if err := tx.QueryRow(ctx, sql, args...).Scan(&n[0], &n[1], &n[2], &n[3], &n[4], &n[5], &n[6], &n[7], &n[8]); err != nil {
		return ProductCountsResult{}, fmt.Errorf("đếm mẫu: %w", err)
	}
	out := ProductCountsResult{
		Total: int(n[0]), Draft: int(n[1]), Active: int(n[2]), OutOfStock: int(n[3]), Discontinued: int(n[4]),
		MissingImage: int(n[5]),
	}
	if warehouseID != uuid.Nil {
		out.Stock = &ProductStockCounts{Low: int(n[6]), Out: int(n[7]), Shortage: int(n[8])}
	}
	return out, nil
}

// ProductSold30 trả số cái đã bán trong [now − SoldWindow, now) của các mẫu productIDs của người bán sellerID: dòng
// của đơn lên trong cửa sổ, trừ nháp, đã hủy, đã hoàn (như "đã bán" của website); mẫu không bán cái nào là 0 (có mặt).
// Đơn đọc theo index orders_seller_created (chỉ đơn của 30 ngày). Chạy trong tenancy.WithTenant.
func ProductSold30(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, productIDs []uuid.UUID, now time.Time) (map[uuid.UUID]int64, error) {
	out := make(map[uuid.UUID]int64, len(productIDs))
	if len(productIDs) == 0 {
		return out, nil
	}
	for _, id := range productIDs {
		out[id] = 0
	}
	if err := idAmounts(ctx, tx, out, productSold30SQL, sellerID, now.Add(-SoldWindow), now, productIDs); err != nil {
		return nil, fmt.Errorf("đọc số bán 30 ngày: %w", err)
	}
	return out, nil
}

// idAmounts chạy câu sql trả các dòng (mã, số) và ghi số vào out theo mã (dòng sau đè dòng trước cùng mã).
func idAmounts(ctx context.Context, tx pgx.Tx, out map[uuid.UUID]int64, sql string, args ...any) error {
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return err //nolint:wrapcheck // bên gọi bọc
	}
	var (
		id uuid.UUID
		n  int64
	)
	_, err = pgx.ForEachRow(rows, []any{&id, &n}, func() error {
		out[id] = n
		return nil
	})
	return err //nolint:wrapcheck // bên gọi bọc
}

const productSold30SQL = `SELECT v.product_id, sum(i.quantity)::bigint
FROM ord.orders_v AS o
JOIN ord.order_items_v AS i ON i.order_id = o.id AND i.seller_id = o.seller_id
JOIN catalog.variants_v AS v ON v.variant_id = i.variant_id AND v.seller_id = o.seller_id
WHERE o.seller_id = $1 AND o.created_at >= $2 AND o.created_at < $3
  AND o.status NOT IN ('draft', 'cancelled', 'returned') AND o.deleted_at IS NULL AND o.order_type <> 'customer_return'
  AND v.product_id = ANY ($4::uuid[])
GROUP BY v.product_id`

// LowStockVariants đếm cặp (biến thể nhân viên bán được, kho) của người bán sellerID còn 1..LowStockMax cái có thể bán, trong
// phạm vi kho: allWarehouses, hoặc đúng các kho warehouseIDs (rỗng: 0). Chạy trong tenancy.WithTenant.
func LowStockVariants(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, allWarehouses bool, warehouseIDs []uuid.UUID) (int, error) {
	if !allWarehouses && len(warehouseIDs) == 0 {
		return 0, nil
	}
	var n int64
	if err := tx.QueryRow(ctx, `SELECT count(*)
FROM inventory.stock_available_v AS a
JOIN catalog.variants_v AS v ON v.variant_id = a.variant_id AND v.seller_id = $1
WHERE v.staff_sellable AND a.available BETWEEN 1 AND $2
  AND ($3::bool OR a.warehouse_id = ANY ($4::uuid[]))`, sellerID, LowStockMax, allWarehouses, warehouseIDs).Scan(&n); err != nil {
		return 0, fmt.Errorf("đếm mã sắp hết: %w", err)
	}
	return int(n), nil
}
