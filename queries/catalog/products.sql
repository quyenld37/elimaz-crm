-- Mẫu sản phẩm (kế hoạch M1, Task M1-27). Chạy trong tenancy.WithTenant. Mọi câu đọc, khóa, sửa có seller_id (ADR-29;
-- tests/arch/sellerfilter_test.go, Task M1-37).

-- name: InsertProduct :one
-- id rỗng (uuid.Nil) → uuidv7() như mặc định của cột (id đặt trước: lệnh seed-web-fixture, Task 218); created_at NULL
-- → now() như mặc định của cột (đặt trước: seed-web-fixture, Task 511). Không nhắc cột số đo (Task 516: SetProductMeasure),
-- để test dựng dữ liệu trên schema trước 0535 (catalogtest.Product) vẫn chạy.
INSERT INTO catalog.products (id, tenant_id, seller_id, code, name, name_search, description, article, status, created_at)
VALUES (coalesce(nullif(@id::uuid, '00000000-0000-0000-0000-000000000000'), uuidv7()), @tenant_id, @seller_id, @code, @name, @name_search, @description, @article, @status,
        coalesce(sqlc.narg(created_at)::timestamptz, now()))
RETURNING id, version;

-- name: SetProductMeasure :exec
-- Số đo của mẫu vừa tạo trong cùng transaction (Task 516; NULL là chưa nhập). Không tăng version: là một phần của lần
-- tạo; sửa số đo sau đó đi qua UpdateProduct.
UPDATE catalog.products
SET length_mm = sqlc.narg(length_mm)::int, width_mm = sqlc.narg(width_mm)::int, height_mm = sqlc.narg(height_mm)::int
WHERE seller_id = @seller_id AND id = @id;

-- name: GetProduct :one
SELECT id, seller_id, code, name, description, article, status, version, length_mm, width_mm, height_mm
FROM catalog.products
WHERE seller_id = @seller_id AND id = @id AND deleted_at IS NULL;

-- name: LockProduct :one
SELECT id, seller_id, code, name, description, article, status, version, length_mm, width_mm, height_mm
FROM catalog.products
WHERE seller_id = @seller_id AND id = @id AND deleted_at IS NULL
FOR UPDATE;

-- name: UpdateProduct :one
UPDATE catalog.products
SET name = @name, name_search = @name_search, description = @description, article = @article, status = @status,
    length_mm = sqlc.narg(length_mm)::int, width_mm = sqlc.narg(width_mm)::int, height_mm = sqlc.narg(height_mm)::int,
    version = version + 1, updated_at = now()
WHERE seller_id = @seller_id AND id = @id AND version = @version
RETURNING version;

-- name: BumpProductVersion :one
-- Mẫu đổi vì biến thể của nó đổi: version tăng (Seq của product.updated).
UPDATE catalog.products
SET version = version + 1, updated_at = now()
WHERE seller_id = @seller_id AND id = @id AND version = @version
RETURNING version;

-- name: SetProductCategory :one
-- Phân loại mẫu (Task M1-34): đổi danh mục, version tăng (Seq của product.updated).
UPDATE catalog.products
SET category_id = sqlc.narg(category_id), version = version + 1, updated_at = now()
WHERE seller_id = @seller_id AND id = @id AND version = @version
RETURNING version;

-- name: GetProductCategory :one
SELECT category_id, version
FROM catalog.products
WHERE seller_id = @seller_id AND id = @id AND deleted_at IS NULL;

-- Xóa mềm 30 ngày (Task 570 / S1, HV23; ADR-49; migration 0545).

-- name: SoftDeleteProduct :one
-- Mẫu đang dùng đã khóa (LockProduct) chuyển vào "Đã xóa"; version tăng (Seq của product.updated: website gỡ mẫu).
UPDATE catalog.products
SET deleted_at = now(), deleted_by = sqlc.narg(deleted_by)::uuid, version = version + 1, updated_at = now()
WHERE seller_id = @seller_id AND id = @id AND version = @version AND deleted_at IS NULL
RETURNING version, deleted_at;

-- name: LockDeletedProduct :one
-- Mẫu trong "Đã xóa" (chưa dọn) để khôi phục; expired: xóa quá keep_days ngày hay đã dọn.
SELECT id, version, deleted_at, (purged_at IS NOT NULL OR deleted_at <= now() - make_interval(days => @keep_days::int))::bool AS expired
FROM catalog.products
WHERE seller_id = @seller_id AND id = @id AND deleted_at IS NOT NULL
FOR UPDATE;

-- name: RestoreDeletedProduct :one
UPDATE catalog.products
SET deleted_at = NULL, deleted_by = NULL, version = version + 1, updated_at = now()
WHERE seller_id = @seller_id AND id = @id AND version = @version AND deleted_at IS NOT NULL AND purged_at IS NULL
RETURNING version;

-- name: ListDeletedProducts :many
-- "Đã xóa": mẫu xóa trong keep_days ngày gần nhất, chưa dọn, mới xóa trước (index products_deleted); tối đa lim.
SELECT id, code, name, status, version, deleted_at, deleted_by
FROM catalog.products
WHERE seller_id = @seller_id AND deleted_at IS NOT NULL AND purged_at IS NULL
  AND deleted_at > now() - make_interval(days => @keep_days::int)
ORDER BY deleted_at DESC, id DESC
LIMIT @lim::int;

-- name: DeletedProductCode :one
-- Mã mẫu đang bị một mẫu đã xóa giữ chỗ (tạo mẫu mới trùng → ErrCodeDeleted thay cho ErrCodeTaken).
SELECT EXISTS (SELECT 1 FROM catalog.products
               WHERE seller_id = @seller_id AND code = @code AND deleted_at IS NOT NULL)::bool AS held;

-- name: PurgeExpiredProducts :execrows
-- Hàm dọn theo tenant: mẫu xóa trước cutoff, chưa dọn, của các người bán sellers, tối đa lim dòng mỗi lần (SKIP LOCKED:
-- không chờ khôi phục đang chạy). Chỉ đặt purged_at; dòng còn cho chứng từ cũ, mã vẫn giữ chỗ (ADR-49 mục 5).
UPDATE catalog.products
SET purged_at = @now::timestamptz
WHERE seller_id = ANY(@sellers::uuid[]) AND id IN (
    SELECT p.id FROM catalog.products AS p
    WHERE p.seller_id = ANY(@sellers::uuid[]) AND p.deleted_at IS NOT NULL AND p.purged_at IS NULL
      AND p.deleted_at <= @cutoff::timestamptz
    ORDER BY p.deleted_at, p.id
    LIMIT @lim::int
    FOR UPDATE SKIP LOCKED);
