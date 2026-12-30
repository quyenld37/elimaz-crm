package reporting

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// ledgerSQL dựng câu của sổ doanh thu, mỗi chứng từ một dòng, cũ nhất trước. Hai phần:
//
// Phần một gom sales_lines theo chứng từ (đơn ở dòng bán, phiếu trả ở dòng trả). Tiền là gross − discount của các dòng
// hàng, đúng Doanh thu của báo cáo Doanh thu theo thời gian. Phạm vi Page đã lọc trong sales_lines; ở đây tra lại đơn theo
// id để lấy số hiệu, kênh, phí ship khách trả, và nhắc lại người bán, loại đơn, đơn chưa xóa như mọi câu đọc đơn.
//
// Phần hai là lần giao đã bị đảo (đơn rời Thành công về Đã xác nhận: hãng báo giao rồi báo hoàn, hay nhân viên sửa).
// sales_lines không còn coi lần giao đó là bán, nên báo cáo Doanh thu sửa lại tháng đã giao. Sổ kế toán thì không sửa
// tháng đã qua: lần giao bị đảo vẫn là một dòng bán ở ngày giao, và lần đảo là một dòng trừ (reversal) ở ngày đảo, cùng số
// tiền hàng và phí ship. Tiền là cả đơn: đơn giao một phần, đơn đã có phiếu khách trả không đảo được (fulfillment chặn).
// Thứ tự hai sự kiện của một đơn xét theo id (uuidv7 tăng theo lúc ghi), vì occurred_at có thể trùng nhau.
func ledgerSQL(s DataScope, p LedgerParams, b *sqlBuilder) (string, error) {
	if err := checkSalesLines(s, p.Period); err != nil {
		return "", err
	}
	lines := salesLinesSQL(s, p.Period, nil, b)
	channel := ""
	if len(p.Channels) > 0 {
		channel = "\nWHERE x.channel = ANY(" + b.Arg(p.Channels) + "::text[])"
	}
	const sign = "(CASE WHEN ev.to_status = 'delivered' THEN 1 ELSE -1 END)"
	return "WITH " + lines + `
SELECT x.id, x.kind, x.code, x.day, x.channel, x.order_id, x.amount, x.shipping
FROM (
	SELECT coalesce(a.return_id, a.order_id) AS id,
		(CASE WHEN a.return_id IS NULL THEN '` + LedgerSale + `' ELSE '` + LedgerReturn + `' END) AS kind,
		coalesce(r.code, o.code) AS code, a.day, o.channel, coalesce(r.return_order_id, a.order_id) AS order_id, a.amount,
		(CASE WHEN a.return_id IS NULL THEN o.shipping_fee_charged ELSE 0 END)::bigint AS shipping
	FROM (
		SELECT l.order_id, l.return_id, min(l.day) AS day, sum(l.gross - l.discount)::bigint AS amount
		FROM ` + salesLinesName + ` l
		GROUP BY l.order_id, l.return_id) a
	CROSS JOIN LATERAL (
		SELECT oo.code, oo.channel, oo.shipping_fee_charged FROM ord.orders_v oo
		WHERE oo.id = a.order_id AND oo.seller_id = ` + b.Arg(s.SellerID) + ` AND oo.order_type IN ('ship', 'exchange')
			AND oo.deleted_at IS NULL LIMIT 1) o
	LEFT JOIN ord.returns_v r ON r.id = a.return_id
	UNION ALL
	SELECT ev.id, (CASE WHEN ev.to_status = 'delivered' THEN '` + LedgerSale + `' ELSE '` + LedgerReversal + `' END),
		o.code, to_char((ev.occurred_at AT TIME ZONE 'UTC') + interval '7 hours', 'YYYY-MM-DD'), o.channel, o.id,
		` + sign + ` * g.goods, ` + sign + ` * o.shipping_fee_charged
	FROM ord.order_status_history_v ev
	` + salesOrderSQL(s, nil, b) + `
	CROSS JOIN LATERAL (
		SELECT coalesce(sum(oi.net_amount), 0)::bigint AS goods FROM ord.order_items_v oi
		WHERE oi.order_id = o.id AND oi.seller_id = o.seller_id) g
	WHERE ev.occurred_at >= ` + b.Arg(p.Period.Start) + ` AND ev.occurred_at < ` + b.Arg(p.Period.End) + `
		AND ((ev.to_status = 'confirmed' AND ev.from_status = 'delivered')
			OR (ev.to_status = 'delivered' AND ev.from_status <> 'delivered' AND EXISTS (
				SELECT 1 FROM ord.order_status_history_v later
				WHERE later.order_id = ev.order_id AND later.to_status = 'confirmed' AND later.from_status = 'delivered'
					AND later.id > ev.id)))
) x` + channel + `
ORDER BY x.day, x.code, x.kind DESC, x.id`, nil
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
