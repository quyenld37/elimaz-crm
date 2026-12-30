package reporting

import (
	"context"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries/orderview"
)

// revenueSQL dựng câu của Doanh thu theo thời gian: cộng sales_lines, phí trả hàng (returnFeesSQL) và Đơn đặt theo ngày hay tháng giờ VN, mới nhất trước.
// Đơn đặt là tiền hàng sau giảm giá của đơn giao hàng và đơn thay thế khi đổi hàng tạo trong kỳ, bỏ đơn thất bại, hủy, đang hoàn, đã hoàn
// (cột báo cáo thuộc orderview.ReportLost; riêng cột Hết hàng giữ đơn đang chờ hàng), trừ hàng trả của phiếu khách trả, phiếu đổi tạo trong
// kỳ của các đơn được tính như vậy. Đúng số thật của Nhanh (đối trọn hai tháng 28/12/2026), khác chú thích của Nhanh ở chỗ không gồm Thất bại.
// Mỗi đơn, mỗi phiếu trả của sales_lines gộp một dòng để tách Tiêu điểm khỏi Chiết khấu (pointsSQL).
func revenueSQL(s DataScope, p RevenueParams, b *sqlBuilder) (string, error) {
	if err := checkSalesLines(s, p.Period); err != nil {
		return "", err
	}
	if err := checkRevenueGroup(p.GroupBy); err != nil {
		return "", err
	}
	created, _, err := matrixKeySQL(p.GroupBy, orderview.DateCreated)
	if err != nil {
		return "", err
	}
	column, orders, err := reportOrdersFrom(s, p.Period, orderview.DateCreated, p.WarehouseIDs, b, "ship", "exchange")
	if err != nil {
		return "", err
	}
	kept := []string{string(orderview.ReportOutOfStock)}
	for _, c := range orderview.ReportColumns() {
		if !orderview.ReportLost(c) && c != orderview.ReportFailed {
			kept = append(kept, string(c))
		}
	}
	placed := ` AND o.status <> 'cancelled' AND (` + column + `) = ANY(` + b.Arg(kept) + `::text[])`
	key, feeKey, returned := "l.day", "f.day", "to_char((ev.created_at AT TIME ZONE 'UTC') + interval '7 hours', 'YYYY-MM-DD')"
	if p.GroupBy == RowByMonth {
		key, feeKey, returned = "left(l.day, 7)", "left(f.day, 7)", "left("+returned+", 7)"
	}
	return "WITH " + salesLinesSQL(s, p.Period, p.WarehouseIDs, b) + `
SELECT x.k, sum(x.placed)::bigint, sum(x.delivered)::bigint, sum(x.discount - x.points)::bigint, sum(x.points)::bigint,
	coalesce(sum(x.cost), 0)::bigint, coalesce(sum(x.priced), 0)::bigint, sum(x.missing)::bigint, sum(x.fee)::bigint
FROM (
	SELECT ` + key + ` AS k, 0::bigint AS placed, l.gross AS delivered, l.discount, l.cost, l.priced, l.missing,
		0::bigint AS fee, ` + pointsSQL(s, b) + ` AS points
	FROM (SELECT day, order_id, return_id, sum(gross)::bigint AS gross, sum(discount)::bigint AS discount, sum(cost)::bigint AS cost,
			sum(CASE WHEN cost IS NOT NULL THEN gross - discount END)::bigint AS priced, sum(missing_cost)::bigint AS missing
		FROM ` + salesLinesName + ` GROUP BY day, order_id, return_id) l
	UNION ALL
	SELECT ` + feeKey + `, 0, 0, 0, NULL, NULL, 0, f.fee, 0 FROM (` + returnFeesSQL(s, p.Period, p.WarehouseIDs, b) + `) f
	UNION ALL
	SELECT ` + created + `, o.subtotal - o.discount_total, 0, 0, NULL, NULL, 0, 0, 0
	` + orders + placed + `
	UNION ALL
	SELECT ` + returned + `, -g.goods, 0, 0, NULL, NULL, 0, 0, 0
	` + returnGoodsSQL(s, p.Period, "ev.created_at", p.WarehouseIDs, b) + ` AND ev.kind IN ('customer_return', 'exchange')` + placed + `
) x
GROUP BY x.k
ORDER BY x.k DESC`, nil
}

// revenueRows chạy câu của Doanh thu.
func revenueRows(ctx context.Context, tx pgx.Tx, s DataScope, p RevenueParams) ([]revenueSums, error) {
	build := func(s DataScope, _ Period, b *sqlBuilder) (string, error) { return revenueSQL(s, p, b) }
	return dashboardQuery(ctx, tx, s, p.Period, build, "doanh thu theo thời gian", pgx.RowToStructByPos[revenueSums])
}
