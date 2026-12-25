package reporting

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// overviewSQL dựng câu của Tổng quan: đơn giao hàng (order_type ship) chưa xóa của người bán s.SellerID, trong phạm vi
// Page của s, tạo từ đầu kỳ trước tới hết kỳ đang xem (hai kỳ liền nhau), không điều kiện trạng thái; nhóm theo ngày giờ
// VN của lúc tạo (cộng 7 giờ trên giờ UTC như dayBranch) và kênh. Số lượng cộng trong LATERAL của từng đơn nên đơn nhiều
// dòng hàng không bị nhân tiền; giá vốn cộng cùng chỗ, chỉ nối inventory.variant_costs_v khi p.SeeCost. Lọc
// kho chỉ thêm điều kiện, không thay phạm vi Page.
func overviewSQL(s DataScope, p OverviewParams, b *sqlBuilder) (string, error) {
	if s.SellerID == uuid.Nil {
		return "", fmt.Errorf("tổng quan thiếu người bán: %w", ErrBadParams)
	}
	if p.Period.IsZero() || !p.Period.Start.Before(p.Period.End) {
		return "", fmt.Errorf("tổng quan thiếu kỳ: %w", ErrBadParams)
	}
	conds := "o.seller_id = " + b.Arg(s.SellerID) + ` AND o.order_type = 'ship' AND o.deleted_at IS NULL
	AND o.created_at >= ` + b.Arg(PreviousPeriod(p.Period).Start) + " AND o.created_at < " + b.Arg(p.Period.End)
	conds += pageWarehouseConds(s, p.WarehouseIDs, b)
	cost, join := "NULL::bigint AS cost, NULL::bigint AS lines, NULL::bigint AS missing", ""
	if p.SeeCost {
		cost = `sum(oi.quantity::bigint * c.avg_cost) AS cost, count(c.avg_cost) AS lines,
	count(*) FILTER (WHERE c.avg_cost IS NULL) AS missing`
		join = "\n\tLEFT JOIN inventory.variant_costs_v c ON c.variant_id = oi.variant_id"
	}
	return `SELECT to_char((o.created_at AT TIME ZONE 'UTC') + interval '7 hours', 'YYYY-MM-DD'),
	coalesce(o.channel, ` + b.Arg(UnknownKey) + `::text), coalesce(sum(o.subtotal - o.discount_total), 0)::bigint,
	count(*)::bigint, coalesce(sum(i.items), 0)::bigint,
	coalesce(sum(i.cost), 0)::bigint, coalesce(sum(i.lines), 0)::bigint, coalesce(sum(i.missing), 0)::bigint
FROM ord.orders_v o
CROSS JOIN LATERAL (SELECT sum(oi.quantity) AS items, ` + cost + `
	FROM ord.order_items_v oi` + join + `
	WHERE oi.seller_id = o.seller_id AND oi.order_id = o.id) i
WHERE ` + conds + `
GROUP BY 1, 2
ORDER BY 1, 2`, nil
}

// pageWarehouseConds là điều kiện (bí danh o, mở đầu bằng AND) phạm vi Page của s và các kho đã lọc (rỗng: mọi kho); người
// không có Page nào không thấy đơn nào.
func pageWarehouseConds(s DataScope, warehouses []uuid.UUID, b *sqlBuilder) string {
	conds := ""
	if !s.AllPages {
		conds += "\n\tAND o.channel_account_id = ANY(" + b.Arg(append([]uuid.UUID{}, s.PageIDs...)) + "::uuid[])" // nil → mảng rỗng, không NULL
	}
	if len(warehouses) > 0 {
		conds += "\n\tAND o.warehouse_id = ANY(" + b.Arg(warehouses) + "::uuid[])"
	}
	return conds
}

// overviewRows chạy câu của Tổng quan.
func overviewRows(ctx context.Context, tx pgx.Tx, s DataScope, p OverviewParams) ([]overviewRow, error) {
	build := func(s DataScope, _ Period, b *sqlBuilder) (string, error) { return overviewSQL(s, p, b) }
	return dashboardQuery(ctx, tx, s, p.Period, build, "tổng quan theo kênh", func(r pgx.CollectableRow) (overviewRow, error) {
		var x overviewRow
		err := r.Scan(&x.Day, &x.Channel, &x.Trio.Revenue, &x.Trio.Orders, &x.Trio.Items, &x.Cost.Total, &x.Cost.Lines, &x.Cost.Missing)
		return x, err //nolint:wrapcheck // dashboardQuery bọc
	})
}
