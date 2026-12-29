package reporting

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries"
)

// currentShipmentSQL nối vận đơn hiện hành s của đơn o; LATERAL … LIMIT 1 để planner đọc theo khóa chính (như orderCountSQL).
const currentShipmentSQL = `LEFT JOIN LATERAL (
	SELECT sh.status, sh.created_at FROM fulfillment.shipments_v sh
	WHERE sh.id = o.current_shipment_id AND sh.seller_id = o.seller_id
	LIMIT 1
) s ON true`

// reportOrdersFrom trả biểu thức cột báo cáo (queries.ReportColumnExpr) và FROM … WHERE chung của ma trận trạng thái và báo cáo kênh bán: đơn thuộc orderTypes
// chưa xóa của người bán s.SellerID, có ngày theo basis trong kỳ (queries.ReportDateCond, cùng điều kiện với danh sách
// đơn mở từ một ô), trong phạm vi Page của s và các kho đã lọc. Bí danh o là đơn, s là vận đơn hiện hành.
func reportOrdersFrom(s DataScope, period Period, basis DateBasis, warehouses []uuid.UUID, b *sqlBuilder, orderTypes ...string,
) (column, from string, err error) {
	if s.SellerID == uuid.Nil {
		return "", "", fmt.Errorf("báo cáo trạng thái thiếu người bán: %w", ErrBadParams)
	}
	if period.IsZero() || !period.Start.Before(period.End) {
		return "", "", fmt.Errorf("báo cáo trạng thái thiếu kỳ: %w", ErrBadParams)
	}
	date, err := queries.ReportDateCond(basis, b.Arg(period.Start), b.Arg(period.End))
	if err != nil {
		return "", "", fmt.Errorf("%w: %w", ErrBadParams, err)
	}
	if column, err = queries.ReportColumnExpr(); err != nil {
		return "", "", fmt.Errorf("cột báo cáo: %w", err)
	}
	return column, `FROM ord.orders_v o
` + currentShipmentSQL + `
WHERE o.seller_id = ` + b.Arg(s.SellerID) + ` AND o.order_type = ANY(` + b.Arg(orderTypes) + `::text[]) AND o.deleted_at IS NULL
	AND ` + date + pageWarehouseConds(s, warehouses, b), nil
}

// matrixKeySQL trả biểu thức khóa dòng (bí danh o, s) và câu con tên của khóa g.k; ngày, tháng không có tên. Cách chia
// dòng lạ → ErrBadParams.
func matrixKeySQL(rowBy string, basis DateBasis) (key, name string, err error) {
	const none = ", '" + NoneKey + "')"
	switch rowBy {
	case RowByDay, RowByMonth:
		at, err := queries.ReportDateExpr(basis)
		if err != nil {
			return "", "", fmt.Errorf("%w: %w", ErrBadParams, err)
		}
		format := map[string]string{RowByDay: "YYYY-MM-DD", RowByMonth: "YYYY-MM"}[rowBy]
		return "to_char((" + at + " AT TIME ZONE 'UTC') + interval '7 hours', '" + format + "')", "NULL::text", nil
	case RowByWarehouse:
		return "o.warehouse_id::text", "(SELECT w.name FROM inventory.warehouses_v w WHERE w.warehouse_id = g.k::uuid)", nil
	case RowByStaff:
		return "coalesce(o.care_by::text" + none,
			"(SELECT u.display_name FROM identity.users_v u WHERE u.id = nullif(g.k" + none + "::uuid)", nil
	case RowByChannel:
		return "coalesce(o.traffic_source_id::text" + none,
			"(SELECT ts.name FROM ord.traffic_sources_v ts WHERE ts.id = nullif(g.k" + none + "::uuid)", nil
	}
	return "", "", fmt.Errorf("cách chia dòng %q: %w", rowBy, ErrBadParams)
}

// statusMatrixSQL dựng câu của ma trận: số đơn và tiền hàng sau giảm của từng cặp (dòng, cột báo cáo). Cột tính bằng
// đúng điều kiện lọc của danh sách đơn (queries.ReportColumnExpr).
func statusMatrixSQL(s DataScope, p MatrixParams, b *sqlBuilder) (string, error) {
	key, name, err := matrixKeySQL(p.RowBy, p.Basis)
	if err != nil {
		return "", err
	}
	column, from, err := reportOrdersFrom(s, p.Period, p.Basis, p.WarehouseIDs, b, "ship")
	if err != nil {
		return "", err
	}
	return `SELECT g.k, coalesce(` + name + `, ''), g.col, g.n, g.amount
FROM (
SELECT ` + key + ` AS k, ` + column + ` AS col,
	count(*)::bigint AS n, coalesce(sum(o.subtotal - o.discount_total), 0)::bigint AS amount
` + from + `
GROUP BY 1, 2) g
ORDER BY 1, 3`, nil
}

// matrixCells chạy câu của ma trận.
func matrixCells(ctx context.Context, tx pgx.Tx, s DataScope, p MatrixParams) ([]matrixCell, error) {
	build := func(s DataScope, _ Period, b *sqlBuilder) (string, error) { return statusMatrixSQL(s, p, b) }
	return dashboardQuery(ctx, tx, s, p.Period, build, "ma trận trạng thái", func(r pgx.CollectableRow) (matrixCell, error) {
		var x matrixCell
		err := r.Scan(&x.Key, &x.Name, &x.Column, &x.Cell.Orders, &x.Cell.Amount)
		return x, err //nolint:wrapcheck // dashboardQuery bọc
	})
}
