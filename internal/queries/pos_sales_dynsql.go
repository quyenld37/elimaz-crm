package queries

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Hóa đơn bán tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-3, Q-4): danh sách và chi tiết dùng chung một câu. Phiếu trả ở pos_returns_dynsql.go. Quyền xem là
// pos.sell, không theo giới hạn Page của nhân viên: không gọi ord.order_visible. Tên khách, SĐT, ghi chú không vào lỗi, log.

// ErrPosSaleNotFound là lỗi khi không có hóa đơn này (hay của cửa hàng khác, hay đơn không bán ở quầy).
var ErrPosSaleNotFound = errors.New("queries: không có hóa đơn này")

// CustomerMatch là một phần tìm khách đã giải (customer.ResolveSearch; gói này không nhập module): Roots khác nil (kể cả
// rỗng) thì chỉ các gốc đó, không thì tên phải khớp đủ mọi mẫu LIKE.
type CustomerMatch struct {
	Roots        []uuid.UUID
	NamePatterns []string
}

// PosSaleFilter lọc hóa đơn (hay phiếu trả, PosReturns), mọi điều kiện là "và". Code: một phần mã. Product: tên hàng (không dấu, đủ mọi từ), mã hàng hay mã
// mẫu. From, Until: giờ lập, [From, Until). After: trang sau.
type PosSaleFilter struct {
	Code, Product string
	Customers     []CustomerMatch
	From, Until   *time.Time
	After         *PosSaleCursor
	Limit         int
}

// PosSaleCursor là hóa đơn cuối của trang trước.
type PosSaleCursor struct {
	At time.Time
	ID uuid.UUID
}

// PosSale là một hóa đơn kèm dòng hàng. CustomerID nil, CustomerName rỗng là Khách lẻ. Goods là tổng tiền hàng sau giảm dòng.
type PosSale struct {
	ID                                        uuid.UUID
	Code                                      string
	At                                        time.Time
	CreatedByName, SellerName                 string
	CustomerID                                *uuid.UUID
	CustomerCode, CustomerName, CustomerPhone string
	Goods, OrderDiscount                      int64
	CouponCode                                string
	CouponDiscount, GrandTotal                int64
	Cash, BankTransfer, Tendered, Change      int64
	ReturnCredit                              int64
	Note                                      string
	ShiftID                                   uuid.UUID
	ShiftOpenedAt                             time.Time
	Lines                                     []PosSaleLine
	Returns                                   []PosSaleReturn // cũ trước
	CreditFrom                                *PosRef         // phiếu trả đã trừ tiền vào hóa đơn này
}

// PosRef là mã của một chứng từ khác.
type PosRef struct {
	ID   uuid.UUID
	Code string
}

// posRef là chứng từ của một LEFT JOIN: id NULL → nil.
func posRef(id *uuid.UUID, code string) *PosRef {
	if id == nil {
		return nil
	}
	return &PosRef{ID: *id, Code: code}
}

// PosSaleReturn là một phiếu trả của hóa đơn.
type PosSaleReturn struct {
	ID           uuid.UUID
	Code, ByName string
	RefundAmount int64
	At           time.Time
}

// PosSaleLine là một dòng hóa đơn. UnitPrice đã trừ giảm chiến dịch; Discount chỉ là giảm tay; Total = Qty × UnitPrice −
// Discount; NetTotal là tiền khách thật trả sau cả giảm hóa đơn và mã giảm giá. ReturnedQty, Refunded:
// số đã trả lại và tiền hàng của chúng, chưa trừ phí. Thumb nil khi mẫu chưa có ảnh.
type PosSaleLine struct {
	ID, VariantID                             uuid.UUID
	SKU, Name, Color, Size                    string
	Qty, UnitPrice, Discount, Total, NetTotal int64
	ReturnedQty, Refunded                     int64
	Thumb                                     *OrderThumb
}

// ReturnState là none, partial hay full theo số cái đã trả lại.
func (s PosSale) ReturnState() string {
	var bought, returned int64
	for _, l := range s.Lines {
		bought, returned = bought+l.Qty, returned+l.ReturnedQty
	}
	switch {
	case returned == 0:
		return "none"
	case returned < bought:
		return "partial"
	}
	return "full"
}

