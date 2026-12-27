package queries

import (
	"cmp"
	"context"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Lịch sử mua theo từng món của một khách (plan khách hàng máy chủ, PR KH-3): dòng mua của đơn Thành công chưa xóa và
// dòng trả của phiếu khách trả, đổi đã nhập kho, của cả nhóm khách đã gộp, mọi người bán (cùng phạm vi với
// delivered_count).

// Loại dòng (openapi.yaml CustomerPurchase.type, tham số type).
const (
	PurchaseSale   = "sale"
	PurchaseReturn = "return"

	purchaseDefaultLimit = 50
	purchaseMaxLimit     = 100
)

// PurchaseRow là một món đã mua hay đã trả. Total âm ở dòng trả; Discount 0 ở dòng trả.
type PurchaseRow struct {
	Type                          string
	At                            time.Time
	Code                          string // mã đơn (dòng mua) hay mã phiếu trả (dòng trả)
	OrderID                       uuid.UUID
	OrderCode                     string
	VariantID                     uuid.UUID
	SKU, ProductName, Color, Size string
	Quantity                      int
	UnitPrice, Discount, Total    int64
}

// PurchaseFilter lọc lịch sử mua: From ≤ At < To; Type rỗng là cả hai loại; Limit ≤ 0 là 50, tối đa 100.
type PurchaseFilter struct {
	From, To *time.Time
	Type     string
	Cursor   *PurchaseCursor
	Limit    int
}

// PurchaseCursor là vị trí sau dòng cuối của một trang: At giảm dần, rồi ID (dòng đơn hay dòng phiếu trả) tăng dần, nên
// các món cùng ngày mua không lặp, không mất giữa hai trang.
type PurchaseCursor struct {
	At time.Time
	ID uuid.UUID
}

// purchaseCursorLen: 8 byte micro giây Unix (big-endian) + 16 byte ID.
const purchaseCursorLen = 8 + 16

// String mã hóa con trỏ thành chuỗi mờ cho API.
func (c PurchaseCursor) String() string {
	b := binary.BigEndian.AppendUint64(make([]byte, 0, purchaseCursorLen), uint64(c.At.UnixMicro()))
	return base64.RawURLEncoding.EncodeToString(append(b, c.ID[:]...))
}

// ParsePurchaseCursor đọc chuỗi do String tạo; hỏng → false.
func ParsePurchaseCursor(s string) (PurchaseCursor, bool) {
	raw, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil || len(raw) != purchaseCursorLen {
		return PurchaseCursor{}, false
	}
	c := PurchaseCursor{At: time.UnixMicro(int64(binary.BigEndian.Uint64(raw[:8]))).UTC()} //nolint:gosec // bit do String ghi
	copy(c.ID[:], raw[8:])
	if y := c.At.Year(); y < 1 || y > 9999 { // con trỏ bịa: ngoài khoảng timestamptz thì câu đọc lỗi 500
		return PurchaseCursor{}, false
	}
	return c, true
}

// purchaseLinesSQL dựng câu đọc cols từ các dòng mua, trả thỏa where; $1 là khách (gốc hay hồ sơ con). cols, where là
// chữ của mã, giá trị đi qua tham số. Một chuỗi trong hàm để tests/arch (sellerfilter, sqlusage) quét được.
//
// Ngày mua (at của dòng mua) là max(occurred_at) của to_status = 'delivered', không có dòng nào thì created_at của đơn:
// định nghĩa này phải giống ComputeGroupStats (queries/customer/stats.sql) khi câu đó tính ngày mua đầu, cuối.
//
// Giao một phần: số khách không nhận (p) nằm ở phiếu partial_delivery; tiền dòng = net_amount − floor(net_amount × p /
// quantity), đúng phần order.priceReturnLines coi là "đã hoàn" của p món đó, nên trả hết số đã nhận hoàn đúng bằng
// tiền dòng. numeric để tích không tràn bigint. Phí ship không thuộc dòng nào.
//
// Số trả bỏ món thiếu (không về kho, không hoàn).
func purchaseLinesSQL(cols, where string) string {
	return fmt.Sprintf(`
WITH o AS (
    SELECT o.id, o.seller_id, o.code,
           coalesce((SELECT max(h.occurred_at) FROM ord.order_status_history_v AS h
                     WHERE h.order_id = o.id AND h.to_status = 'delivered'), o.created_at) AS bought_at
    FROM ord.orders_v AS o
    WHERE o.customer_id = ANY (ARRAY(
              SELECT m.id FROM customer.customers_v AS c
              JOIN customer.customers_v AS m ON m.root_id = c.root_id
              WHERE c.id = $1))
      AND o.status = 'delivered' AND o.deleted_at IS NULL AND o.order_type <> 'customer_return'
      AND ord.order_visible(o.id)
),
lines AS (
    SELECT 'sale' AS type, o.bought_at AS at, i.id AS row_id, o.code, o.id AS order_id, o.code AS order_code,
           i.variant_id, i.sku_snapshot, i.name_snapshot, coalesce(v.color, '') AS color, coalesce(v.size, '') AS size,
           i.quantity - u.qty AS quantity, i.unit_price,
           (i.quantity - u.qty)::bigint * i.unit_price - s.total AS discount, s.total
    FROM o
    JOIN ord.order_items_v AS i ON i.order_id = o.id AND i.seller_id = o.seller_id
    CROSS JOIN LATERAL (
        SELECT coalesce(sum(ri.quantity), 0)::int AS qty
        FROM ord.returns_v AS r
        JOIN ord.return_items_v AS ri ON ri.return_id = r.id AND ri.order_item_id = i.id
        WHERE r.order_id = o.id AND r.kind = 'partial_delivery' AND r.status <> 'cancelled'
    ) AS u
    CROSS JOIN LATERAL (
        SELECT i.net_amount - div(i.net_amount::numeric * u.qty, i.quantity)::bigint AS total
    ) AS s
    LEFT JOIN catalog.variants_v AS v ON v.variant_id = i.variant_id AND v.seller_id = i.seller_id
    WHERE i.quantity > u.qty
    UNION ALL
    SELECT 'return', coalesce(r.received_at, r.created_at), ri.id, r.code, o.id, o.code,
           i.variant_id, i.sku_snapshot, i.name_snapshot, coalesce(v.color, ''), coalesce(v.size, ''),
           ri.quantity - ri.missing_qty, i.unit_price, 0, -ri.refund_amount
    FROM o
    JOIN ord.returns_v AS r ON r.order_id = o.id AND r.kind IN ('customer_return', 'exchange')
        AND r.status IN ('restocked', 'closed')
    JOIN ord.return_items_v AS ri ON ri.return_id = r.id
    JOIN ord.order_items_v AS i ON i.id = ri.order_item_id AND i.order_id = o.id AND i.seller_id = o.seller_id
    LEFT JOIN catalog.variants_v AS v ON v.variant_id = i.variant_id AND v.seller_id = i.seller_id
    WHERE ri.quantity > ri.missing_qty OR ri.refund_amount > 0
)
SELECT %s FROM lines WHERE %s`, cols, where)
}

// builtSQL là một câu đã dựng cùng tham số.
type builtSQL struct {
	SQL  string
	Args []any
}

// customerPurchasesSQL dựng câu một trang (limit + 1 dòng) và câu đếm tổng số dòng theo bộ lọc.
func customerPurchasesSQL(customerID uuid.UUID, f PurchaseFilter) (page, count builtSQL) {
	args := []any{customerID}
	add := func(v any) string {
		args = append(args, v)
		return "$" + strconv.Itoa(len(args))
	}
	where := []string{"true"}
	if f.From != nil {
		where = append(where, "at >= "+add(*f.From))
	}
	if f.To != nil {
		where = append(where, "at < "+add(*f.To))
	}
	if f.Type != "" {
		where = append(where, "type = "+add(f.Type))
	}
	count = builtSQL{SQL: purchaseLinesSQL("count(*)", strings.Join(where, " AND ")), Args: args}
	if f.Cursor != nil {
		at := add(f.Cursor.At)
		where = append(where, "(at < "+at+" OR (at = "+at+" AND row_id > "+add(f.Cursor.ID)+"))")
	}
	page = builtSQL{
		SQL: purchaseLinesSQL(`type, at, row_id, code, order_id, order_code, variant_id, sku_snapshot, name_snapshot,
    color, size, quantity, unit_price, discount, total`, strings.Join(where, " AND ")) + " ORDER BY at DESC, row_id LIMIT " + add(purchaseLimit(f.Limit)+1),
		Args: args,
	}
	return page, count
}

func purchaseLimit(n int) int {
	return min(cmp.Or(max(n, 0), purchaseDefaultLimit), purchaseMaxLimit)
}

// CustomerPurchases trả một trang món đã mua, đã trả của cả nhóm khách customerID (mới nhất trước), con trỏ trang sau
// (nil khi hết) và tổng số dòng theo bộ lọc. Khách không có (hay của tenant khác) → không dòng nào; bên gọi muốn phân
// biệt thì kiểm khách trước. Chạy trong tenancy.WithTenant.
func CustomerPurchases(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, f PurchaseFilter,
) (rows []PurchaseRow, next *PurchaseCursor, total int, err error) {
	page, count := customerPurchasesSQL(customerID, f)
	if err := tx.QueryRow(ctx, count.SQL, count.Args...).Scan(&total); err != nil {
		return nil, nil, 0, fmt.Errorf("đếm lịch sử mua: %w", err)
	}
	res, err := tx.Query(ctx, page.SQL, page.Args...)
	if err != nil {
		return nil, nil, 0, fmt.Errorf("đọc lịch sử mua: %w", err)
	}
	var (
		r     PurchaseRow
		rowID uuid.UUID
		ids   []uuid.UUID
	)
	if _, err := pgx.ForEachRow(res, []any{
		&r.Type, &r.At, &rowID, &r.Code, &r.OrderID, &r.OrderCode, &r.VariantID, &r.SKU, &r.ProductName, &r.Color,
		&r.Size, &r.Quantity, &r.UnitPrice, &r.Discount, &r.Total,
	}, func() error {
		rows, ids = append(rows, r), append(ids, rowID)
		return nil
	}); err != nil {
		return nil, nil, 0, fmt.Errorf("đọc lịch sử mua: %w", err)
	}
	if limit := purchaseLimit(f.Limit); len(rows) > limit {
		rows = rows[:limit]
		next = &PurchaseCursor{At: rows[limit-1].At, ID: ids[limit-1]}
	}
	return rows, next, total, nil
}
