package reporting

import (
	"context"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries/orderview"
)

// sourceFunnelSQL dựng câu của báo cáo kênh bán: cùng tập đơn (reportOrdersFrom) và cùng cột với ma trận trạng thái, chia
// theo kênh và nguồn đơn; thêm bộ lọc Page, nguồn, kênh. Thêm các dòng returned: tiền phiếu khách trả của đơn giao hàng, về kênh và
// nguồn của đơn gốc, bỏ đơn gốc đã nằm trong Đơn hoàn hủy; cột delivered là phiếu kho đã nhận, rỗng là chưa nhận. Ngày của phiếu: ngày tạo phiếu với cơ sở ngày tạo, ngày kho
// nhận với cơ sở ngày giao; phiếu trả không có ngày gửi hãng (Nhanh cũng không có cơ sở này) nên không có dòng nào.
func sourceFunnelSQL(s DataScope, p FunnelParams, b *sqlBuilder) (string, error) {
	column, from, err := reportOrdersFrom(s, p.Period, p.Basis, p.WarehouseIDs, b, "ship")
	if err != nil {
		return "", err
	}
	conds := ""
	if len(p.PageIDs) > 0 {
		conds += "\n\tAND o.channel_account_id = ANY(" + b.Arg(p.PageIDs) + "::uuid[])"
	}
	if len(p.SourceIDs) > 0 {
		conds += "\n\tAND o.traffic_source_id = ANY(" + b.Arg(p.SourceIDs) + "::uuid[])"
	}
	if len(p.Channels) > 0 {
		conds += "\n\tAND o.channel = ANY(" + b.Arg(p.Channels) + "::text[])"
	}
	var lost []string
	for _, c := range orderview.ReportColumns() {
		if orderview.ReportLost(c) {
			lost = append(lost, string(c))
		}
	}
	returns := ""
	if at := map[DateBasis]string{orderview.DateCreated: "ev.created_at", orderview.DateDelivered: "ev.received_at"}[p.Basis]; at != "" {
		returns = `
UNION ALL
SELECT coalesce(o.channel, '` + UnknownKey + `'), o.traffic_source_id, true, CASE WHEN ev.received_at IS NULL THEN '' ELSE 'delivered' END,
	0::bigint, sum(g.goods)::bigint
	` + returnGoodsSQL(s, p.Period, at, p.WarehouseIDs, b) + ` AND ev.kind = 'customer_return' AND o.order_type = 'ship'
	AND (` + column + `) <> ALL(` + b.Arg(lost) + `::text[])` + conds + `
GROUP BY 1, 2, 4`
	}
	return `SELECT g.channel, g.source_id,
	coalesce((SELECT ts.name FROM ord.traffic_sources_v ts WHERE ts.id = g.source_id), ''), g.returned, g.col, g.n, g.amount
FROM (
SELECT coalesce(o.channel, '` + UnknownKey + `') AS channel, o.traffic_source_id AS source_id, false AS returned, ` + column + ` AS col,
	count(*)::bigint AS n, coalesce(sum(o.subtotal - o.discount_total), 0)::bigint AS amount
` + from + conds + `
GROUP BY 1, 2, 4` + returns + `) g
ORDER BY 1, 2, 4, 5`, nil
}

// funnelCells chạy câu của báo cáo kênh bán.
func funnelCells(ctx context.Context, tx pgx.Tx, s DataScope, p FunnelParams) ([]funnelCell, error) {
	build := func(s DataScope, _ Period, b *sqlBuilder) (string, error) { return sourceFunnelSQL(s, p, b) }
	return dashboardQuery(ctx, tx, s, p.Period, build, "kênh bán và nguồn", func(r pgx.CollectableRow) (funnelCell, error) {
		var x funnelCell
		err := r.Scan(&x.Channel, &x.SourceID, &x.Name, &x.Returned, &x.Column, &x.Cell.Orders, &x.Cell.Amount)
		return x, err //nolint:wrapcheck // dashboardQuery bọc
	})
}