// PosSales trả một trang hóa đơn của người bán seller, mới nhất trước, và con trỏ trang sau (nil khi hết). Chạy trong
// tenancy.WithTenant.
func PosSales(ctx context.Context, tx pgx.Tx, seller uuid.UUID, f PosSaleFilter) ([]PosSale, *PosSaleCursor, error) {
	a := &sqlArgs{}
	conds, err := posSaleConds(f, a, a.add(seller), posCols{code: "o.code", at: "s.sold_at", id: "s.order_id"})
	if err != nil {
		return nil, nil, err
	}
	out, err := readPosSales(ctx, tx, seller, conds+" ORDER BY s.sold_at DESC, s.order_id DESC LIMIT "+a.add(f.Limit+1), a.args)
	if err != nil {
		return nil, nil, err
	}
	page, next := posPage(out, f.Limit, func(s PosSale) (time.Time, uuid.UUID) { return s.At, s.ID })
	return page, next, nil
}

// posPage cắt dòng thừa của câu đọc limit+1 dòng; còn trang sau thì trả con trỏ của dòng cuối.
func posPage[T any](rows []T, limit int, key func(T) (time.Time, uuid.UUID)) (page []T, next *PosSaleCursor) {
	page = rows[:min(len(rows), limit)]
	if len(rows) > limit {
		at, id := key(page[limit-1])
		next = &PosSaleCursor{At: at, ID: id}
	}
	return page, next
}

// PosSaleByID trả hóa đơn id của người bán seller; không có → ErrPosSaleNotFound.
func PosSaleByID(ctx context.Context, tx pgx.Tx, seller, id uuid.UUID) (PosSale, error) {
	out, err := readPosSales(ctx, tx, seller, " AND s.order_id = $2", []any{seller, id})
	if err != nil {
		return PosSale{}, err
	}
	if len(out) == 0 {
		return PosSale{}, ErrPosSaleNotFound
	}
	return out[0], nil
}

// posCustomerCols, posCustomerJoins: khách của đơn o, theo hồ sơ gốc; Khách lẻ → NULL và rỗng. SĐT là danh tính SĐT đầu tiên của nhóm khách.
const (
	posCustomerCols = `CASE WHEN c.is_walk_in THEN NULL ELSE c.root_id END,
       CASE WHEN c.is_walk_in THEN '' ELSE coalesce(r.code, '') END,
       CASE WHEN c.is_walk_in THEN '' ELSE r.full_name END,
       coalesce(ph.value, '')`
	posCustomerJoins = `
JOIN customer.customers_v AS c ON c.id = o.customer_id
JOIN customer.customers_v AS r ON r.id = c.root_id
LEFT JOIN LATERAL (
    SELECT i.value
    FROM customer.customers_v AS m
    JOIN customer.customer_identities_v AS i ON i.customer_id = m.id AND i.kind = 'phone'
    WHERE m.root_id = c.root_id
    ORDER BY i.created_at, i.id
    LIMIT 1
) AS ph ON true
`
)

// posSalesSQL: $1 người bán. Ghi chú lúc lập là ghi chú đơn cùng giờ với đơn (pos.Till.Sell ghi cùng một mốc); ghi chú thêm
// về sau không phải ghi chú hóa đơn.
const posSalesSQL = `SELECT s.order_id, o.code, s.sold_at, coalesce(cb.display_name, ''), coalesce(se.display_name, ''),
       ` + posCustomerCols + `, o.subtotal - o.line_discount_total, o.order_discount, coalesce(cp.code, ''), o.coupon_discount,
       o.grand_total, s.cash, s.bank_transfer, s.tendered, s.change, s.return_credit, coalesce(n.body, ''), s.shift_id, sh.opened_at,
       cf.return_id, coalesce(ct.code, '')
FROM pos.sales_v AS s
JOIN ord.orders_v AS o ON o.id = s.order_id AND o.seller_id = $1
JOIN pos.shifts_v AS sh ON sh.id = s.shift_id` + posCustomerJoins + `LEFT JOIN pos.returns_v AS cf ON cf.credit_used_by = s.order_id
LEFT JOIN ord.returns_v AS ct ON ct.id = cf.return_id
LEFT JOIN identity.users_v AS cb ON cb.id = o.created_by
LEFT JOIN identity.users_v AS se ON se.id = o.care_by
LEFT JOIN LATERAL (
    SELECT k.code
    FROM promotion.coupon_redemptions_v AS d
    JOIN promotion.coupons_v AS k ON k.id = d.coupon_id
    WHERE d.order_id = o.id
    ORDER BY d.created_at DESC
    LIMIT 1
) AS cp ON true
LEFT JOIN LATERAL (
    SELECT x.body
    FROM ord.order_notes_v AS x
    WHERE x.order_id = o.id AND x.created_at = o.created_at
    ORDER BY x.id
    LIMIT 1
) AS n ON true
WHERE o.deleted_at IS NULL AND o.order_type <> 'customer_return'`

