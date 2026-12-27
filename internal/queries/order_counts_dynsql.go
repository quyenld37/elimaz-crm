package queries

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Số đếm theo nhãn và ảnh món của danh sách đơn (Task 576, rà UI 29/11: nhãn có số đơn, cột Món có ảnh).

// OrderLabelCounts trả số đơn của người bán f.SellerID khớp f theo từng nhãn gộp (đủ 17 nhãn của orderview.Labels(),
// nhãn không có đơn là 0): phần Labels của OrderCounts. Chạy trong tenancy.WithTenant.
func OrderLabelCounts(ctx context.Context, tx pgx.Tx, f OrderFilter) (map[orderview.LabelKey]int64, error) {
	c, err := OrderCounts(ctx, tx, f)
	return c.Labels, err
}

// OrderCountsResult là số đơn theo nhãn gộp (đủ 17 khóa của orderview.Labels()) và theo loại hủy của các đơn cancelled
// (đủ 4 khóa của orderview.CancelKinds(); cộng lại bằng Labels[LabelCancelled]). Khóa không có đơn là 0.
//
// PackSteps: số đơn theo ô con của nhóm Đóng gói (đủ 3 khóa của orderview.PackSteps(); cộng lại bằng nhóm Đóng gói);
// ToPackUnprinted: số đơn của ô Chờ đóng gói mà vận đơn hiện hành chưa in nhãn (Task 693).
//
// StatusGroups: số đơn theo nhóm trạng thái (đủ 4 khóa của orderview.StatusGroups()), đếm bằng đúng điều kiện của bộ
// lọc OrderFilter.StatusGroup (statusGroupCond).
type OrderCountsResult struct {
	Labels          map[orderview.LabelKey]int64
	CancelKinds     map[orderview.CancelKind]int64
	PackSteps       map[orderview.PackStep]int64
	ToPackUnprinted int64
	StatusGroups    map[orderview.StatusGroup]int64
}

// OrderCounts trả số đơn của người bán f.SellerID khớp f theo từng nhãn gộp và từng loại hủy (Task 576, Task 635).
// f.Labels, f.CancelKinds bị bỏ qua (đếm mọi nhãn); các điều kiện khác đúng như OrderList (orderWhere). Đếm theo bốn
// trục (trạng thái, lý do chờ, đóng gói, trạng thái vận đơn hiện hành) cộng lý do hủy, cờ hủy qua hãng của đơn
// cancelled, rồi gán nhãn bằng orderview.Label, loại hủy bằng orderview.CancelKindOf — cùng các hàm với cột Label,
// CancelKind của OrderList. Lỗi: ErrInvalidOrderFilter. Chạy trong tenancy.WithTenant.
func OrderCounts(ctx context.Context, tx pgx.Tx, f OrderFilter) (OrderCountsResult, error) {
	if err := f.resolveTracking(ctx, tx); err != nil {
		return OrderCountsResult{}, err
	}
	sql, args, err := orderCountSQL(f)
	if err != nil {
		return OrderCountsResult{}, err
	}
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return OrderCountsResult{}, fmt.Errorf("đếm đơn theo nhãn: %w", err)
	}
	out := OrderCountsResult{
		Labels:       make(map[orderview.LabelKey]int64, len(orderview.Labels())),
		CancelKinds:  make(map[orderview.CancelKind]int64, len(orderview.CancelKinds())),
		PackSteps:    make(map[orderview.PackStep]int64, len(orderview.PackSteps())),
		StatusGroups: make(map[orderview.StatusGroup]int64, len(orderview.StatusGroups())),
	}
	for _, g := range orderview.StatusGroups() {
		out.StatusGroups[g] = 0
	}
	for _, st := range orderview.PackSteps() {
		out.PackSteps[st] = 0
	}
	for _, l := range orderview.Labels() {
		out.Labels[l] = 0
	}
	for _, k := range orderview.CancelKinds() {
		out.CancelKinds[k] = 0
	}
	var (
		a      orderview.Axes
		reason string
		kind   string
		via    bool
		noLbl  bool
		group  orderview.StatusGroup
		n      int64
	)
	dest := []any{&a.Status, &a.PendingReason, &a.PackingStatus, &a.ShipmentStatus, &reason, &kind, &via, &noLbl, &group, &a.OrderType, &n}
	if _, err := pgx.ForEachRow(rows, dest, func() error {
		l := orderview.Label(a)
		if l != "" {
			out.Labels[l] += n
		}
		out.StatusGroups[group] += n
		if l == orderview.LabelCancelled {
			out.CancelKinds[orderview.CancelKindOf(kind, reason, via)] += n
		}
		if st := orderview.PackStepOf(a); st != "" {
			out.PackSteps[st] += n
			if st == orderview.PackToPack && noLbl {
				out.ToPackUnprinted += n
			}
		}
		return nil
	}); err != nil {
		return OrderCountsResult{}, fmt.Errorf("đếm đơn theo nhãn: %w", err)
	}
	delete(out.StatusGroups, "") // đơn không thuộc nhóm nào
	return out, nil
}

