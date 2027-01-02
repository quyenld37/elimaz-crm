-- Thương hiệu (docs/plan/san-pham.md việc 15). Chạy trong tenancy.WithTenant; dùng chung cả cửa hàng. Khóa theo ADR-46 nhóm 4:
-- thương hiệu trước mẫu.

-- name: InsertBrand :one
INSERT INTO catalog.brands (tenant_id, name, code, note, position, status)
VALUES (@tenant_id, @name, @code, @note, @position, @status)
RETURNING id, name, code, note, position, status, version;

-- name: ListBrands :many
-- product_count: số mẫu chưa xóa đang gắn.
SELECT b.id, b.name, b.code, b.note, b.position, b.status, b.version,
       (SELECT count(*) FROM catalog.products AS p WHERE p.brand_id = b.id AND p.deleted_at IS NULL)::int AS product_count
FROM catalog.brands AS b
ORDER BY b.position, b.name, b.id;

-- name: LockBrand :one
SELECT id, name, code, note, position, status, version FROM catalog.brands WHERE id = @id FOR UPDATE;

-- name: ShareLockBrand :one
-- Gắn cho mẫu: xóa thương hiệu phải chờ.
SELECT id FROM catalog.brands WHERE id = @id FOR KEY SHARE;

-- name: UpdateBrand :one
UPDATE catalog.brands
SET name = @name, code = @code, note = @note, position = @position, status = @status, version = version + 1, updated_at = now()
WHERE id = @id AND version = @version
RETURNING version;

-- name: CountBrandProducts :one
SELECT count(*)::int FROM catalog.products WHERE brand_id = @id::uuid AND deleted_at IS NULL;

-- name: UnlinkDeletedProductsOfBrand :exec
-- Mẫu đã xóa (còn khôi phục được) bỏ thương hiệu sắp xóa.
UPDATE catalog.products SET brand_id = NULL WHERE brand_id = @id::uuid AND deleted_at IS NOT NULL;

-- name: DeleteBrand :exec
DELETE FROM catalog.brands WHERE id = @id;
