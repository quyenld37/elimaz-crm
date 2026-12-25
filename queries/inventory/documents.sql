-- Chứng từ kho (kế hoạch M1, Task M1-29). Chạy trong tenancy.WithTenant: RLS giới hạn trong tenant. Thứ tự khóa
-- (ADR-46 nhóm 11): suppliers → stock_documents → stock_document_lines → stock_document_revisions → variant_costs (phiếu
-- nhập, sửa và xóa phiếu) → stock_balances.

-- name: NextDocumentNumber :one
SELECT nextval('inventory.stock_document_code_seq')::bigint;

-- name: InsertDocument :one
-- Tenant lấy từ kho (RLS: kho của tenant khác không thấy → 0 dòng → không có kho).
INSERT INTO inventory.stock_documents (tenant_id, warehouse_id, code, kind, party, supplier_id, note, created_by)
SELECT w.tenant_id, w.id, @code, @kind, @party, sqlc.narg(supplier_id)::uuid, @note, sqlc.narg(created_by)::uuid
FROM inventory.warehouses AS w
WHERE w.id = @warehouse_id
RETURNING id;

-- name: LockDocument :one
SELECT id, kind, status, version
FROM inventory.stock_documents
WHERE id = @id
FOR UPDATE;

-- name: GetDocument :one
SELECT d.id, d.warehouse_id, d.code, d.kind, d.status, d.supplier_id, coalesce(s.name, '')::text AS supplier_name,
       d.note, d.created_by, d.posted_by, d.posted_at, d.created_at, d.version, d.party, d.deleted_at
FROM inventory.stock_documents AS d
LEFT JOIN inventory.suppliers AS s ON s.tenant_id = d.tenant_id AND s.id = d.supplier_id
WHERE d.id = @id;

-- name: ListDocumentLines :many
-- Theo variant_id tăng dần: đúng thứ tự khóa số dư khi ghi sổ (một kho mỗi phiếu).
SELECT variant_id, quantity, unit_cost
FROM inventory.stock_document_lines
WHERE document_id = @document_id
ORDER BY variant_id;

-- name: ListDocumentLineDetails :many
-- Đường đọc một phiếu: dòng kèm biến thể, mẫu (view công bố của catalog, cả mẫu đã xóa) và ảnh món: cùng màu trước, rồi
-- theo vị trí; mẫu chưa có ảnh → uuid rỗng. Theo variant_id như ListDocumentLines.
SELECT l.variant_id, l.quantity, l.unit_cost, l.seller_id, v.product_id, v.sku, v.barcode, v.product_name, v.color, v.size,
       coalesce(img.image_id, '00000000-0000-0000-0000-000000000000'::uuid)::uuid AS image_id,
       coalesce(img.file_id, '00000000-0000-0000-0000-000000000000'::uuid)::uuid AS image_file_id
FROM inventory.stock_document_lines AS l
JOIN catalog.variants_v AS v ON v.seller_id = l.seller_id AND v.variant_id = l.variant_id
LEFT JOIN LATERAL (
    SELECT pi.image_id, pi.file_id
    FROM catalog.product_images_v AS pi
    WHERE pi.product_id = v.product_id
    ORDER BY coalesce(pi.color = v.color, false) DESC, pi.position, pi.image_id
    LIMIT 1
) AS img ON true
WHERE l.document_id = @document_id
ORDER BY l.variant_id;

-- name: DeleteDocumentLines :exec
DELETE FROM inventory.stock_document_lines WHERE document_id = @document_id;

-- name: InsertDocumentLine :execrows
-- Người bán lấy từ biến thể (view công bố của catalog); biến thể không có → 0 dòng.
INSERT INTO inventory.stock_document_lines (tenant_id, document_id, variant_id, seller_id, quantity, unit_cost)
SELECT d.tenant_id, d.id, v.variant_id, v.seller_id, @quantity, sqlc.narg(unit_cost)::bigint
FROM inventory.stock_documents AS d
JOIN catalog.variants_v AS v ON v.variant_id = @variant_id::uuid
WHERE d.id = @document_id;

-- name: TouchDocument :one
-- Sửa nháp (thay dòng): version + 1 khi còn nháp và version khớp (đã khóa dòng bằng LockDocument).
UPDATE inventory.stock_documents
SET version = version + 1, updated_at = now()
WHERE id = @id AND status = 'draft' AND version = @version
RETURNING version;

-- name: PostDocument :one
-- Ghi sổ: chỉ phiếu nháp đúng version; hai yêu cầu song song → một dòng đổi, bên kia 0 dòng (đọc lại sau khóa).
UPDATE inventory.stock_documents
SET status = 'posted', posted_by = sqlc.narg(posted_by)::uuid, posted_at = now(), version = version + 1,
    updated_at = now()
