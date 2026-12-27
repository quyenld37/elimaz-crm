-- Bộ phối (kế hoạch M5, Task 454). Mọi câu chạy trong tenancy.WithTenant (RLS). Module khác chỉ đọc qua view công bố
-- (docs/views.md): mẫu, biến thể, người bán, ảnh của catalog. Còn hàng (view inventory) do lớp HTTP đọc qua webcatalog.

-- name: GetLookSet :one
-- revision của danh sách một website, không khóa (đường đọc). Chưa có dòng → pgx.ErrNoRows (= rỗng, revision 0).
SELECT revision, updated_by, updated_at
FROM content.look_sets
WHERE website_id = @website_id;

-- name: EnsureLookSet :exec
-- Chèn dòng revision 0 nếu website chưa có; RLS (WITH CHECK) từ chối tenant_id khác ngữ cảnh.
INSERT INTO content.look_sets (tenant_id, website_id)
VALUES (@tenant_id, @website_id)
ON CONFLICT (tenant_id, website_id) DO NOTHING;

-- name: LockLookSet :one
-- Khóa dòng của website (ADR-46 nhóm 12d, sau bảng banner) trước khi so revision và thay danh sách.
SELECT revision
FROM content.look_sets
WHERE website_id = @website_id
FOR UPDATE;

-- name: BumpLookSet :one
UPDATE content.look_sets
SET revision   = revision + 1,
    updated_by = @updated_by::uuid,
    updated_at = @updated_at::timestamptz
WHERE tenant_id = @tenant_id AND website_id = @website_id
RETURNING revision, updated_by, updated_at;

-- name: ListLooks :many
SELECT id, on_home, name, title, headline, story, photo_file_id, category_ids, model_height_cm, model_size, starts_at,
       ends_at
FROM content.looks
WHERE website_id = @website_id
ORDER BY position;

-- name: ListLookItems :many
SELECT i.look_id, i.product_id, i.color, i.x_pct::float8 AS x_pct, i.y_pct::float8 AS y_pct
FROM content.look_items AS i
JOIN content.looks AS l ON l.tenant_id = i.tenant_id AND l.id = i.look_id
WHERE l.website_id = @website_id
ORDER BY i.look_id, i.position;

-- name: DeleteLooks :exec
-- Xóa cả danh sách của website; look_items xóa dây chuyền (khóa looks rồi look_items, đúng thứ tự 12d).
DELETE FROM content.looks
WHERE tenant_id = @tenant_id AND website_id = @website_id;

-- name: InsertLook :exec
INSERT INTO content.looks (id, tenant_id, website_id, position, on_home, name, title, headline, story, photo_file_id,
                           category_ids, model_height_cm, model_size, starts_at, ends_at)
VALUES (@id, @tenant_id, @website_id, @position, @on_home, @name, @title, @headline, @story, @photo_file_id,
        @category_ids::uuid[], sqlc.narg(model_height_cm), @model_size, sqlc.narg(starts_at), sqlc.narg(ends_at));

-- name: InsertLookItem :exec
INSERT INTO content.look_items (tenant_id, look_id, product_id, color, x_pct, y_pct, position)
VALUES (@tenant_id, @look_id, @product_id, @color, @x_pct::float8, @y_pct::float8, @position);

-- name: LookProducts :many
-- Mẫu (chưa xóa) theo mã kèm "đang bán": status active, người bán hoạt động, có biến thể bán được giá > 0 (như mẫu có
-- trong danh mục đang bán của website; 0 ₫ không bán). Mã không có, đã xóa → không có dòng.
SELECT p.product_id, p.code, p.name, p.category_id,
       (p.status = 'active'
        AND EXISTS (SELECT 1 FROM catalog.sellers_v AS s WHERE s.seller_id = p.seller_id AND s.status = 'active')
        AND EXISTS (SELECT 1 FROM catalog.variants_v AS v
                    WHERE v.product_id = p.product_id AND v.sellable AND v.price > 0))::boolean AS on_sale
FROM catalog.products_v AS p
WHERE p.product_id = ANY(@ids::uuid[]) AND p.deleted_at IS NULL
ORDER BY p.product_id;

-- name: LookProductImages :many
-- Ảnh đang hiện (chưa xóa) của các mẫu theo thứ tự hiện: ảnh người mẫu của bộ chọn trong số này.
SELECT i.product_id, i.file_id, i.color, i.position
FROM catalog.product_images_v AS i
WHERE i.product_id = ANY(@product_ids::uuid[])
ORDER BY i.product_id, i.position, i.image_id;

-- name: LookProductColors :many
-- Màu của các mẫu cho ô màu của món (Task 488): màu của biến thể bán được giá > 0, bỏ trùng, theo SKU nhỏ nhất của
-- màu; mã màu lấy một giá trị khác rỗng nếu có.
SELECT v.product_id, v.color, coalesce(max(v.color_hex), '')::text AS color_hex
FROM catalog.variants_v AS v
WHERE v.product_id = ANY(@ids::uuid[]) AND v.sellable AND v.price > 0
GROUP BY v.product_id, v.color
ORDER BY v.product_id, min(v.sku), v.color;
