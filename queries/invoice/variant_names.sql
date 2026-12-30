-- Ghép sản phẩm (màu, size) với tên xuất hóa đơn (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-2). Chạy trong
-- tenancy.WithTenant. Đọc catalog chỉ qua view products_v, variants_v, categories_v; mọi câu chạm hai view đầu có
-- seller_id (ADR-29).

-- name: VariantExists :one
-- Sản phẩm (màu, size) của người bán, thuộc mẫu chưa xóa.
SELECT EXISTS (
    SELECT 1
    FROM catalog.variants_v AS v
    JOIN catalog.products_v AS p ON p.product_id = v.product_id AND p.seller_id = v.seller_id
    WHERE v.variant_id = @variant_id AND v.seller_id = @seller_id AND p.deleted_at IS NULL
)::bool AS found;

-- name: UpsertVariantName :exec
-- Ghép, hoặc đổi sang tên khác (bên gọi đã giữ LockNameShared của tên và thấy tên đang bật).
INSERT INTO invoice.variant_names (tenant_id, variant_id, name_id, matched_by)
VALUES (@tenant_id, @variant_id, @name_id, sqlc.narg(matched_by))
ON CONFLICT (tenant_id, variant_id)
DO UPDATE SET name_id = excluded.name_id, matched_at = now(), matched_by = excluded.matched_by;

-- name: DeleteVariantNames :execrows
-- Hủy ghép các sản phẩm được chọn; dòng chưa ghép thì bỏ qua.
DELETE FROM invoice.variant_names
WHERE variant_id = ANY (@variant_ids::uuid[]);

-- name: DeleteVariantNamesOfName :execrows
-- Tắt tên: gỡ mọi ghép của tên (bên gọi đã giữ LockName).
DELETE FROM invoice.variant_names
WHERE name_id = @name_id;

-- name: ListVariants :many
-- Sản phẩm (màu, size) của mẫu chưa xóa kèm tên đang ghép. Thứ tự: mẫu mới trước, trong mẫu theo mã biến thể giảm dần;
-- cursor là mã biến thể cuối của trang trước. unmatched_only: tab Sản phẩm chưa ghép. q_fold đã bỏ dấu, viết thường,
-- q_code viết hoa; cả hai đã thoát % và _ (rỗng: không lọc): khớp tên mẫu, hoặc SKU, mã mẫu theo tiền tố.
SELECT v.variant_id, v.product_id, v.product_code, v.product_name, v.color, v.size, v.sku, v.price, v.unit,
       coalesce(c.name, '') AS category_name, m.name_id, coalesce(n.name, '') AS invoice_name
FROM catalog.variants_v AS v
JOIN catalog.products_v AS p ON p.product_id = v.product_id AND p.seller_id = v.seller_id
LEFT JOIN catalog.categories_v AS c ON c.category_id = p.category_id
LEFT JOIN invoice.variant_names AS m ON m.variant_id = v.variant_id
LEFT JOIN invoice.names AS n ON n.id = m.name_id
WHERE v.seller_id = @seller_id AND p.deleted_at IS NULL
  AND (NOT @unmatched_only::bool OR m.name_id IS NULL)
  AND (sqlc.narg(name_id)::uuid IS NULL OR m.name_id = sqlc.narg(name_id)::uuid)
  AND (sqlc.narg(category_id)::uuid IS NULL OR p.category_id = sqlc.narg(category_id)::uuid)
  AND (@q_fold::text = '' OR p.name_search LIKE '%' || @q_fold::text || '%' ESCAPE '\'
       OR v.sku LIKE @q_code::text || '%' ESCAPE '\' OR v.product_code LIKE @q_code::text || '%' ESCAPE '\')
  AND (sqlc.narg(cursor)::uuid IS NULL OR (v.product_id, v.variant_id) < (
        SELECT x.product_id, x.variant_id FROM catalog.variants_v AS x
        WHERE x.variant_id = sqlc.narg(cursor)::uuid AND x.seller_id = @seller_id))
ORDER BY v.product_id DESC, v.variant_id DESC
LIMIT @lim::int;

-- name: CountVariants :one
-- Số trên hai tab: mọi sản phẩm (màu, size) của mẫu chưa xóa, và số chưa ghép.
SELECT count(*) AS total, count(*) FILTER (WHERE m.name_id IS NULL) AS unmatched
FROM catalog.variants_v AS v
JOIN catalog.products_v AS p ON p.product_id = v.product_id AND p.seller_id = v.seller_id
LEFT JOIN invoice.variant_names AS m ON m.variant_id = v.variant_id
WHERE v.seller_id = @seller_id AND p.deleted_at IS NULL;

-- name: SkipVariants :many
-- Tên các sản phẩm (màu, size) trong danh sách "không tạo hóa đơn" của cài đặt; mã không còn trong danh mục thì
-- không có dòng.
SELECT v.variant_id, v.product_name, v.color, v.size
FROM catalog.variants_v AS v
WHERE v.seller_id = @seller_id AND v.variant_id = ANY (@variant_ids::uuid[]);
