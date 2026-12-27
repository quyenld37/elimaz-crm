-- Bảng tính đơn dự phòng và nhập lại (kế hoạch M7, Task 268 = M7-23). Chạy trong tenancy.WithTenant; RLS lọc theo
-- tenant. Thứ tự khóa ADR-46 nhóm 7: fallback_imports → fallback_import_rows (cuối nhóm); transaction tạo từng đơn chỉ
-- chèn fallback_import_rows, không khóa fallback_imports.

-- name: FallbackSellableVariants :many
-- Trang "Mã hàng" của mẫu: biến thể nhân viên bán được (gồm hàng Mới) của người bán, theo SKU.
SELECT sku, product_name, color, size, price
FROM catalog.variants_v
WHERE seller_id = @seller_id AND staff_sellable
ORDER BY sku;

-- name: FallbackVariantsBySKU :many
-- Tra SKU của tệp (đã viết hoa) trong người bán của đơn.
SELECT variant_id, sku, price
FROM catalog.variants_v
WHERE seller_id = @seller_id AND sku = ANY(@skus::text[]);

-- name: InsertSystemTrafficSource :one
-- Nguồn hệ thống (key cố định) tên name, đứng cuối danh sách. Trùng key hay trùng tên → không chèn, không dòng (bên
-- gọi đọc lại theo key, rồi thử tên khác).
INSERT INTO ord.traffic_sources (tenant_id, key, name, position)
SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid, @key::text, @name::text, coalesce(max(position), 0) + 1
FROM ord.traffic_sources
ON CONFLICT DO NOTHING
RETURNING id, coalesce(key, '')::text AS key, name, active, position, version;

-- name: InsertFallbackImport :one
-- Bản nhập queued; cùng tệp (băm) đã có → không dòng.
INSERT INTO ord.fallback_imports (tenant_id, file_id, file_sha256, created_by)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @file_id, @file_sha256, @created_by)
ON CONFLICT ON CONSTRAINT fallback_imports_file_key DO NOTHING
RETURNING id, tenant_id;

-- name: FallbackImportBySHA :one
SELECT id
FROM ord.fallback_imports
WHERE file_sha256 = @file_sha256;

-- name: GetFallbackImport :one
SELECT id, file_id, status, orders_total, orders_created, orders_duplicate, orders_failed, warnings, created_by,
       created_at, finished_at
FROM ord.fallback_imports
WHERE id = @id;

-- name: StartFallbackImport :execrows
-- Transaction đầu của lô: queued → running (lượt sau giữ running), tổng số đơn của tệp, cảnh báo của lô (đặt, không
-- nối: chạy lại cho cùng kết quả).
UPDATE ord.fallback_imports
SET status       = 'running',
    orders_total = @orders_total::int,
    warnings     = @warnings::text[]
WHERE id = @id AND status IN ('queued', 'running');

-- name: FinishFallbackImport :execrows
-- Transaction cuối của lô: bộ đếm từ các dòng kết quả, done.
UPDATE ord.fallback_imports AS i
SET status           = 'done',
    orders_created   = c.created,
    orders_duplicate = c.duplicate,
    orders_failed    = c.failed,
    finished_at      = @now::timestamptz
FROM (SELECT count(*) FILTER (WHERE outcome = 'created')::int   AS created,
             count(*) FILTER (WHERE outcome = 'duplicate')::int AS duplicate,
             count(*) FILTER (WHERE outcome = 'error')::int     AS failed
      FROM ord.fallback_import_rows
      WHERE import_id = @id) AS c
WHERE i.id = @id AND i.status = 'running';

-- name: FailFallbackImport :execrows
-- Lệnh hết lượt hay tệp không đọc được: bản nhập chưa xong thành failed (bộ đếm từ các dòng đã có), thêm mã lý do
-- vào warnings (không trùng).
UPDATE ord.fallback_imports AS i
SET status           = 'failed',
    warnings         = array_append(array_remove(i.warnings, @reason::text), @reason::text),
    orders_created   = c.created,
    orders_duplicate = c.duplicate,
    orders_failed    = c.failed,
    finished_at      = @now::timestamptz
FROM (SELECT count(*) FILTER (WHERE outcome = 'created')::int   AS created,
             count(*) FILTER (WHERE outcome = 'duplicate')::int AS duplicate,
             count(*) FILTER (WHERE outcome = 'error')::int     AS failed
      FROM ord.fallback_import_rows
      WHERE import_id = @id) AS c
WHERE i.id = @id AND i.status IN ('queued', 'running');

-- name: InsertFallbackImportRow :execrows
-- Kết quả một Mã dòng; đã có (lượt khác) → không chèn.
INSERT INTO ord.fallback_import_rows
    (tenant_id, import_id, row_code, first_row, outcome, order_id, variant_id, error_codes, needs_tracking_code)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @import_id, @row_code, @first_row, @outcome,
        sqlc.narg(order_id)::uuid, sqlc.narg(variant_id)::uuid, @error_codes::text[], @needs_tracking_code)
ON CONFLICT ON CONSTRAINT fallback_import_rows_code_key DO NOTHING;

-- name: FallbackImportRowCodes :many
-- Mã dòng đã có kết quả (lượt chạy lại bỏ qua).
SELECT row_code
FROM ord.fallback_import_rows
WHERE import_id = @import_id;

-- name: ListFallbackImportRows :many
-- Dòng kết quả theo số dòng Excel, kèm mã đơn của người bán của đơn dự phòng (người bán mặc định, ADR-29).
SELECT r.row_code, r.first_row, r.outcome, o.id AS order_id, coalesce(o.code, '')::text AS order_code, r.error_codes,
       r.needs_tracking_code
FROM ord.fallback_import_rows AS r
LEFT JOIN ord.orders AS o ON o.tenant_id = r.tenant_id AND o.id = r.order_id AND o.seller_id = @seller_id
    AND ord.order_visible(o.id)
WHERE r.import_id = @import_id
ORDER BY r.first_row, r.row_code;

-- name: FallbackImportFilesToExpire :many
-- Tệp của các lô đã kết thúc trước @before (hạn giữ tệp có dữ liệu người nhận, mô hình đe dọa M7 B6). Số lô nhỏ (vài
-- lần mỗi sự cố) nên không phân trang; tệp đã đánh dấu xóa được bỏ qua ở Go (files.Status).
SELECT file_id
FROM ord.fallback_imports
WHERE status IN ('done', 'failed') AND finished_at < @before::timestamptz
ORDER BY finished_at, id;
