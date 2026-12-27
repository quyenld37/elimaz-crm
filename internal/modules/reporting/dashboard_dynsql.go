package reporting

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

// dashboardCell là một ô số của tổng quan: Metric và cơ sở ngày mà orderSet dựng tập của ô.
type dashboardCell struct {
	m     Metric
	basis Basis
}

// dashboardCellSet: mọi ô số của tổng quan (Delivered, Returned theo ngày hoàn tất; các ô còn lại theo ngày lên đơn hay
// không theo kỳ).
//
//nolint:gochecknoglobals // bảng hằng chỉ đọc
var dashboardCellSet = []dashboardCell{
	{MetricPlaced, BasisPlaced},
	{MetricPlacedActive, BasisPlaced},
	{MetricCancelled, BasisPlaced},
	{MetricDelivered, BasisCompleted},
	{MetricReturned, BasisCompleted},
	{MetricCustomerReturned, BasisPlaced},
	{MetricPendingConfirm, BasisPlaced},
	{MetricPendingShip, BasisPlaced},
	{MetricCancelRequested, BasisPlaced},
}

// dashboardDaySet: hai tập của ByDay (đơn lên chưa hủy theo ngày lên, giao thành công theo ngày giao).
//
//nolint:gochecknoglobals // bảng hằng chỉ đọc
var dashboardDaySet = []dashboardCell{{MetricPlacedActive, BasisPlaced}, {MetricDelivered, BasisCompleted}}

// cellBranch là một nhánh của câu ô số: tập order_set (thân từ orderSetSelect), rồi Metric, kênh (rỗng → unknown), số
// đơn, doanh số, ship, tiền hoàn; %s lần lượt: thân tập, tham số Metric, tham số khóa unknown, cột tiền hoàn, phần nối.
const cellBranch = `(WITH order_set AS (
	%s
)
	SELECT %s::text, coalesce(os.channel, %s::text), count(*)::bigint, coalesce(sum(os.goods_amount), 0)::bigint,
		coalesce(sum(os.shipping_fee_charged), 0)::bigint, %s
	FROM order_set os%s
	GROUP BY 2)`

// placedTrioBranch là nhánh chung của ba ô Placed, Active, Cancelled (cùng một tập đơn lên trong kỳ; Active, Cancelled
// chỉ khác điều kiện trạng thái hiện tại của đơn, đúng quy tắc metricRules): quét tập một lần (order_set), nhóm theo kênh
// với số FILTER, rồi tách thành ba hàng (Metric, kênh); kênh không có đơn của ô thì không có hàng, như nhánh riêng.
// Tham số: %s thân tập, %[2]s Metric placed, %[3]s khóa unknown, %[4]s Metric placed_active, %[5]s Metric cancelled.
const placedTrioBranch = `(WITH order_set AS (
	%s
), g AS (
	SELECT coalesce(os.channel, %[3]s::text) AS ch,
		count(*)::bigint AS n, coalesce(sum(os.goods_amount), 0)::bigint AS gs, coalesce(sum(os.shipping_fee_charged), 0)::bigint AS ss,
		count(*) FILTER (WHERE os.status <> 'cancelled')::bigint AS an,
		coalesce(sum(os.goods_amount) FILTER (WHERE os.status <> 'cancelled'), 0)::bigint AS ag,
		coalesce(sum(os.shipping_fee_charged) FILTER (WHERE os.status <> 'cancelled'), 0)::bigint AS asum,
		count(*) FILTER (WHERE os.status = 'cancelled')::bigint AS cn,
		coalesce(sum(os.goods_amount) FILTER (WHERE os.status = 'cancelled'), 0)::bigint AS cg,
		coalesce(sum(os.shipping_fee_charged) FILTER (WHERE os.status = 'cancelled'), 0)::bigint AS cs
	FROM order_set os
	GROUP BY 1
)
	SELECT %[2]s::text, g.ch, g.n, g.gs, g.ss, 0::bigint FROM g
	UNION ALL SELECT %[4]s::text, g.ch, g.an, g.ag, g.asum, 0::bigint FROM g WHERE g.an > 0
	UNION ALL SELECT %[5]s::text, g.ch, g.cn, g.cg, g.cs, 0::bigint FROM g WHERE g.cn > 0)`

