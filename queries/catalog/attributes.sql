-- Thuộc tính và giá trị (kế hoạch M1, Task M1-34). Chạy trong tenancy.WithTenant; dùng chung cả cửa hàng.

-- name: InsertAttribute :one
INSERT INTO catalog.attributes (tenant_id, code, name, position)
VALUES (@tenant_id, @code, @name, @position)
RETURNING id, code, name, position, version;

-- name: InsertAttributeIfMissing :exec
INSERT INTO catalog.attributes (tenant_id, code, name, position)
VALUES (@tenant_id, @code, @name, @position)
ON CONFLICT (tenant_id, code) DO NOTHING;

-- name: InsertAttributeValue :one
INSERT INTO catalog.attribute_values (tenant_id, attribute_id, value, position)
VALUES (@tenant_id, @attribute_id, @value, @position)
RETURNING id, attribute_id, value, position, version;

-- name: ListAttributes :many
SELECT id, code, name, position, version FROM catalog.attributes ORDER BY position, code, id;

-- name: ListAttributeValues :many
SELECT id, attribute_id, value, position, version FROM catalog.attribute_values ORDER BY attribute_id, position, value, id;

-- name: DeleteProductAttributeValues :exec
DELETE FROM catalog.product_attribute_values WHERE product_id = @product_id;

-- name: InsertProductAttributeValues :exec
INSERT INTO catalog.product_attribute_values (tenant_id, product_id, attribute_value_id)
SELECT @tenant_id, @product_id, unnest(@attribute_value_ids::uuid[]);

-- name: ListProductAttributeValueIDs :many
SELECT attribute_value_id FROM catalog.product_attribute_values WHERE product_id = @product_id
ORDER BY attribute_value_id;

-- Sửa, xóa thuộc tính và giá trị (SP-4). Khóa theo ADR-46 nhóm 4. Dòng thuộc tính, giá trị khóa FOR NO KEY UPDATE để
-- không chặn khóa ngoại (FOR KEY SHARE) của SetClassification đang giữ dòng mẫu; chỉ nâng lên FOR UPDATE sau khi đã
-- khóa xong các mẫu.

-- name: LockAttribute :one
SELECT id, code, name, position, version, required_for_shelf FROM catalog.attributes WHERE id = @id FOR NO KEY UPDATE;

-- name: LockAttributeForDelete :one
SELECT id FROM catalog.attributes WHERE id = @id FOR UPDATE;

-- name: GetAttributeValueAttributeID :one
SELECT attribute_id FROM catalog.attribute_values WHERE id = @id;

-- name: LockAttributeValue :one
SELECT id, attribute_id, value, position, version FROM catalog.attribute_values WHERE id = @id FOR NO KEY UPDATE;

-- name: ListValuesOfAttribute :many
SELECT id, value FROM catalog.attribute_values WHERE attribute_id = @attribute_id ORDER BY id;

-- name: LockValuesOfAttribute :many
SELECT id FROM catalog.attribute_values WHERE attribute_id = @attribute_id ORDER BY id FOR NO KEY UPDATE;

-- name: LockAttributeValuesForDelete :many
SELECT id FROM catalog.attribute_values WHERE id = ANY(@ids::uuid[]) ORDER BY id FOR UPDATE;

-- name: UpdateAttribute :one
UPDATE catalog.attributes SET name = @name, position = @position, version = version + 1
WHERE id = @id AND version = @version
RETURNING version;

-- name: UpdateAttributeValue :one
UPDATE catalog.attribute_values SET value = @value, position = @position, version = version + 1
WHERE id = @id AND version = @version
RETURNING version;

-- name: DeleteAttribute :exec
DELETE FROM catalog.attributes WHERE id = @id;

-- name: DeleteAttributeValuesByID :exec
DELETE FROM catalog.attribute_values WHERE id = ANY(@ids::uuid[]);