// posLineCols, posLineJoins: hàng của dòng đơn i ($1 người bán). Tên, màu, cỡ theo biến thể hiện tại; mã hàng theo bản chụp lúc
// bán; giá đã trừ giảm chiến dịch.
const (
	posLineCols = `i.sku_snapshot, coalesce(v.product_name, i.name_snapshot), coalesce(v.color, ''), coalesce(v.size, ''),
       i.unit_price - coalesce(w.web_campaign_discount, 0) / i.quantity, img.image_id, img.file_id`
	posLineJoins = `
LEFT JOIN catalog.variants_v AS v ON v.variant_id = i.variant_id AND v.seller_id = $1
LEFT JOIN ord.order_campaign_lines_v AS w ON w.id = i.id
` + variantImageJoin
)

// posSaleLinesSQL: $1 người bán, $2 mã các đơn. Số đã trả, tiền đã trả cộng từ các phiếu trả chưa hủy.
const posSaleLinesSQL = `SELECT i.order_id, i.id, i.variant_id, ` + posLineCols + `, i.quantity::bigint,
       i.line_discount - coalesce(w.web_campaign_discount, 0),
       i.quantity * i.unit_price - i.line_discount, i.net_amount, coalesce(b.qty, 0)::bigint, coalesce(b.refund, 0)::bigint
FROM ord.order_items_v AS i` + posLineJoins + `
LEFT JOIN LATERAL (
    SELECT sum(x.quantity) AS qty, sum(x.refund_amount) AS refund
    FROM ord.returns_v AS t
    JOIN ord.return_items_v AS x ON x.return_id = t.id AND x.order_item_id = i.id
    WHERE t.order_id = i.order_id AND t.status <> 'cancelled'
) AS b ON true
WHERE i.seller_id = $1 AND i.order_id = ANY ($2::uuid[])
ORDER BY i.order_id, i.position, i.id`

// posSaleReturnsSQL: phiếu trả tại quầy của các đơn $1.
const posSaleReturnsSQL = `SELECT t.order_id, p.return_id, t.code, coalesce(cb.display_name, ''), p.refund_amount, p.returned_at
FROM ord.returns_v AS t
JOIN pos.returns_v AS p ON p.return_id = t.id
LEFT JOIN identity.users_v AS cb ON cb.id = p.cashier_id
WHERE t.order_id = ANY ($1::uuid[])
ORDER BY p.returned_at, p.return_id`

// posCols là các cột mà danh sách hóa đơn, danh sách phiếu trả khác nhau: mã để tìm, giờ và khóa để xếp, điều kiện thêm của dòng
// hàng i khi tìm theo hàng.
type posCols struct{ code, at, id, item string }

// posSaleConds dựng điều kiện của f; seller là chỗ giữ của người bán ($1). Đơn là o, khách là c, r.
func posSaleConds(f PosSaleFilter, a *sqlArgs, seller string, k posCols) (string, error) {
	if q := f.Code + f.Product; !utf8.ValidString(q) || strings.ContainsRune(q, 0) {
		return "", fmt.Errorf("lọc chứng từ tại quầy: %w", ErrInvalidInput)
	}
	var b strings.Builder
	if code := strings.TrimSpace(f.Code); code != "" {
		b.WriteString(" AND " + k.code + " ILIKE " + a.add(likeContains(code)))
	}
	for _, m := range f.Customers {
		if m.Roots != nil {
			b.WriteString(" AND c.root_id = ANY (" + a.add(m.Roots) + "::uuid[])")
			continue
		}
		b.WriteString(" AND r.name_search LIKE ALL (" + a.add(m.NamePatterns) + "::text[])")
	}
	if f.Product != "" {
		folded, err := foldQuery(f.Product)
		if err != nil {
			return "", err
		}
		words := strings.Fields(folded)
		for i, w := range words {
			words[i] = likeContains(w)
		}
		sku := a.add(likeContains(strings.TrimSpace(f.Product)))
		fmt.Fprintf(&b, ` AND EXISTS (SELECT 1 FROM ord.order_items_v AS i
    JOIN catalog.variants_v AS v ON v.variant_id = i.variant_id AND v.seller_id = %[1]s
    JOIN catalog.products_v AS p ON p.product_id = v.product_id AND p.seller_id = %[1]s
    WHERE i.order_id = o.id AND i.seller_id = %[1]s
      AND (i.sku_snapshot ILIKE %[2]s OR p.code ILIKE %[2]s OR p.name_search LIKE ALL (%[3]s::text[]))%[4]s)`, seller, sku, a.add(words), k.item)
	}
	if f.From != nil {
		b.WriteString(" AND " + k.at + " >= " + a.add(*f.From) + "::timestamptz")
	}
	if f.Until != nil {
		b.WriteString(" AND " + k.at + " < " + a.add(*f.Until) + "::timestamptz")
	}
	if f.After != nil {
		b.WriteString(" AND (" + k.at + ", " + k.id + ") < (" + a.add(f.After.At) + "::timestamptz, " + a.add(f.After.ID) + "::uuid)")
	}
	return b.String(), nil
}

