package reporting

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// stockKeyOrder là thứ tự keyset của hai báo cáo tồn: SKU theo thứ tự byte (COLLATE "C", không phụ thuộc collation
// của database; SKU chỉ có A-Z 0-9 . _ -), biến thể, kho.
const stockKeyOrder = `v.sku COLLATE "C", x.variant_id, x.warehouse_id`

// stockVariantCols là các cột biến thể, kho đầu mỗi dòng của ba câu tồn (nguồn x nối catalog.variants_v v).
const stockVariantCols = "x.variant_id, v.sku, v.product_name, v.color, v.size, x.warehouse_id"

// stockVariantJoin nối nguồn x với biến thể cùng người bán (ADR-29).
const stockVariantJoin = "JOIN catalog.variants_v v ON v.variant_id = x.variant_id AND v.seller_id = x.seller_id"

// stockNonZero ẩn dòng mọi ngăn bằng 0 (xuất nhập tồn không dùng). Báo cáo tồn chọn dòng bằng StockLevel.rowCond, câu
// trang (stockSQL) và câu tổng (stockTotalsSQL) dùng chung để tổng luôn bằng tổng các dòng.
const stockNonZero = "(x.on_hand <> 0 OR x.held <> 0 OR x.in_transit <> 0 OR x.damaged <> 0)"

// Công thức giá trị tồn của một dòng: Có thể bán × giá bán, × Giá vốn (chỉ số dư hiện tại); Có thể bán ≤ 0 thì NULL
// (không tính thành tiền, như Nhanh). stockSQL trả theo dòng, stockTotalsSQL cộng lại.
const (
	stockSaleValue = "CASE WHEN x.available > 0 THEN x.available::bigint * v.price END"
	stockCostValue = "CASE WHEN x.available > 0 THEN x.available::bigint * c.avg_cost END"
	stockCostJoin  = "\nLEFT JOIN inventory.variant_costs_v c ON c.variant_id = x.variant_id"
)