// dayBranch là một nhánh của câu theo ngày: tập order_set, Metric, ngày giờ VN của mốc (UTC+7 cố định như reporting.VN),
// số đơn, doanh số, ship; %s lần lượt: thân tập, tham số Metric.
const dayBranch = `(WITH order_set AS (
	%s
)
	SELECT %s::text, to_char((os.event_at AT TIME ZONE 'UTC') + interval '7 hours', 'YYYY-MM-DD'), count(*)::bigint,
		coalesce(sum(os.goods_amount), 0)::bigint, coalesce(sum(os.shipping_fee_charged), 0)::bigint
	FROM order_set os
	GROUP BY 2)`

// hourBranch là câu theo giờ: tập order_set của ô Active, giờ VN (UTC+7 cố định như dayBranch) của mốc lên đơn, số
// đơn, doanh số, ship; %s: thân tập.
const hourBranch = `WITH order_set AS (
	%s
)
	SELECT extract(hour FROM (os.event_at AT TIME ZONE 'UTC') + interval '7 hours')::int, count(*)::bigint,
		coalesce(sum(os.goods_amount), 0)::bigint, coalesce(sum(os.shipping_fee_charged), 0)::bigint
	FROM order_set os
	GROUP BY 1`

// dashboardSQL dựng một câu cho mọi ô số: mỗi ô một nhánh cellBranch nối UNION ALL (riêng ba ô Placed, Active, Cancelled
// chung một nhánh placedTrioBranch: cùng một tập đơn), tập của nhánh dựng bằng orderSetSelect (thân của orderSet) với
// Metric của ô. Nhánh customer_returned cộng thêm tiền hoàn của các phiếu khách
// trả nhận trong kỳ (cùng điều kiện anchorSQL của tập).
func dashboardSQL(s DataScope, p Period, b *sqlBuilder) (string, error) {
	return cellsSQL(dashboardCellSet, s, p, b)
}

// returnRateCellSet: hai ô của tỷ lệ hoàn 30 ngày (theo ngày hoàn tất, cùng tập với ô Delivered, Returned).
//
//nolint:gochecknoglobals // bảng hằng chỉ đọc
var returnRateCellSet = []dashboardCell{{MetricDelivered, BasisCompleted}, {MetricReturned, BasisCompleted}}

// returnRateSQL dựng câu của tỷ lệ hoàn: chỉ hai nhánh của returnRateCellSet.
func returnRateSQL(s DataScope, p Period, b *sqlBuilder) (string, error) {
	return cellsSQL(returnRateCellSet, s, p, b)
}

// cellsSQL nối các nhánh của set bằng UNION ALL (xem dashboardSQL).
func cellsSQL(set []dashboardCell, s DataScope, p Period, b *sqlBuilder) (string, error) {
	parts := make([]string, 0, len(set))
	for _, c := range set {
		if c.m == MetricPlacedActive || c.m == MetricCancelled {
			continue // cùng tập với MetricPlaced: một lần quét cho ba ô (placedTrioBranch)
		}
		sel, err := orderSetSelect(s, OrderFilter{Period: p, Basis: c.basis}, c.m, nil, b)
		if err != nil {
			return "", err
		}
		if c.m == MetricPlaced {
			parts = append(parts, fmt.Sprintf(placedTrioBranch, sel, b.Arg(string(MetricPlaced)), b.Arg(UnknownKey),
				b.Arg(string(MetricPlacedActive)), b.Arg(string(MetricCancelled))))
			continue
		}
		refund, join := "0::bigint", ""
		if c.m == MetricCustomerReturned {
			a := anchorSQL[anchorCustomerReturn]
			refund = "coalesce(sum(rf.amount), 0)::bigint"
			// Tiền hàng của các dòng trả, không phải số trả khách của phiếu (đã trừ phí trả hàng, ADR-52).
			join = "\n\tLEFT JOIN LATERAL (SELECT sum(rl.refund_amount) AS amount FROM " + a.from +
				" JOIN ord.return_items_v rl ON rl.return_id = ev.id WHERE ev.order_id = os.order_id AND " + a.cond + " AND " + a.at + " >= " + b.Arg(p.Start) +
				" AND " + a.at + " < " + b.Arg(p.End) + ") rf ON true"
		}
		parts = append(parts, fmt.Sprintf(cellBranch, sel, b.Arg(string(c.m)), b.Arg(UnknownKey), refund, join))
	}
	return strings.Join(parts, "\nUNION ALL\n"), nil
}