-- name: CountAttributeUsage :many
-- Số mẫu chưa xóa dùng mỗi thuộc tính và mỗi giá trị (id là mã thuộc tính hoặc mã giá trị). Màu, size còn lưu bằng chữ
-- ở biến thể. Một mẫu khớp nhiều chỗ tính một lần.
WITH used AS (
    SELECT av.attribute_id, av.id AS value_id, p.id AS product_id
    FROM catalog.attribute_values AS av
    JOIN catalog.product_attribute_values AS pav ON pav.attribute_value_id = av.id
    JOIN catalog.products AS p ON p.id = pav.product_id
    WHERE p.deleted_at IS NULL
    UNION ALL
    SELECT av.attribute_id, av.id, p.id
    FROM catalog.attributes AS a
    JOIN catalog.attribute_values AS av ON av.attribute_id = a.id
    JOIN catalog.variants AS v ON v.color = av.value
    JOIN catalog.products AS p ON p.id = v.product_id
    WHERE a.code = 'color' AND p.deleted_at IS NULL
    UNION ALL
    SELECT av.attribute_id, av.id, p.id
    FROM catalog.attributes AS a
    JOIN catalog.attribute_values AS av ON av.attribute_id = a.id
    JOIN catalog.variants AS v ON v.size = av.value
    JOIN catalog.products AS p ON p.id = v.product_id
    WHERE a.code = 'size' AND p.deleted_at IS NULL
)
SELECT u.attribute_id AS id, count(DISTINCT u.product_id)::int AS products FROM used AS u GROUP BY u.attribute_id
UNION ALL
SELECT u.value_id, count(DISTINCT u.product_id)::int FROM used AS u GROUP BY u.value_id;

-- name: LockProductsByOptionName :many
-- Mẫu (cả đã xóa, còn khôi phục được) có biến thể hay ảnh mang đúng tên màu, size name; code là 'color' hoặc 'size'.
SELECT p.id, p.seller_id, p.version
FROM catalog.products AS p
WHERE EXISTS (
        SELECT 1 FROM catalog.variants AS v
        WHERE v.product_id = p.id
          AND ((@code::text = 'color' AND v.color = @name::text) OR (@code::text = 'size' AND v.size = @name::text)))
   OR (@code::text = 'color' AND EXISTS (
        SELECT 1 FROM catalog.product_images AS i WHERE i.product_id = p.id AND i.color = @name::text))
ORDER BY p.id
FOR UPDATE OF p;

-- name: LockImagesByColor :many
SELECT id FROM catalog.product_images
WHERE product_id = ANY(@product_ids::uuid[]) AND color = @color::text
ORDER BY id
FOR UPDATE;

-- name: RenameImageColor :exec
UPDATE catalog.product_images SET color = @new_name::text
WHERE product_id = ANY(@product_ids::uuid[]) AND color = @old_name::text;

-- name: LockVariantsByOptionName :many
SELECT id FROM catalog.variants
WHERE product_id = ANY(@product_ids::uuid[])
  AND ((@code::text = 'color' AND color = @name::text) OR (@code::text = 'size' AND size = @name::text))
ORDER BY id
FOR UPDATE;

-- name: RenameVariantColor :exec
UPDATE catalog.variants SET color = @new_name, version = version + 1, updated_at = now()
WHERE product_id = ANY(@product_ids::uuid[]) AND color = @old_name;

-- name: RenameVariantSize :exec
UPDATE catalog.variants SET size = @new_name, version = version + 1, updated_at = now()
WHERE product_id = ANY(@product_ids::uuid[]) AND size = @old_name;

-- name: LockDeletedProductsByValues :many
-- Mẫu đã xóa còn dòng nối tới các giá trị: khóa để không ai khôi phục giữa lúc đếm và lúc xóa.
SELECT p.id
FROM catalog.products AS p
WHERE p.deleted_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM catalog.product_attribute_values AS pav
    WHERE pav.product_id = p.id AND pav.attribute_value_id = ANY(@value_ids::uuid[]))
ORDER BY p.id
FOR UPDATE OF p;

-- name: DeleteDeletedProductValueLinks :exec
DELETE FROM catalog.product_attribute_values AS pav
USING catalog.products AS p
WHERE p.id = pav.product_id AND p.deleted_at IS NOT NULL AND pav.attribute_value_id = ANY(@value_ids::uuid[]);