// orderCountSQL dựng câu đếm theo bốn trục (cộng lý do hủy, kiểu hủy, cờ hủy qua hãng chỉ của đơn cancelled, để nhóm khác không
// tách thêm; cờ chưa in nhãn chỉ của vận đơn chờ thu gom, Task 693) trên cùng bộ điều kiện với danh sách (orderWhere,
// bỏ nhãn, loại hủy, ô con). Không nối khách
// (điều kiện tìm theo khách là câu con trên o.customer_id); số dư COD chỉ nối khi lọc CODState. Vận đơn hiện hành đọc
// bằng LATERAL … LIMIT 1 theo khóa chính (không có LIMIT ngoài như danh sách, phép nối thường — kể cả LATERAL không
// LIMIT, bị kéo phẳng — làm planner băm cả bảng vận đơn); cột của
// s đủ cho shipmentConds (id, status, carrier_key, label_printed_at) và ReportDateCond (created_at).
func orderCountSQL(f OrderFilter) (string, []any, error) {
	f.Labels, f.CancelKinds, f.PackStep = nil, nil, ""
	a := &sqlArgs{}
	where, err := orderWhere(f, a)
	if err != nil {
		return "", nil, err
	}
	group, err := statusGroupColumn()
	if err != nil {
		return "", nil, err
	}
	var b strings.Builder
	b.WriteString(`SELECT o.status, o.pending_reason, o.packing_status, COALESCE(s.status, ''),
       CASE WHEN o.status = 'cancelled' THEN COALESCE(o.cancel_reason, '') ELSE '' END,
       CASE WHEN o.status = 'cancelled' THEN COALESCE(o.cancel_kind, '') ELSE '' END,
       o.status = 'cancelled' AND o.cancelled_via_carrier,
       COALESCE(s.status, '') = 'awaiting_pickup' AND s.label_printed_at IS NULL,
       ` + group + `, o.order_type, count(*)
FROM ord.orders_v AS o
LEFT JOIN LATERAL (
    SELECT sh.id, sh.status, sh.carrier_key, sh.label_printed_at, sh.created_at
    FROM fulfillment.shipments_v AS sh
    WHERE sh.id = o.current_shipment_id AND sh.seller_id = o.seller_id
    LIMIT 1
) AS s ON true
`)
	if f.CODState != "" {
		b.WriteString(`LEFT JOIN LATERAL (
    SELECT bal.shipment_id, bal.to_collect, bal.carrier_holding, bal.shop_received
    FROM cash.shipment_cod_v AS bal
    WHERE bal.shipment_id = s.id
) AS cod ON true
`)
	}
	b.WriteString("WHERE " + strings.Join(where, "\n  AND ") + "\nGROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10")
	return b.String(), a.args, nil
}

// statusGroupColumn là cột nhóm trạng thái của câu đếm (rỗng khi đơn không thuộc nhóm nào), ghép từ đúng điều kiện lọc
// của danh sách (statusGroupCond).
func statusGroupColumn() (string, error) {
	var b strings.Builder
	b.WriteString("CASE")
	for _, g := range orderview.StatusGroups() {
		cond, err := statusGroupCond(g)
		if err != nil {
			return "", err
		}
		b.WriteString(" WHEN " + cond + " THEN '" + string(g) + "'")
	}
	b.WriteString(" ELSE '' END")
	return b.String(), nil
}

// MaxThumbs là số ảnh món tối đa của một đơn trong danh sách (2 ảnh đầu + "+n").
const MaxThumbs = 2

