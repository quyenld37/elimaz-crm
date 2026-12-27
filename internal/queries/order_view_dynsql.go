package queries

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// OrderView là phạm vi đơn một người được thấy (PR PQ-5; cùng trường với identity.OrderView, gói này không nhập module):
// trường rỗng là không lọc theo nó, giá trị rỗng là thấy hết. Đơn trả hàng: CreatedBy, CareBy, Since thỏa ở chính nó
// hoặc ở đơn gốc; Warehouses luôn xét kho của chính nó. OpenOthers: đọc được chi tiết đơn ngoài CreatedBy, CareBy, Since.
type OrderView struct {
	CreatedBy, CareBy *uuid.UUID
	Since             *time.Time
	Warehouses        []uuid.UUID
	OpenOthers        bool
}

// Unlimited cho biết v không lọc gì.
func (v OrderView) Unlimited() bool {
	return v.CreatedBy == nil && v.CareBy == nil && v.Since == nil && v.Warehouses == nil
}

// OrderViewSetting là tham số transaction mà hàm SQL ord.order_visible đọc (migration 0839).
const OrderViewSetting = "app.order_view"

// SettingValue là v ở dạng ord.order_visible đọc; "" khi không lọc gì.
func (v OrderView) SettingValue() (string, error) {
	if v.Unlimited() {
		return "", nil
	}
	m := map[string]any{}
	if v.CreatedBy != nil {
		m["createdBy"] = v.CreatedBy
	}
	if v.CareBy != nil {
		m["careBy"] = v.CareBy
	}
	if v.Since != nil {
		m["since"] = v.Since.UTC().Format(time.RFC3339Nano)
	}
	if v.Warehouses != nil {
		m["warehouses"] = v.Warehouses
	}
	b, err := json.Marshal(m)
	if err != nil {
		return "", fmt.Errorf("ghi phạm vi xem đơn: %w", err)
	}
	return string(b), nil
}

// orderViewConds là điều kiện của v trên bí danh o (ord.orders_v), cùng nghĩa với ord.order_in_view (migration 0839; viết
// thẳng để danh sách và số đếm đi index, không gọi hàm từng dòng). seller là chỗ tham số của người bán. Đơn trả luôn tạo
// sau đơn gốc nên điều kiện ngày đứng ngoài cũng đúng cho nhánh đơn gốc.
func orderViewConds(v OrderView, seller string, a *sqlArgs) []string {
	var out, own, src []string
	if v.Warehouses != nil {
		out = append(out, "o.warehouse_id = ANY("+a.add(v.Warehouses)+"::uuid[])")
	}
	if v.Since != nil {
		p := a.add(*v.Since)
		out = append(out, "o.created_at >= "+p+"::timestamptz")
		src = append(src, "src.created_at >= "+p+"::timestamptz")
	}
	if v.CreatedBy != nil {
		p := a.add(*v.CreatedBy)
		own = append(own, "o.created_by = "+p+"::uuid")
		src = append(src, "src.created_by = "+p+"::uuid")
	}
	if v.CareBy != nil {
		p := a.add(*v.CareBy)
		own = append(own, "o.care_by = "+p+"::uuid")
		src = append(src, "src.care_by = "+p+"::uuid")
	}
	if len(own) == 0 {
		return out
	}
	return append(out, "(("+strings.Join(own, " AND ")+`) OR (o.order_type = 'customer_return' AND o.id IN (
      SELECT r.return_order_id
      FROM ord.returns_v AS r
      JOIN ord.orders_v AS src ON src.id = r.order_id AND src.seller_id = `+seller+`
      WHERE r.return_order_id IS NOT NULL AND `+strings.Join(src, " AND ")+")))")
}

// OrderInView xét các đơn orderIDs của người bán sellerID với phạm vi v, kể cả đơn đã xóa: full khi mọi đơn đều trong phạm
// vi, readable khi mọi đơn đều đọc được chi tiết (trong phạm vi, hoặc v.OpenOthers và đúng kho). Mã không có (hay của
// người bán, tenant khác) không tính: bên gọi trả "không có" như với mọi người. Chạy trong tenancy.WithTenant.
func OrderInView(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, orderIDs []uuid.UUID, v OrderView) (full, readable bool, err error) {
	if v.Unlimited() || len(orderIDs) == 0 {
		return true, true, nil
	}
	sql, args := orderInViewSQL(sellerID, orderIDs, v)
	if err := tx.QueryRow(ctx, sql, args...).Scan(&full, &readable); err != nil {
		return false, false, fmt.Errorf("kiểm phạm vi xem đơn: %w", err)
	}
	return full, full || readable && v.OpenOthers, nil
}

func orderInViewSQL(sellerID uuid.UUID, orderIDs []uuid.UUID, v OrderView) (string, []any) {
	a := &sqlArgs{}
	seller, ids := a.add(sellerID)+"::uuid", a.add(orderIDs)
	all := func(v OrderView) string {
		conds := append([]string{"true"}, orderViewConds(v, seller, a)...)
		return "coalesce(bool_and(coalesce(" + strings.Join(conds, " AND ") + ", false)), true)"
	}
	return "SELECT " + all(v) + ", " + all(OrderView{Warehouses: v.Warehouses}) + `
FROM ord.orders_v AS o
WHERE o.seller_id = ` + seller + " AND o.id = ANY(" + ids + "::uuid[])", a.args
}

// Đơn mang phạm vi xem của phiếu trả: đơn trả sinh từ phiếu, phiếu chưa có đơn trả thì đơn gốc.
const (
	ordersOfReturnsSQL   = `SELECT coalesce(r.return_order_id, r.order_id) FROM ord.returns_v AS r WHERE r.id = ANY($1::uuid[])`
	ordersOfShipmentsSQL = `SELECT DISTINCT s.order_id FROM fulfillment.shipments_v AS s WHERE s.id = ANY($1::uuid[])`
)

// OrdersOfReturns trả đơn mang phạm vi xem của các phiếu trả ids; mã không có thì bỏ. Chạy trong tenancy.WithTenant.
func OrdersOfReturns(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) ([]uuid.UUID, error) {
	return idList(ctx, tx, "đơn của phiếu trả", ordersOfReturnsSQL, ids)
}

// OrdersOfShipments trả đơn của các vận đơn ids; mã không có thì bỏ. Chạy trong tenancy.WithTenant.
func OrdersOfShipments(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) ([]uuid.UUID, error) {
	return idList(ctx, tx, "đơn của vận đơn", ordersOfShipmentsSQL, ids)
}

func idList(ctx context.Context, tx pgx.Tx, what, sql string, ids []uuid.UUID) ([]uuid.UUID, error) {
	rows, err := tx.Query(ctx, sql, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc %s: %w", what, err)
	}
	out, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	if err != nil {
		return nil, fmt.Errorf("đọc %s: %w", what, err)
	}
	return out, nil
}
