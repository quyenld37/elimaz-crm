package reporting

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// stockTotalsSQL dựng câu tổng tồn hôm nay: cùng nguồn, cùng stockFilter, cùng rowCond với stockSQL, cộng mọi dòng.
// Chỉ nối Giá vốn (inventory.variant_costs_v) khi seeCost; giá NULL thì sum bỏ qua dòng đó.
func stockTotalsSQL(s DataScope, a stockPage, f StockTotalsFilter, seeCost bool, b *sqlBuilder) (string, error) {
	where, err := stockFilter(s, a, b)
	if err != nil {
		return "", err
	}
	if len(f.WarehouseIDs) > 0 {
		where += " AND x.warehouse_id = ANY(" + b.Arg(f.WarehouseIDs) + "::uuid[])"
	}
	if f.ProductID != nil {
		where += " AND v.product_id = " + b.Arg(*f.ProductID)
	}
	cost, join := "NULL::bigint, 0::bigint, 0::bigint", ""
	if seeCost {
		cost = `coalesce(sum(` + stockCostValue + `), 0)::bigint,
	count(DISTINCT x.variant_id) FILTER (WHERE c.avg_cost IS NULL AND x.available > 0),
	count(*) FILTER (WHERE c.avg_cost IS NULL AND x.available > 0)`
		join = stockCostJoin
	}
	return `SELECT coalesce(sum(x.on_hand), 0)::bigint, coalesce(sum(x.held), 0)::bigint,
	coalesce(sum(x.in_transit), 0)::bigint, coalesce(sum(x.available), 0)::bigint,
	coalesce(sum(` + stockSaleValue + `), 0)::bigint, ` + cost + `, count(*)
FROM inventory.stock_available_v x
` + stockVariantJoin + join + `
WHERE ` + where + `
	AND ` + a.level.rowCond("x.available"), nil
}

// stockTotalsRow đọc dòng tổng tồn.
func stockTotalsRow(ctx context.Context, tx pgx.Tx, s DataScope, a stockPage, f StockTotalsFilter, seeCost bool) (StockTotals, error) {
	b := &sqlBuilder{}
	q, err := stockTotalsSQL(s, a, f, seeCost, b)
	if err != nil {
		return StockTotals{}, err
	}
	var t StockTotals
	if err := tx.QueryRow(ctx, q, b.args...).Scan(&t.Quantity, &t.Held, &t.InTransit, &t.Available, &t.SaleValue,
		&t.CostValue, &t.MissingCost, &t.MissingCostRows, &t.Rows); err != nil {
		return StockTotals{}, fmt.Errorf("đọc tổng tồn: %w", err)
	}
	return t, nil
}