// OrderThumb là ảnh của một dòng đơn: ảnh cùng màu với biến thể của dòng, không có thì ảnh đầu của mẫu
// (catalog.product_images_v). Bên gọi lấy đường dẫn bằng catalog.ResolveImages.
type OrderThumb struct {
	ImageID, FileID uuid.UUID
}

// MaxListLines là số dòng sản phẩm tối đa của một đơn trong danh sách.
const MaxListLines = 20

// OrderLineRow là một dòng sản phẩm của đơn trong danh sách: tên, SKU chụp lúc lên đơn, số lượng, đơn giá, giảm của
// dòng (đồng); Thumb nil khi mẫu chưa có ảnh (cùng luật chọn ảnh với OrderLineRows).
type OrderLineRow struct {
	Name, SKU               string
	Quantity                int
	UnitPrice, LineDiscount int64
	Thumb                   *OrderThumb
}

// OrderLineList là các dòng đầu của một đơn (theo position, tối đa perOrder) và tổng số dòng của đơn đó.
type OrderLineList struct {
	LineCount int
	Lines     []OrderLineRow
}

// OrderLineRows trả tối đa perOrder dòng đầu (≤ 0 → MaxListLines) và tổng số dòng của từng đơn orderIDs của người bán
// sellerID (đơn của người bán, tenant khác: không có trong kết quả). Một câu cho cả trang, như OrderLineThumbs. Chạy
// trong tenancy.WithTenant.
func OrderLineRows(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, orderIDs []uuid.UUID, perOrder int,
) (map[uuid.UUID]OrderLineList, error) {
	out := make(map[uuid.UUID]OrderLineList, len(orderIDs))
	if len(orderIDs) == 0 {
		return out, nil
	}
	if perOrder <= 0 {
		perOrder = MaxListLines
	}
	rows, err := tx.Query(ctx, orderLineRowsSQL, sellerID, orderIDs, perOrder)
	if err != nil {
		return nil, fmt.Errorf("đọc dòng sản phẩm của các đơn: %w", err)
	}
	var (
		id            uuid.UUID
		n             int64
		l             OrderLineRow
		qty           int32
		image, fileID *uuid.UUID
	)
	if _, err := pgx.ForEachRow(rows, []any{&id, &n, &l.Name, &l.SKU, &qty, &l.UnitPrice, &l.LineDiscount, &image, &fileID},
		func() error {
			line := l
			line.Quantity, line.Thumb = int(qty), nil
			if image != nil && fileID != nil {
				line.Thumb = &OrderThumb{ImageID: *image, FileID: *fileID}
			}
			list := out[id]
			list.LineCount = int(n)
			list.Lines = append(list.Lines, line)
			out[id] = list
			return nil
		}); err != nil {
		return nil, fmt.Errorf("đọc dòng sản phẩm của các đơn: %w", err)
	}
	return out, nil
}

// variantImageJoin chọn ảnh món của biến thể v (catalog.variants_v): ảnh cùng màu với biến thể trước, rồi theo vị
// trí; mẫu không ảnh → img NULL. Dùng chung cho ảnh của danh sách đơn (orderLineRowsSQL) và của từng dòng chi tiết đơn
// (orderItemImagesSQL).
const variantImageJoin = `LEFT JOIN LATERAL (
    SELECT pi.image_id, pi.file_id
    FROM catalog.product_images_v AS pi
    WHERE pi.product_id = v.product_id
    ORDER BY coalesce(pi.color = v.color, false) DESC, pi.position, pi.image_id
    LIMIT 1
) AS img ON true`

// orderLineRowsSQL: $1 người bán, $2 mã các đơn, $3 số dòng đầu của mỗi đơn. Mỗi dòng kết quả là một trong $3 dòng đầu của một đơn kèm tổng số dòng của đơn đó; ảnh NULL khi mẫu chưa có ảnh (hay dòng không còn biến thể); có tên, SKU, số
// lượng, đơn giá, giảm của dòng.
const orderLineRowsSQL = `SELECT l.order_id, l.n, l.name_snapshot, l.sku_snapshot, l.quantity, l.unit_price, l.line_discount,
       img.image_id, img.file_id
FROM (
    SELECT i.order_id, i.variant_id, i.position, i.id, i.name_snapshot, i.sku_snapshot, i.quantity, i.unit_price,
           i.line_discount,
           row_number() OVER (PARTITION BY i.order_id ORDER BY i.position, i.id) AS rn,
           count(*) OVER (PARTITION BY i.order_id) AS n
    FROM ord.order_items_v AS i
    WHERE i.seller_id = $1 AND i.order_id = ANY ($2::uuid[])
) AS l
LEFT JOIN catalog.variants_v AS v ON v.variant_id = l.variant_id AND v.seller_id = $1
` + variantImageJoin + `
WHERE l.rn <= $3
ORDER BY l.order_id, l.rn`

