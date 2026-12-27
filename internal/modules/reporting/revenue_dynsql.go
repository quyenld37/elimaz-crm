package reporting

import (
	"context"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries/orderview"
)

// revenueSQL dựng câu của Doanh thu theo thời gian: cộng sales_lines, phí trả hàng (returnFeesSQL) và Đơn đặt theo ngày hay tháng giờ VN, mới nhất trước.
// Đơn đặt là tiền hàng trước giảm (subtotal) của đơn giao hàng và đơn thay thế khi đổi hàng tạo trong kỳ, bỏ đơn hủy, đang hoàn, đã hoàn (cột báo cáo thuộc
// orderview.ReportLost; riêng cột Hết hàng giữ đơn đang chờ hàng), trừ tiền hàng khách trả nhận trong kỳ.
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
		if !orderview.ReportLost(c) {
			kept = append(kept, string(c))
		}
	}
	key, feeKey := "l.day", "f.day"
	if p.GroupBy == RowByMonth {
		key, feeKey = "left(l.day, 7)", "left(f.day, 7)"
	}
	return "WITH " + salesLinesSQL(s, p.Period, p.WarehouseIDs, b) + `
SELECT x.k, sum(x.placed)::bigint, sum(x.delivered)::bigint, sum(x.discount)::bigint, coalesce(sum(x.cost), 0)::bigint,
	coalesce(sum(x.priced), 0)::bigint, sum(x.missing)::bigint, sum(x.fee)::bigint
FROM (
	SELECT ` + key + ` AS k, (CASE WHEN l.qty < 0 THEN l.gross ELSE 0 END)::bigint AS placed, l.gross AS delivered, l.discount,
		l.cost, (CASE WHEN l.cost IS NOT NULL THEN l.gross - l.discount END) AS priced, l.missing_cost AS missing, 0::bigint AS fee
	FROM ` + salesLinesName + ` l
	UNION ALL
	SELECT ` + feeKey + `, 0, 0, 0, NULL, NULL, 0, f.fee FROM (` + returnFeesSQL(s, p.Period, p.WarehouseIDs, b) + `) f
	UNION ALL
	SELECT ` + created + `, o.subtotal, 0, 0, NULL, NULL, 0, 0
	` + orders + ` AND o.status <> 'cancelled' AND (` + column + `) = ANY(` + b.Arg(kept) + `::text[])
) x
GROUP BY x.k
ORDER BY x.k DESC`, nil
}

// revenueRows chạy câu của Doanh thu.
func revenueRows(ctx context.Context, tx pgx.Tx, s DataScope, p RevenueParams) ([]revenueSums, error) {
	build := func(s DataScope, _ Period, b *sqlBuilder) (string, error) { return revenueSQL(s, p, b) }
	return dashboardQuery(ctx, tx, s, p.Period, build, "doanh thu theo thời gian", pgx.RowToStructByPos[revenueSums])
}
