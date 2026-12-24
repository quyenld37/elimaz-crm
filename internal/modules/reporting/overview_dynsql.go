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
// dòng hàng không bị nhân tiền. Lọc kho chỉ thêm điều kiện, không thay phạm vi Page.
func overviewSQL(s DataScope, p OverviewParams, b *sqlBuilder) (string, error) {
	if s.SellerID == uuid.Nil {
		return "", fmt.Errorf("tổng quan thiếu người bán: %w", ErrBadParams)
	}
	if p.Period.IsZero() || !p.Period.Start.Before(p.Period.End) {
		return "", fmt.Errorf("tổng quan thiếu kỳ: %w", ErrBadParams)
	}
	conds := "o.seller_id = " + b.Arg(s.SellerID) + ` AND o.order_type = 'ship' AND o.deleted_at IS NULL
	AND o.created_at >= ` + b.Arg(PreviousPeriod(p.Period).Start) + " AND o.created_at < " + b.Arg(p.Period.End)
	if !s.AllPages {
		conds += "\n\tAND o.channel_account_id = ANY(" + b.Arg(append([]uuid.UUID{}, s.PageIDs...)) + "::uuid[])" // nil → mảng rỗng, không NULL
	}
	if len(p.WarehouseIDs) > 0 {
		conds += "\n\tAND o.warehouse_id = ANY(" + b.Arg(p.WarehouseIDs) + "::uuid[])"
	}
	return `SELECT to_char((o.created_at AT TIME ZONE 'UTC') + interval '7 hours', 'YYYY-MM-DD'),
	coalesce(o.channel, ` + b.Arg(UnknownKey) + `::text), coalesce(sum(o.subtotal - o.discount_total), 0)::bigint,
	count(*)::bigint, coalesce(sum(i.items), 0)::bigint
FROM ord.orders_v o
CROSS JOIN LATERAL (SELECT sum(oi.quantity) AS items FROM ord.order_items_v oi
	WHERE oi.seller_id = o.seller_id AND oi.order_id = o.id) i
WHERE ` + conds + `
GROUP BY 1, 2
ORDER BY 1, 2`, nil
}

// overviewRows chạy câu của Tổng quan.
func overviewRows(ctx context.Context, tx pgx.Tx, s DataScope, p OverviewParams) ([]overviewRow, error) {
	b := &sqlBuilder{}
	q, err := overviewSQL(s, p, b)
	if err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, q, b.args...)
	if err != nil {
		return nil, fmt.Errorf("đọc tổng quan theo kênh: %w", err)
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (overviewRow, error) {
		var x overviewRow
		err := r.Scan(&x.Day, &x.Channel, &x.Trio.Revenue, &x.Trio.Orders, &x.Trio.Items)
		return x, err //nolint:wrapcheck // CollectRows trả lỗi, bên ngoài bọc
	})
	if err != nil {
		return nil, fmt.Errorf("đọc dòng tổng quan theo kênh: %w", err)
	}
	return out, nil
}
