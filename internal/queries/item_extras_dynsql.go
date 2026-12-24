package queries

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Ảnh và số có thể bán của dòng "Bán chạy" (Tổng quan, rà UI 29/11), số còn bán được theo size của danh sách mẫu (HV18)
// — Task 587.

// ItemKey là một dòng bán chạy: một biến thể (VariantID khác uuid.Nil) hay cả mẫu (VariantID là uuid.Nil).
type ItemKey struct {
	ProductID, VariantID uuid.UUID
}

// ItemExtra là ảnh và số có thể bán của một dòng bán chạy. Cover: ảnh cùng màu với biến thể, không có thì ảnh đầu của
// mẫu (như OrderThumb); nil khi mẫu chưa có ảnh. Available: có thể bán ở kho của bên gọi (biến thể: số của biến thể,
// chưa có số dư là 0; mẫu: tổng mọi biến thể như cột available của ListProducts; có thể âm); nil khi không có kho.
type ItemExtra struct {
	Cover     *OrderThumb
	Available *int64
}

// ItemExtras trả ảnh và (khi warehouseID khác uuid.Nil, bên gọi đã kiểm quyền xem kho) số có thể bán của các dòng
// keys của người bán sellerID; khóa của người bán khác, tenant khác, biến thể không thuộc mẫu: không có trong kết quả.
// Chạy trong tenancy.WithTenant.
func ItemExtras(ctx context.Context, tx pgx.Tx, sellerID, warehouseID uuid.UUID, keys []ItemKey) (map[ItemKey]ItemExtra, error) {
	out := make(map[ItemKey]ItemExtra, len(keys))
	if len(keys) == 0 {
		return out, nil
	}
	products, variants := make([]uuid.UUID, len(keys)), make([]uuid.UUID, len(keys))
	for i, k := range keys {
		products[i], variants[i] = k.ProductID, k.VariantID
	}
	args := []any{sellerID, products, variants}
	withWarehouse := warehouseID != uuid.Nil
	if withWarehouse {
		args = append(args, warehouseID)
	}
	rows, err := tx.Query(ctx, itemExtrasSQL(withWarehouse), args...)
	if err != nil {
		return nil, fmt.Errorf("đọc ảnh, tồn của dòng bán chạy: %w", err)
	}
	var (
		k             ItemKey
		image, fileID *uuid.UUID
		available     *int64
	)
	if _, err := pgx.ForEachRow(rows, []any{&k.ProductID, &k.VariantID, &image, &fileID, &available}, func() error {
		var x ItemExtra
		if image != nil && fileID != nil {
			x.Cover = &OrderThumb{ImageID: *image, FileID: *fileID}
		}
		if available != nil {
			x.Available = new(*available)
		}
		out[k] = x
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc ảnh, tồn của dòng bán chạy: %w", err)
	}
	return out, nil
}

// itemExtrasSQL: $1 người bán, $2 mẫu, $3 biến thể (uuid.Nil: cả mẫu) cùng thứ tự, $4 kho (chỉ khi withWarehouse).
// Ảnh chọn như orderLineRowsSQL; có thể bán như cột available của productsSQL (lọc thêm biến thể ở mức biến thể).
func itemExtrasSQL(withWarehouse bool) string {
	available := "NULL::bigint"
	if withWarehouse {
		available = `(SELECT coalesce(sum(a.available), 0)::bigint
        FROM catalog.variants_v AS sv
        JOIN inventory.stock_available_v AS a ON a.variant_id = sv.variant_id AND a.warehouse_id = $4
        WHERE sv.seller_id = $1 AND sv.product_id = k.product_id
          AND (k.variant_id = '00000000-0000-0000-0000-000000000000'::uuid OR sv.variant_id = k.variant_id))`
	}
	return `SELECT k.product_id, k.variant_id, img.image_id, img.file_id, ` + available + `
FROM (SELECT DISTINCT product_id, variant_id FROM unnest($2::uuid[], $3::uuid[]) AS u(product_id, variant_id)) AS k
JOIN catalog.products_v AS p ON p.product_id = k.product_id AND p.seller_id = $1
LEFT JOIN catalog.variants_v AS v ON v.variant_id = k.variant_id AND v.seller_id = $1 AND v.product_id = k.product_id
LEFT JOIN LATERAL (
    SELECT pi.image_id, pi.file_id
    FROM catalog.product_images_v AS pi
    WHERE pi.product_id = k.product_id
    ORDER BY coalesce(pi.color = v.color, false) DESC, pi.position, pi.image_id
    LIMIT 1
) AS img ON true
WHERE k.variant_id = '00000000-0000-0000-0000-000000000000'::uuid OR v.variant_id IS NOT NULL`
}

// SizeStock là số còn bán được của một size của mẫu: tổng có thể bán (có thể âm) của mọi màu cùng size ở kho.
type SizeStock struct {
	Size      string
	Available int64
}

// ProductSizeStock là các size của biến thể đang bán của một mẫu (thứ tự theo vị trí nhỏ nhất của biến thể cùng size)
// và số màu của các biến thể đó.
type ProductSizeStock struct {
	Sizes  []SizeStock
	Colors int
}

// ProductSizes trả số còn bán được theo size ở kho warehouseID (bên gọi đã kiểm quyền xem kho) của các mẫu productIDs
// của người bán sellerID; chỉ biến thể đang bán; biến thể chưa có số dư ở kho là 0. Mẫu không biến thể đang bán, mẫu
// của người bán khác, tenant khác: không có khóa. Chạy trong tenancy.WithTenant.
func ProductSizes(ctx context.Context, tx pgx.Tx, sellerID, warehouseID uuid.UUID, productIDs []uuid.UUID) (map[uuid.UUID]ProductSizeStock, error) {
	out := make(map[uuid.UUID]ProductSizeStock, len(productIDs))
	if len(productIDs) == 0 {
		return out, nil
	}
	rows, err := tx.Query(ctx, productSizesSQL, sellerID, productIDs, warehouseID)
	if err != nil {
		return nil, fmt.Errorf("đọc tồn theo size: %w", err)
	}
	var (
		id     uuid.UUID
		s      SizeStock
		colors int64
	)
	if _, err := pgx.ForEachRow(rows, []any{&id, &s.Size, &s.Available, &colors}, func() error {
		p := out[id]
		p.Sizes, p.Colors = append(p.Sizes, s), int(colors)
		out[id] = p
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc tồn theo size: %w", err)
	}
	return out, nil
}

// productSizesSQL: $1 người bán, $2 các mẫu, $3 kho. Mỗi mẫu đọc biến thể của nó bằng LATERAL (index biến thể theo
// mẫu), số dư theo biến thể và kho.
const productSizesSQL = `SELECT k.product_id, s.size, s.available, c.n
FROM (SELECT DISTINCT product_id FROM unnest($2::uuid[]) AS u(product_id)) AS k
CROSS JOIN LATERAL (
    SELECT count(DISTINCT v.color) AS n
    FROM catalog.variants_v AS v
    WHERE v.seller_id = $1 AND v.product_id = k.product_id AND v.variant_status = 'active'
) AS c
CROSS JOIN LATERAL (
    SELECT v.size, coalesce(sum(a.available), 0)::bigint AS available, min(v.position) AS pos
    FROM catalog.variants_v AS v
    LEFT JOIN LATERAL (
        SELECT sa.available FROM inventory.stock_available_v AS sa WHERE sa.variant_id = v.variant_id AND sa.warehouse_id = $3
    ) AS a ON true
    WHERE v.seller_id = $1 AND v.product_id = k.product_id AND v.variant_status = 'active'
    GROUP BY v.size
) AS s
ORDER BY k.product_id, s.pos, s.size`
