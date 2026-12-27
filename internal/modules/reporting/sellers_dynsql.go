package reporting

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Tên các CTE của sellersSQL; câu đọc chúng qua hằng, như salesLinesName.
const (
	soldName    = "sold"
	groupedName = "grouped"
	sellersName = "r"
)

// sellerLevelSQL: cột định danh của dòng theo mức, và điều kiện chọn biến thể đếm Tồn của dòng g. Mức mẫu đếm mọi biến thể của
// mẫu, kể cả màu, size không bán được cái nào trong kỳ.
//
//nolint:gochecknoglobals // bảng hằng chỉ đọc
var sellerLevelSQL = map[string]struct{ cols, stock string }{
	LevelSKU: {
		cols:  "v.product_id, v.variant_id, v.sku AS code, v.product_name AS name, coalesce(v.color, '') AS color, coalesce(v.size, '') AS size",
		stock: "sv.variant_id = g.variant_id",
	},
	LevelProduct: {
		cols:  "v.product_id, NULL::uuid AS variant_id, v.product_code AS code, v.product_name AS name, '' AS color, '' AS size",
		stock: "sv.product_id = g.product_id",
	},
}

// sellerSortSQL: biểu thức sắp xếp của từng giá trị Sort.
//
//nolint:gochecknoglobals // bảng hằng chỉ đọc
var sellerSortSQL = map[string]string{
	SellerSortQuantity: "r.sold - r.returned",
	SellerSortDiscount: "r.discount",
	SellerSortRevenue:  "r.revenue",
	SellerSortProfit:   "r.profit",
}

// sellerFilter là điều kiện (bí danh v, mở đầu bằng AND) của chữ tìm và danh mục (kể cả danh mục con).
func sellerFilter(s DataScope, p SellersParams, b *sqlBuilder) string {
	conds := ""
	if p.Q != "" {
		conds += "\n\t\tAND " + stockSearch(s, p.Q, b)
	}
	if len(p.CategoryIDs) > 0 {
		conds += fmt.Sprintf(`
		AND v.product_id IN (
			WITH RECURSIVE cat AS (
				SELECT c.category_id FROM catalog.categories_v c WHERE c.category_id = ANY(%s::uuid[])
				UNION
				SELECT c.category_id FROM catalog.categories_v c JOIN cat ON c.parent_id = cat.category_id
			)
			SELECT cp.product_id FROM catalog.products_v cp
			WHERE cp.seller_id = %s AND cp.category_id IN (SELECT category_id FROM cat))`, b.Arg(p.CategoryIDs), b.Arg(s.SellerID))
	}
	return conds
}

// sellerStockSQL là phép đếm Tồn của dòng g (h.on_hand), trong các kho s được xem và các kho đang lọc; NULL khi không được xem.
func sellerStockSQL(s DataScope, p SellersParams, b *sqlBuilder) string {
	if !s.seesStock(p.WarehouseIDs) {
		return "CROSS JOIN (SELECT NULL::bigint AS on_hand) h"
	}
	houses := ""
	add := func(ids []uuid.UUID) { houses += " AND a.warehouse_id = ANY(" + b.Arg(ids) + "::uuid[])" }
	if !s.AllWarehouses {
		add(s.WarehouseIDs)
	}
	if len(p.WarehouseIDs) > 0 {
		add(p.WarehouseIDs)
	}
	return `CROSS JOIN LATERAL (
		SELECT coalesce(sum(a.on_hand), 0)::bigint AS on_hand
		FROM catalog.variants_v sv
		JOIN inventory.stock_available_v a ON a.variant_id = sv.variant_id AND a.seller_id = sv.seller_id` + houses + `
		WHERE sv.seller_id = ` + b.Arg(s.SellerID) + ` AND ` + sellerLevelSQL[p.Level].stock + `) h`
}

