package reporting

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// ledgerSQL dựng câu của sổ doanh thu: gom sales_lines theo chứng từ (đơn ở dòng bán, phiếu trả ở dòng trả), mỗi chứng từ
// một dòng, cũ nhất trước. Tiền là gross − discount của các dòng hàng, đúng Doanh thu của báo cáo Doanh thu theo thời gian.
// Phạm vi Page đã lọc trong sales_lines; ở đây tra lại đơn theo id để lấy số hiệu, kênh, phí ship khách trả, và nhắc lại
// người bán, loại đơn, đơn chưa xóa như mọi câu đọc đơn.
func ledgerSQL(s DataScope, p LedgerParams, b *sqlBuilder) (string, error) {
	if err := checkSalesLines(s, p.Period); err != nil {
		return "", err
	}
	lines := salesLinesSQL(s, p.Period, nil, b)
	channel := ""
	if len(p.Channels) > 0 {
		channel = "\nWHERE o.channel = ANY(" + b.Arg(p.Channels) + "::text[])"
	}
	return "WITH " + lines + `
SELECT coalesce(a.return_id, a.order_id), (CASE WHEN a.return_id IS NULL THEN '` + LedgerSale + `' ELSE '` + LedgerReturn + `' END),
	coalesce(r.code, o.code), a.day, o.channel, coalesce(r.return_order_id, a.order_id), a.amount,
	(CASE WHEN a.return_id IS NULL THEN o.shipping_fee_charged ELSE 0 END)::bigint
FROM (
	SELECT l.order_id, l.return_id, min(l.day) AS day, sum(l.gross - l.discount)::bigint AS amount
	FROM ` + salesLinesName + ` l
	GROUP BY l.order_id, l.return_id) a
CROSS JOIN LATERAL (
	SELECT oo.code, oo.channel, oo.shipping_fee_charged FROM ord.orders_v oo
	WHERE oo.id = a.order_id AND oo.seller_id = ` + b.Arg(s.SellerID) + ` AND oo.order_type IN ('ship', 'exchange')
		AND oo.deleted_at IS NULL LIMIT 1) o
LEFT JOIN ord.returns_v r ON r.id = a.return_id` + channel + `
ORDER BY a.day, 3, 1`, nil
}

// ledgerRows chạy câu của sổ; thuế chưa tính (foldLedger).
func ledgerRows(ctx context.Context, tx pgx.Tx, s DataScope, p LedgerParams) ([]LedgerRow, error) {
	build := func(s DataScope, _ Period, b *sqlBuilder) (string, error) { return ledgerSQL(s, p, b) }
	return dashboardQuery(ctx, tx, s, p.Period, build, "sổ doanh thu", func(r pgx.CollectableRow) (LedgerRow, error) {
		var row LedgerRow
		err := r.Scan(&row.ID, &row.Kind, &row.Code, &row.Day, &row.Channel, &row.OrderID, &row.Amount, &row.Shipping)
		return row, err //nolint:wrapcheck // dashboardQuery bọc
	})
}
