-- Danh bạ nhà cung cấp (kế hoạch M1, Task M1-29; Q33). Chạy trong tenancy.WithTenant: RLS giới hạn trong tenant.

-- name: InsertSupplier :one
INSERT INTO inventory.suppliers (tenant_id, name, name_search, phone, note)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @name, @name_search, @phone, @note)
RETURNING id, name, phone, note, status, version;

-- name: LockSupplier :one
-- Khóa dòng nhà cung cấp chưa xóa trước khi so version (ADR-46 nhóm 11: suppliers trước stock_documents).
SELECT id, name, phone, note, status, version
FROM inventory.suppliers
WHERE id = @id AND deleted_at IS NULL
FOR UPDATE;

-- name: ShareSupplier :one
-- Khóa chia sẻ khi tạo phiếu nhập: không ai lưu trữ nhà cung cấp tới hết transaction.
-- Nhà cung cấp đã xóa coi là không có (Task 570).
SELECT status
FROM inventory.suppliers
WHERE id = @id AND deleted_at IS NULL
FOR SHARE;

-- name: UpdateSupplier :one
UPDATE inventory.suppliers
SET name = @name, name_search = @name_search, phone = @phone, note = @note, status = @status,
    version = version + 1, updated_at = now()
WHERE id = @id AND version = @version
RETURNING id, name, phone, note, status, version;

-- name: ListSuppliers :many
-- q là chuỗi đã bỏ dấu, viết thường, đã thoát % và _ (rỗng: mọi dòng). Tối đa 200 dòng theo tên.
SELECT id, name, phone, note, status, version
FROM inventory.suppliers
WHERE deleted_at IS NULL
  AND (@q::text = '' OR name_search LIKE '%' || @q::text || '%' ESCAPE '\')
  AND (@include_archived::bool OR status = 'active')
ORDER BY name, id
LIMIT 200;

-- Xóa mềm 30 ngày (Task 570 / S1, HV23; ADR-49; migration 0544).

-- name: SupplierHasDraftImport :one
-- Có phiếu nhập nháp dùng nhà cung cấp (dòng nhà cung cấp đã khóa; phiếu mới giữ FOR SHARE nên không chen được).
SELECT EXISTS (SELECT 1 FROM inventory.stock_documents
               WHERE supplier_id = @supplier_id AND status = 'draft')::bool AS in_use;

-- name: SoftDeleteSupplier :one
UPDATE inventory.suppliers
SET deleted_at = now(), deleted_by = sqlc.narg(deleted_by)::uuid, version = version + 1, updated_at = now()
WHERE id = @id AND version = @version AND deleted_at IS NULL
RETURNING id, name, status, version, deleted_at;

-- name: LockDeletedSupplier :one
-- Nhà cung cấp trong "Đã xóa" để khôi phục; expired: xóa quá keep_days ngày hay đã dọn.
SELECT id, version, (purged_at IS NOT NULL OR deleted_at <= now() - make_interval(days => @keep_days::int))::bool AS expired
FROM inventory.suppliers
WHERE id = @id AND deleted_at IS NOT NULL
FOR UPDATE;

-- name: RestoreDeletedSupplier :one
-- Tên đã có nhà cung cấp chưa xóa khác dùng → unique suppliers_name_key (ErrSupplierNameTaken).
UPDATE inventory.suppliers
SET deleted_at = NULL, deleted_by = NULL, version = version + 1, updated_at = now()
WHERE id = @id AND version = @version AND deleted_at IS NOT NULL AND purged_at IS NULL
RETURNING id, name, phone, note, status, version;

-- name: ListDeletedSuppliers :many
-- "Đã xóa": xóa trong keep_days ngày gần nhất, chưa dọn, mới xóa trước (index suppliers_deleted); tối đa lim.
SELECT id, name, status, version, deleted_at, deleted_by
FROM inventory.suppliers
WHERE deleted_at IS NOT NULL AND purged_at IS NULL AND deleted_at > now() - make_interval(days => @keep_days::int)
ORDER BY deleted_at DESC, id DESC
LIMIT @lim::int;

-- name: PurgeExpiredSuppliers :execrows
-- Hàm dọn theo tenant: đặt purged_at, xóa SĐT, ghi chú (dữ liệu cá nhân) của tối đa lim nhà cung cấp xóa trước cutoff;
-- giữ tên cho phiếu cũ (ADR-49 mục 5).
UPDATE inventory.suppliers
SET purged_at = @now::timestamptz, phone = '', note = ''
WHERE id IN (
    SELECT s.id FROM inventory.suppliers AS s
    WHERE s.deleted_at IS NOT NULL AND s.purged_at IS NULL AND s.deleted_at <= @cutoff::timestamptz
    ORDER BY s.deleted_at, s.id
    LIMIT @lim::int
    FOR UPDATE SKIP LOCKED);