// dashboardDaySQL dựng câu của ByDay: hai nhánh dayBranch (dashboardDaySet) nhóm theo ngày giờ VN của mốc.
func dashboardDaySQL(s DataScope, p Period, b *sqlBuilder) (string, error) {
	parts := make([]string, 0, len(dashboardDaySet))
	for _, c := range dashboardDaySet {
		sel, err := orderSetSelect(s, OrderFilter{Period: p, Basis: c.basis}, c.m, nil, b)
		if err != nil {
			return "", err
		}
		parts = append(parts, fmt.Sprintf(dayBranch, sel, b.Arg(string(c.m))))
	}
	return strings.Join(parts, "\nUNION ALL\n"), nil
}

// activeSetSQL dựng câu dùng tập đơn lên chưa hủy của kỳ p (MetricPlacedActive, cùng tập với ô Active, cùng phạm vi người
// xem): branch là câu có đúng một %s cho thân tập (hourBranch, profitBranch).
func activeSetSQL(branch string, s DataScope, p Period, b *sqlBuilder) (string, error) {
	sel, err := orderSetSelect(s, OrderFilter{Period: p, Basis: BasisPlaced}, MetricPlacedActive, nil, b)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf(branch, sel), nil
}

// dashboardHourSQL dựng câu theo giờ của kỳ p (xem activeSetSQL).
func dashboardHourSQL(s DataScope, p Period, b *sqlBuilder) (string, error) {
	return activeSetSQL(hourBranch, s, p, b)
}

// hourRow là một dòng của câu theo giờ.
type hourRow struct {
	Hour    int
	Amounts Amounts
}

// dashboardHours chạy câu theo giờ và dựng đủ 24 giờ.
func dashboardHours(ctx context.Context, tx pgx.Tx, s DataScope, p Period) ([]HourRow, error) {
	rows, err := dashboardQuery(ctx, tx, s, p, dashboardHourSQL, "tổng quan theo giờ", func(r pgx.CollectableRow) (hourRow, error) {
		var h hourRow
		err := r.Scan(&h.Hour, &h.Amounts.Orders, &h.Amounts.GoodsAmount, &h.Amounts.ShippingFeeCharged)
		return h, err //nolint:wrapcheck // dashboardQuery bọc
	})
	if err != nil {
		return nil, err
	}
	return fillHours(rows), nil
}

// dashboardCells chạy câu ô số.
func dashboardCells(ctx context.Context, tx pgx.Tx, s DataScope, p Period) ([]cellRow, error) {
	return cellRows(ctx, tx, s, p, dashboardSQL, "ô số tổng quan")
}

// returnRateCells chạy câu của tỷ lệ hoàn cho cửa sổ p (Task 601).
func returnRateCells(ctx context.Context, tx pgx.Tx, s DataScope, p Period) ([]cellRow, error) {
	return cellRows(ctx, tx, s, p, returnRateSQL, "tỷ lệ hoàn 30 ngày")
}