WHERE id = @id AND status = 'draft' AND version = @version
RETURNING kind, warehouse_id;

-- name: LockPostedDocument :one
-- Đường sửa, xóa phiếu đã ghi sổ (KHO-5). legacy: phiếu của hàng hoàn đơn cũ; câu con không bị khóa.
SELECT d.kind, d.status, d.version, d.warehouse_id, d.party, d.note, (d.supplier_id IS NOT NULL)::bool AS has_supplier,
       (d.deleted_at IS NOT NULL)::bool AS deleted,
       EXISTS (SELECT 1 FROM inventory.legacy_returns AS r WHERE r.stock_document_id = d.id)::bool AS legacy
FROM inventory.stock_documents AS d
WHERE d.id = @id
FOR UPDATE OF d;

-- name: AllowPostedLines :exec
-- Cho đổi dòng của đúng phiếu đã ghi sổ document_id (trigger stock_document_lines_draft_only, 0815); chuỗi rỗng: đóng
-- lại. Chỉ có hiệu lực trong transaction này.
SELECT set_config('app.stock_document_edit', @document_id::text, true);

-- name: UpdatePostedDocument :one
-- Bên gọi đã khóa phiếu và kiểm version.
UPDATE inventory.stock_documents
SET party = @party, note = @note, revision = revision + 1, version = version + 1, updated_at = now()
WHERE id = @id AND status = 'posted' AND deleted_at IS NULL AND version = @version
RETURNING revision;

-- name: DeletePostedDocument :one
UPDATE inventory.stock_documents
SET deleted_at = now(), deleted_by = sqlc.narg(deleted_by)::uuid, revision = revision + 1, version = version + 1,
    updated_at = now()
WHERE id = @id AND status = 'posted' AND deleted_at IS NULL AND version = @version
RETURNING revision;

-- name: InsertDocumentRevision :exec
INSERT INTO inventory.stock_document_revisions (tenant_id, document_id, revision, action, actor_id, before, after)
SELECT d.tenant_id, d.id, d.revision, @action, sqlc.narg(actor_id)::uuid, @before::jsonb, sqlc.narg(after)::jsonb
FROM inventory.stock_documents AS d
WHERE d.id = @document_id;

-- name: CancelDocument :one
UPDATE inventory.stock_documents
SET status = 'cancelled', cancelled_by = sqlc.narg(cancelled_by)::uuid, cancelled_at = now(), version = version + 1,
    updated_at = now()
WHERE id = @id AND status = 'draft' AND version = @version
RETURNING version;

-- name: ListDocuments :many
-- Mới nhất trước (id uuidv7 giảm dần), trang sau id con trỏ. all_warehouses = false → chỉ các kho warehouse_ids.
SELECT d.id, d.warehouse_id, d.code, d.kind, d.status, d.supplier_id, coalesce(s.name, '')::text AS supplier_name,
       d.note, d.created_by, d.posted_by, d.posted_at, d.created_at, d.version, d.party, d.deleted_at
FROM inventory.stock_documents AS d
LEFT JOIN inventory.suppliers AS s ON s.tenant_id = d.tenant_id AND s.id = d.supplier_id
WHERE (@all_warehouses::bool OR d.warehouse_id = ANY (@warehouse_ids::uuid[]))
  AND d.deleted_at IS NULL
  AND (sqlc.narg(status)::text IS NULL OR d.status = sqlc.narg(status)::text)
  AND (sqlc.narg(kind)::text IS NULL OR d.kind = sqlc.narg(kind)::text)
  AND (sqlc.narg(cursor)::uuid IS NULL OR d.id < sqlc.narg(cursor)::uuid)
ORDER BY d.id DESC
LIMIT @lim::int;

-- name: ListDocumentTotals :many
-- Task 696: tổng mỗi phiếu ids cho danh sách. total_units cộng có dấu (điều chỉnh âm là giảm); has_value chỉ khi mọi
-- dòng có giá nhập và tổng số cái × giá (tính bằng numeric, không tràn) trong 0…9007199254740991; không thì
-- total_value = 0. Phiếu chưa có dòng không có trong kết quả.
SELECT t.document_id, t.total_units, t.has_value,
       (CASE WHEN t.has_value THEN t.value ELSE 0 END)::bigint AS total_value
FROM (
    SELECT document_id, coalesce(sum(quantity), 0)::int AS total_units, sum(quantity::numeric * unit_cost) AS value,
           (count(unit_cost) = count(*) AND sum(quantity::numeric * unit_cost) BETWEEN 0 AND 9007199254740991)::bool
               AS has_value
    FROM inventory.stock_document_lines
    WHERE document_id = ANY (@ids::uuid[])
    GROUP BY document_id
) AS t;