// sellersSQL dựng câu của bán chạy (p đã resolve): cộng sales_lines theo biến thể rồi theo mức. Dòng đầu (pos 0) là Tổng và số dòng
// trước khi cắt trang, có cả khi không bán gì hay trang vượt quá cuối; sau đó là các dòng của trang, đúng thứ tự.
func sellersSQL(s DataScope, p SellersParams, b *sqlBuilder) (string, error) {
	if err := checkSalesLines(s, p.Period); err != nil {
		return "", err
	}
	onHand := "NULL"
	if s.seesStock(p.WarehouseIDs) {
		onHand = "coalesce(sum(r.on_hand), 0)"
	}
	dir := " DESC"
	if p.Dir == SortAsc {
		dir = " ASC"
	}
	return "WITH " + salesLinesSQL(s, p.Period, p.WarehouseIDs, b) + `,
` + soldName + ` AS MATERIALIZED (
	SELECT l.variant_id, coalesce(sum(l.qty) FILTER (WHERE l.qty > 0), 0) AS sold, coalesce(-sum(l.qty) FILTER (WHERE l.qty < 0), 0) AS returned,
		coalesce(sum(l.gross) FILTER (WHERE l.qty > 0), 0) AS sold_amount, coalesce(-sum(l.gross) FILTER (WHERE l.qty < 0), 0) AS returned_amount,
		sum(l.discount) AS discount, sum(l.gross - l.discount) AS revenue,
		coalesce(sum(l.gross - l.discount - l.cost), 0) AS profit, sum(l.missing_cost) AS missing
	FROM ` + salesLinesName + ` l
	GROUP BY l.variant_id
),
` + groupedName + ` AS (
	SELECT ` + sellerLevelSQL[p.Level].cols + `, sum(x.sold)::bigint AS sold, sum(x.returned)::bigint AS returned,
		sum(x.sold_amount)::bigint AS sold_amount, sum(x.returned_amount)::bigint AS returned_amount, sum(x.discount)::bigint AS discount,
		sum(x.revenue)::bigint AS revenue, sum(x.profit)::bigint AS profit, sum(x.missing)::bigint AS missing
	FROM ` + soldName + ` x
	CROSS JOIN LATERAL (
		SELECT * FROM catalog.variants_v sv WHERE sv.seller_id = ` + b.Arg(s.SellerID) + ` AND sv.variant_id = x.variant_id LIMIT 1
	) v
	WHERE true` + sellerFilter(s, p, b) + `
	GROUP BY 1, 2, 3, 4, 5, 6
),
` + sellersName + ` AS MATERIALIZED (
	SELECT g.*, h.on_hand FROM ` + groupedName + ` g
	` + sellerStockSQL(s, p, b) + `
)
SELECT 0::bigint AS pos, count(*) AS n, '00000000-0000-0000-0000-000000000000'::uuid AS product_id, NULL::uuid AS variant_id,
	'' AS code, '' AS name, '' AS color, '' AS size, ` + onHand + `::bigint, coalesce(sum(r.sold), 0)::bigint,
	coalesce(sum(r.returned), 0)::bigint, coalesce(sum(r.sold_amount), 0)::bigint, coalesce(sum(r.returned_amount), 0)::bigint,
	coalesce(sum(r.discount), 0)::bigint, coalesce(sum(r.revenue), 0)::bigint, coalesce(sum(r.profit), 0)::bigint,
	coalesce(sum(r.missing), 0)::bigint
FROM ` + sellersName + `
UNION ALL
(SELECT row_number() OVER (ORDER BY ` + sellerSortSQL[p.Sort] + dir + `, r.code COLLATE "C", r.product_id, r.variant_id), 0, r.product_id, r.variant_id,
	r.code, r.name, r.color, r.size, r.on_hand, r.sold, r.returned, r.sold_amount, r.returned_amount, r.discount, r.revenue, r.profit,
	r.missing
FROM ` + sellersName + `
ORDER BY 1
LIMIT ` + b.Arg(p.Limit) + ` OFFSET ` + b.Arg(p.Offset) + `)
ORDER BY pos`, nil
}

// sellerRecord là một dòng của sellersSQL, thứ tự trường theo thứ tự cột.
type sellerRecord struct {
	Pos, Count int64
	SellerRow
}

// sellerRows chạy câu của bán chạy.
func sellerRows(ctx context.Context, tx pgx.Tx, s DataScope, p SellersParams) ([]sellerRecord, error) {
	build := func(s DataScope, _ Period, b *sqlBuilder) (string, error) { return sellersSQL(s, p, b) }
	return dashboardQuery(ctx, tx, s, p.Period, build, "bán chạy theo hàng đã giao", pgx.RowToStructByPos[sellerRecord])
}