// likeContains là mẫu LIKE "có chứa s", s không thành ký tự đại diện.
func likeContains(s string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s) + "%"
}

// readPosSales chạy posSalesSQL nối tail rồi đọc dòng hàng, phiếu trả của các hóa đơn tìm được. Lỗi không mang tham số (có thể là tên khách).
func readPosSales(ctx context.Context, tx pgx.Tx, seller uuid.UUID, tail string, args []any) ([]PosSale, error) {
	rows, err := tx.Query(ctx, posSalesSQL+tail, args...)
	if err != nil {
		return nil, fmt.Errorf("đọc hóa đơn tại quầy: %w", err)
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (s PosSale, err error) {
		var credit *uuid.UUID
		var creditCode string
		err = r.Scan(&s.ID, &s.Code, &s.At, &s.CreatedByName, &s.SellerName, &s.CustomerID, &s.CustomerCode, &s.CustomerName,
			&s.CustomerPhone, &s.Goods, &s.OrderDiscount, &s.CouponCode, &s.CouponDiscount, &s.GrandTotal, &s.Cash, &s.BankTransfer,
			&s.Tendered, &s.Change, &s.ReturnCredit, &s.Note, &s.ShiftID, &s.ShiftOpenedAt, &credit, &creditCode)
		s.CreditFrom = posRef(credit, creditCode)
		return s, err //nolint:wrapcheck // bọc ở dưới
	})
	if err != nil {
		return nil, fmt.Errorf("đọc hóa đơn tại quầy: %w", err)
	}
	if len(out) == 0 {
		return out, nil
	}
	ids, at := make([]uuid.UUID, len(out)), make(map[uuid.UUID]int, len(out))
	for i, s := range out {
		ids[i], at[s.ID] = s.ID, i
	}
	return out, errors.Join(readPosSaleLines(ctx, tx, seller, ids, func(id uuid.UUID, l PosSaleLine) {
		out[at[id]].Lines = append(out[at[id]].Lines, l)
	}), readPosSaleReturns(ctx, tx, ids, func(id uuid.UUID, r PosSaleReturn) {
		out[at[id]].Returns = append(out[at[id]].Returns, r)
	}))
}

func readPosSaleLines(ctx context.Context, tx pgx.Tx, seller uuid.UUID, ids []uuid.UUID, add func(order uuid.UUID, l PosSaleLine)) error {
	rows, err := tx.Query(ctx, posSaleLinesSQL, seller, ids)
	if err != nil {
		return fmt.Errorf("đọc dòng hóa đơn tại quầy: %w", err)
	}
	var order uuid.UUID
	var l PosSaleLine
	var image, file *uuid.UUID
	if _, err := pgx.ForEachRow(rows, []any{
		&order, &l.ID, &l.VariantID, &l.SKU, &l.Name, &l.Color, &l.Size, &l.UnitPrice, &image, &file, &l.Qty, &l.Discount, &l.Total,
		&l.NetTotal, &l.ReturnedQty, &l.Refunded,
	}, func() error {
		l.Thumb = posThumb(image, file)
		add(order, l)
		return nil
	}); err != nil {
		return fmt.Errorf("đọc dòng hóa đơn tại quầy: %w", err)
	}
	return nil
}

func readPosSaleReturns(ctx context.Context, tx pgx.Tx, ids []uuid.UUID, add func(order uuid.UUID, r PosSaleReturn)) error {
	rows, err := tx.Query(ctx, posSaleReturnsSQL, ids)
	if err != nil {
		return fmt.Errorf("đọc phiếu trả của hóa đơn: %w", err)
	}
	var order uuid.UUID
	var r PosSaleReturn
	if _, err := pgx.ForEachRow(rows, []any{&order, &r.ID, &r.Code, &r.ByName, &r.RefundAmount, &r.At}, func() error {
		add(order, r)
		return nil
	}); err != nil {
		return fmt.Errorf("đọc phiếu trả của hóa đơn: %w", err)
	}
	return nil
}

func posThumb(image, file *uuid.UUID) *OrderThumb {
	if image == nil || file == nil {
		return nil
	}
	return &OrderThumb{ImageID: *image, FileID: *file}
}