// orderItemImagesSQL: $1 người bán, $2 mã đơn. Mỗi dòng đơn có ảnh một dòng kết quả (mã dòng, ảnh).
const orderItemImagesSQL = `SELECT i.id, img.image_id, img.file_id
FROM ord.order_items_v AS i
JOIN catalog.variants_v AS v ON v.variant_id = i.variant_id AND v.seller_id = $1
` + variantImageJoin + `
WHERE i.seller_id = $1 AND i.order_id = $2 AND img.image_id IS NOT NULL
ORDER BY i.position, i.id`

// OrderItemImages trả ảnh món của từng dòng đơn orderID của người bán sellerID theo mã dòng (chi tiết đơn, Task 593;
// cùng luật chọn ảnh với OrderLineRows). Dòng của mẫu không ảnh: không có khóa. Đơn của người bán, tenant khác: rỗng.
// Chạy trong tenancy.WithTenant.
func OrderItemImages(ctx context.Context, tx pgx.Tx, sellerID, orderID uuid.UUID) (map[uuid.UUID]OrderThumb, error) {
	rows, err := tx.Query(ctx, orderItemImagesSQL, sellerID, orderID)
	if err != nil {
		return nil, fmt.Errorf("đọc ảnh dòng đơn: %w", err)
	}
	out := map[uuid.UUID]OrderThumb{}
	var item uuid.UUID
	var t OrderThumb
	if _, err := pgx.ForEachRow(rows, []any{&item, &t.ImageID, &t.FileID}, func() error {
		out[item] = t
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc ảnh dòng đơn: %w", err)
	}
	return out, nil
}

// orderItemWeightsSQL: $1 người bán, $2 mã đơn. Mỗi dòng đơn có khối lượng một dòng kết quả (mã dòng, gram).
const orderItemWeightsSQL = `SELECT i.id, v.weight_grams::bigint
FROM ord.order_items_v AS i
JOIN catalog.variants_v AS v ON v.variant_id = i.variant_id AND v.seller_id = $1
WHERE i.seller_id = $1 AND i.order_id = $2 AND v.weight_grams IS NOT NULL`

// OrderItemWeights trả khối lượng một cái (gram) của từng dòng đơn orderID của người bán sellerID theo mã dòng; biến thể
// chưa nhập khối lượng: không có khóa. Đơn của người bán, tenant khác: rỗng. Chạy trong tenancy.WithTenant.
func OrderItemWeights(ctx context.Context, tx pgx.Tx, sellerID, orderID uuid.UUID) (map[uuid.UUID]int64, error) {
	out := map[uuid.UUID]int64{}
	if err := idAmounts(ctx, tx, out, orderItemWeightsSQL, sellerID, orderID); err != nil {
		return nil, fmt.Errorf("đọc khối lượng dòng đơn: %w", err)
	}
	return out, nil
}

// DeliveredGoods trả tiền hàng sau giảm (subtotal − discount_total, như doanh số của báo cáo) của các đơn orderIDs của
// người bán sellerID đã giao thành công; đơn khác trạng thái, của người bán hay tenant khác: không có khóa. Dùng cho
// "doanh số mang về" của mã giảm giá (Task 576). Chạy trong tenancy.WithTenant.
func DeliveredGoods(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, orderIDs []uuid.UUID) (map[uuid.UUID]int64, error) {
	out := make(map[uuid.UUID]int64, len(orderIDs))
	if len(orderIDs) == 0 {
		return out, nil
	}
	if err := idAmounts(ctx, tx, out, `SELECT o.id, o.subtotal - o.discount_total
FROM ord.orders_v AS o
WHERE o.seller_id = $1 AND o.id = ANY ($2::uuid[]) AND o.status = 'delivered'
  AND o.deleted_at IS NULL`, sellerID, orderIDs); err != nil {
		return nil, fmt.Errorf("đọc tiền hàng của đơn đã giao: %w", err)
	}
	return out, nil
}
