package reporting

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries"
)

// sourceFunnelSQL dựng câu của báo cáo kênh bán: cùng tập đơn (reportOrdersFrom) và cùng cột với ma trận trạng thái, chia
// theo kênh và nguồn đơn; thêm bộ lọc Page, nguồn, kênh.
func sourceFunnelSQL(s DataScope, p FunnelParams, b *sqlBuilder) (string, error) {
	column, err := queries.ReportColumnExpr()
	if err != nil {
		return "", fmt.Errorf("cột báo cáo: %w", err)
	}
	from, err := reportOrdersFrom(s, p.Period, p.Basis, p.WarehouseIDs, b)
	if err != nil {
		return "", err
	}
	if len(p.PageIDs) > 0 {
		from += "\n\tAND o.channel_account_id = ANY(" + b.Arg(p.PageIDs) + "::uuid[])"
	}
	if len(p.SourceIDs) > 0 {
		from += "\n\tAND o.traffic_source_id = ANY(" + b.Arg(p.SourceIDs) + "::uuid[])"
	}
	if len(p.Channels) > 0 {
		from += "\n\tAND o.channel = ANY(" + b.Arg(p.Channels) + "::text[])"
	}
	return `SELECT g.channel, g.source_id,
	coalesce((SELECT ts.name FROM ord.traffic_sources_v ts WHERE ts.id = g.source_id), ''), g.col, g.n, g.amount
FROM (
SELECT coalesce(o.channel, '` + UnknownKey + `') AS channel, o.traffic_source_id AS source_id, ` + column + ` AS col,
	count(*)::bigint AS n, coalesce(sum(o.subtotal - o.discount_total), 0)::bigint AS amount
` + from + `
GROUP BY 1, 2, 3) g
ORDER BY 1, 2, 4`, nil
}

// funnelCells chạy câu của báo cáo kênh bán.
func funnelCells(ctx context.Context, tx pgx.Tx, s DataScope, p FunnelParams) ([]funnelCell, error) {
	build := func(s DataScope, _ Period, b *sqlBuilder) (string, error) { return sourceFunnelSQL(s, p, b) }
	return dashboardQuery(ctx, tx, s, p.Period, build, "kênh bán và nguồn", func(r pgx.CollectableRow) (funnelCell, error) {
		var x funnelCell
		err := r.Scan(&x.Channel, &x.SourceID, &x.Name, &x.Column, &x.Cell.Orders, &x.Cell.Amount)
		return x, err //nolint:wrapcheck // dashboardQuery bọc
	})
}