// likeWords thoát % _ \ rồi cho các từ cách nhau bất kỳ, giữ thứ tự (như catalog.search_variants).
func likeWords(folded string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`, " ", "%").Replace(folded) + "%"
}

// stockSearch là điều kiện của chữ tìm, khớp như catalog.search_variants (0123): mã vạch đúng chuỗi gõ; SKU, mã mẫu theo
// tiền tố; tên không dấu có các từ theo thứ tự. Không gọi hàm đó vì nó cắt ở 100 biến thể, tổng sẽ thiếu.
func stockSearch(s DataScope, search string, b *sqlBuilder) string {
	folded := textnorm.Fold(search)
	from := b.Arg(strings.ToUpper(folded))
	to := b.Arg(strings.ToUpper(folded) + "\U0010FFFF")
	return "(v.barcode = " + b.Arg(search) +
		" OR (v.sku ~>=~ " + from + " AND v.sku ~<~ " + to + ")" +
		" OR (v.product_code ~>=~ " + from + " AND v.product_code ~<~ " + to + ")" +
		" OR v.product_id IN (SELECT n.product_id FROM catalog.products_v n WHERE n.seller_id = " + b.Arg(s.SellerID) +
		" AND n.name_search LIKE " + b.Arg(likeWords(folded)) + "))"
}

// stockFilter dựng phần WHERE chung của ba câu tồn trên nguồn x (có variant_id, warehouse_id, seller_id) nối
// catalog.variants_v v: người bán own (ADR-29), phạm vi kho (không AllWarehouses → chỉ WarehouseIDs), kho lọc, tiền tố
// SKU (khoảng [p, p || U+10FFFF) theo thứ tự byte của text_pattern_ops như catalog.search_variants, 0123), chữ tìm, con
// trỏ.
func stockFilter(s DataScope, a stockPage, b *sqlBuilder) (string, error) {
	if s.SellerID == uuid.Nil {
		return "", fmt.Errorf("báo cáo tồn thiếu người bán: %w", ErrBadParams)
	}
	q := "x.seller_id = " + b.Arg(s.SellerID)
	if !s.AllWarehouses {
		q += " AND x.warehouse_id = ANY(" + b.Arg(append([]uuid.UUID{}, s.WarehouseIDs...)) + "::uuid[])" // nil → mảng rỗng
	}
	if a.warehouse != nil {
		q += " AND x.warehouse_id = " + b.Arg(*a.warehouse)
	}
	if a.prefix != "" {
		q += " AND v.sku ~>=~ " + b.Arg(a.prefix) + " AND v.sku ~<~ " + b.Arg(a.prefix+"\U0010FFFF")
	}
	if a.search != "" {
		q += " AND " + stockSearch(s, a.search, b)
	}
	if a.cursor != nil {
		q += " AND (" + stockKeyOrder + ") > (" + b.Arg(a.cursor.SKU) + ", " + b.Arg(a.cursor.VariantID) + "::uuid, " +
			b.Arg(a.cursor.WarehouseID) + "::uuid)"
	}
	return q, nil
}

// stockSQL dựng câu một trang (limit + 1 dòng) của báo cáo tồn: day rỗng → số dư hiện tại (inventory.stock_available_v,
// cột available của view); có ngày → bản chụp của ngày đó (reporting.stock_daily_snapshots). Chọn dòng theo a.level ở cả hai
// nguồn (bản chụp vốn không lưu dòng mọi ngăn bằng 0). Giá trị chỉ có ở số dư hiện tại; Giá vốn chỉ đọc khi s.CostRead.
func stockSQL(s DataScope, a stockPage, day string, b *sqlBuilder) (string, error) {
	src, avail := "inventory.stock_available_v x", "x.available"
	var where, join string
	sale, cost := "NULL::bigint", "NULL::bigint"
	if day == "" {
		sale = "(" + stockSaleValue + ")::bigint"
		if s.CostRead {
			cost, join = "("+stockCostValue+")::bigint", stockCostJoin
		}
	} else {
		src, avail = "reporting.stock_daily_snapshots x", "x.on_hand - x.damaged - x.held - x.in_transit"
		where = "x.day = " + b.Arg(day) + "::date AND "
	}
	f, err := stockFilter(s, a, b)
	if err != nil {
		return "", err
	}
	return `SELECT ` + stockVariantCols + `, v.product_id, w.name,
	x.on_hand::bigint, x.held::bigint, x.in_transit::bigint, x.damaged::bigint, (` + avail + `)::bigint,
	` + sale + `, ` + cost + `
FROM ` + src + `
` + stockVariantJoin + `
JOIN inventory.warehouses_v w ON w.warehouse_id = x.warehouse_id` + join + `
WHERE ` + where + f + `
	AND ` + a.level.rowCond(avail) + `
ORDER BY ` + stockKeyOrder + `
LIMIT ` + b.Arg(a.limit+1), nil
}

// stockRows đọc tối đa a.limit + 1 dòng của báo cáo tồn (day rỗng: hôm nay).
func stockRows(ctx context.Context, tx pgx.Tx, s DataScope, a stockPage, day string) ([]StockRow, error) {
	b := &sqlBuilder{}
	q, err := stockSQL(s, a, day, b)
	if err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, q, b.args...)
	if err != nil {
		return nil, fmt.Errorf("đọc báo cáo tồn: %w", err)
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (StockRow, error) {
		var x StockRow
		err := r.Scan(&x.VariantID, &x.SKU, &x.ProductName, &x.Color, &x.Size, &x.WarehouseID, &x.ProductID,
			&x.WarehouseName, &x.OnHand, &x.Held, &x.InTransit, &x.Damaged, &x.Available, &x.SaleValue, &x.CostValue)
		return x, err //nolint:wrapcheck // CollectRows trả lỗi, bên ngoài bọc
	})
	if err != nil {
		return nil, fmt.Errorf("đọc dòng báo cáo tồn: %w", err)
	}
	return out, nil
}