// cellRows chạy câu build và đọc các dòng (Metric, kênh, số) thành cellRow.
func cellRows(ctx context.Context, tx pgx.Tx, s DataScope, p Period,
	build func(DataScope, Period, *sqlBuilder) (string, error), what string,
) ([]cellRow, error) {
	return dashboardQuery(ctx, tx, s, p, build, what, func(r pgx.CollectableRow) (cellRow, error) {
		var c cellRow
		err := r.Scan(&c.Metric, &c.Channel, &c.Amounts.Orders, &c.Amounts.GoodsAmount, &c.Amounts.ShippingFeeCharged, &c.Refund)
		return c, err //nolint:wrapcheck // dashboardQuery bọc
	})
}

// dashboardDays chạy câu theo ngày.
func dashboardDays(ctx context.Context, tx pgx.Tx, s DataScope, p Period) ([]dayRow, error) {
	return dashboardQuery(ctx, tx, s, p, dashboardDaySQL, "tổng quan theo ngày", func(r pgx.CollectableRow) (dayRow, error) {
		var d dayRow
		err := r.Scan(&d.Metric, &d.Day, &d.Amounts.Orders, &d.Amounts.GoodsAmount, &d.Amounts.ShippingFeeCharged)
		return d, err //nolint:wrapcheck // dashboardQuery bọc
	})
}

// dashboardQuery dựng câu bằng build rồi đọc mọi dòng bằng scan.
func dashboardQuery[T any](ctx context.Context, tx pgx.Tx, s DataScope, p Period,
	build func(DataScope, Period, *sqlBuilder) (string, error), what string, scan pgx.RowToFunc[T],
) ([]T, error) {
	b := &sqlBuilder{}
	q, err := build(s, p, b)
	if err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, q, b.args...)
	if err != nil {
		return nil, fmt.Errorf("đọc %s: %w", what, err)
	}
	out, err := pgx.CollectRows(rows, scan)
	if err != nil {
		return nil, fmt.Errorf("đọc dòng %s: %w", what, err)
	}
	return out, nil
}

// profitBranch là câu của Lợi nhuận gộp: tập order_set, nối dòng đơn với Giá vốn hiện tại của biến thể qua các view của
// module order, inventory (không nhắc bảng gốc). Dòng có giá vốn: tiền hàng của dòng (net_amount, sau mọi giảm giá) trừ
// số lượng × giá vốn; dòng chưa có giá vốn không vào tổng, chỉ được đếm. Trả: lợi nhuận, số dòng có giá vốn, số dòng
// thiếu giá vốn; %s: thân tập.
const profitBranch = `WITH order_set AS (
	%s
)
	SELECT coalesce(sum(oi.net_amount - oi.quantity::bigint * c.avg_cost) FILTER (WHERE c.avg_cost IS NOT NULL), 0)::bigint,
		count(*) FILTER (WHERE c.avg_cost IS NOT NULL)::bigint,
		count(*) FILTER (WHERE c.avg_cost IS NULL)::bigint
	FROM order_set os
	JOIN ord.order_items_v oi ON oi.order_id = os.order_id
	LEFT JOIN inventory.variant_costs_v c ON c.variant_id = oi.variant_id`

// profitSQL dựng câu của Lợi nhuận gộp của kỳ p (xem activeSetSQL).
func profitSQL(s DataScope, p Period, b *sqlBuilder) (string, error) {
	return activeSetSQL(profitBranch, s, p, b)
}

// dashboardProfit chạy câu Lợi nhuận gộp cho kỳ p (một dòng tổng, kể cả khi không có đơn).
func dashboardProfit(ctx context.Context, tx pgx.Tx, s DataScope, p Period) (Profit, error) {
	b := &sqlBuilder{}
	q, err := profitSQL(s, p, b)
	if err != nil {
		return Profit{}, err
	}
	var out Profit
	if err := tx.QueryRow(ctx, q, b.args...).Scan(&out.GrossProfit, &out.LinesWithCost, &out.LinesMissingCost); err != nil {
		return Profit{}, fmt.Errorf("đọc lợi nhuận gộp: %w", err)
	}
	return out, nil
}
