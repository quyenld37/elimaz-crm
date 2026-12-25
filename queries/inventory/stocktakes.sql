-- Kiểm kho (kế hoạch M1, Task M1-35). Chạy trong tenancy.WithTenant: RLS giới hạn trong tenant. Thứ tự khóa
-- (ADR-46 nhóm 11): warehouses (chỉ lúc mở phiên) → stocktakes → stocktake_lines → stock_balances (theo variant_id tăng dần, một kho mỗi phiên).

-- name: NextStocktakeNumber :one
SELECT nextval('inventory.stocktake_code_seq')::bigint;

-- name: OpenStocktakeExists :one
-- Kho có phiên loại kind đang mở; bên gọi đã khóa dòng kho.
SELECT EXISTS (
    SELECT 1 FROM inventory.stocktakes WHERE warehouse_id = @warehouse_id AND status = 'open' AND kind = @kind
)::bool;

-- name: InsertStocktake :one
-- Tenant lấy từ kho.
INSERT INTO inventory.stocktakes (tenant_id, warehouse_id, code, started_by)
SELECT w.tenant_id, w.id, @code, sqlc.narg(started_by)::uuid
FROM inventory.warehouses AS w
WHERE w.id = @warehouse_id
RETURNING id;

-- name: LockStocktake :one
SELECT id, warehouse_id, status, version, kind
FROM inventory.stocktakes
WHERE id = @id
FOR UPDATE;

-- name: TouchStocktake :exec
-- Ghi dòng đếm: version phiên + 1 (đã khóa bằng LockStocktake, còn mở) để áp dụng đúng bản đã xem trước.
UPDATE inventory.stocktakes
SET version = version + 1, updated_at = now()
WHERE id = @id AND status = 'open';

-- name: GetStocktake :one
SELECT id, warehouse_id, code, status, started_by, applied_by, applied_at, created_at, version, kind
FROM inventory.stocktakes
WHERE id = @id;

-- name: GetStocktakeLine :one
SELECT version FROM inventory.stocktake_lines WHERE stocktake_id = @stocktake_id AND variant_id = @variant_id;

-- name: SnapshotForCount :many
-- Tồn trên kệ (on_hand − in_transit) và tổng bù trừ kiểm kho đã ghi vào sổ của từng biến thể ở kho, theo variant_id
-- tăng dần. Phải cùng một câu: hai số cùng một ảnh chụp thì bù trừ của phiên khác không bị tính sót hay tính hai lần.
SELECT x.variant_id::uuid AS variant_id, coalesce(b.on_hand - b.in_transit, 0)::int AS expected_on_shelf,
       coalesce((
           SELECT sum(g.delta) FROM inventory.stock_ledger AS g
           WHERE g.variant_id = x.variant_id AND g.warehouse_id = @warehouse_id::uuid
             AND g.doc_type = 'stocktake' AND g.bucket = 'on_hand'), 0)::bigint AS applied_before
FROM unnest(@variant_ids::uuid[]) AS x(variant_id)
LEFT JOIN inventory.stock_balances AS b ON b.variant_id = x.variant_id AND b.warehouse_id = @warehouse_id::uuid
ORDER BY x.variant_id;

-- name: EnsureStocktakeBalances :exec
-- Chèn dòng số dư 0 còn thiếu cho mọi mã của phiên, để LockStocktakeBalances khóa được đủ. Dòng đã có thì khóa luôn
-- trong lượt này theo variant_id (không chờ chéo với EnsureAndLockBalances); mã đã đếm ở kho thì hết là placeholder.
INSERT INTO inventory.stock_balances (tenant_id, variant_id, warehouse_id, seller_id)
SELECT l.tenant_id, l.variant_id, s.warehouse_id, l.seller_id
FROM inventory.stocktake_lines AS l
JOIN inventory.stocktakes AS s ON s.tenant_id = l.tenant_id AND s.id = l.stocktake_id
WHERE l.stocktake_id = @stocktake_id
ORDER BY l.variant_id
ON CONFLICT (tenant_id, variant_id, warehouse_id) DO UPDATE SET placeholder = false WHERE stock_balances.placeholder;

-- name: LockStocktakeBalances :many
-- Khóa số dư mọi mã của phiên theo variant_id tăng dần, trước khi đọc tổng bù trừ (ListStocktakeLines): phiên khác
-- cùng mã phải commit xong hoặc chờ.
SELECT b.variant_id
FROM inventory.stock_balances AS b
WHERE b.warehouse_id = @warehouse_id
  AND b.variant_id IN (SELECT l.variant_id FROM inventory.stocktake_lines AS l WHERE l.stocktake_id = @stocktake_id)
ORDER BY b.variant_id
FOR UPDATE;

-- name: InsertStocktakeLine :execrows
-- Người bán lấy từ biến thể (view công bố của catalog); biến thể không có → 0 dòng. Bên gọi đã khóa phiên và kiểm
-- dòng chưa có (GetStocktakeLine), nên stocktake_lines_variant_key chỉ là lớp sau.
INSERT INTO inventory.stocktake_lines
    (tenant_id, stocktake_id, variant_id, seller_id, expected_on_shelf, applied_before, counted, counted_at, counted_by)
SELECT s.tenant_id, s.id, v.variant_id, v.seller_id, @expected_on_shelf, @applied_before::bigint, @counted, now(),
       sqlc.narg(counted_by)::uuid
FROM inventory.stocktakes AS s
JOIN catalog.variants_v AS v ON v.variant_id = @variant_id::uuid
WHERE s.id = @stocktake_id;

-- name: UpdateStocktakeLine :execrows
-- Ghi lại số đếm khi version dòng còn khớp; chụp lại expected_on_shelf, applied_before.
UPDATE inventory.stocktake_lines
SET expected_on_shelf = @expected_on_shelf, applied_before = @applied_before::bigint, counted = @counted,
    counted_at = now(), counted_by = sqlc.narg(counted_by)::uuid, version = version + 1
WHERE stocktake_id = @stocktake_id AND variant_id = @variant_id AND version = @version;

-- name: ListStocktakeLines :many
-- Theo variant_id tăng dần (thứ tự khóa số dư khi áp dụng); kèm số dư hiện tại để xem trước (0 khi chưa có dòng số dư).
-- variant_id NULL: mọi dòng; khác NULL: chỉ dòng của biến thể đó. Biến thể, mẫu (view công bố của catalog, cả mẫu đã
-- xóa) và ảnh món như ListDocumentLineDetails; mẫu chưa có ảnh → uuid rỗng.
-- delta (ListStocktakes tính y hệt, sửa thì sửa cả hai): phiên mở = counted − (expected_on_shelf + tổng bù trừ hiện nay
-- − applied_before), applied_before trống thì counted − expected_on_shelf; phiên đã bù trừ đọc từ sổ, vì tổng bù trừ
-- khi đó đã gồm chính nó; phiên đã hủy giữ chênh lúc đếm.
SELECT l.variant_id, l.expected_on_shelf, l.counted,
       (CASE s.status
           WHEN 'applied' THEN (
               SELECT coalesce(sum(g.delta), 0) FROM inventory.stock_ledger AS g
               WHERE g.tenant_id = l.tenant_id AND g.variant_id = l.variant_id AND g.warehouse_id = s.warehouse_id
                 AND g.doc_type = 'stocktake' AND g.bucket = 'on_hand' AND g.doc_id = s.id)
           WHEN 'open' THEN l.counted - l.expected_on_shelf - coalesce((
               SELECT coalesce(sum(g.delta), 0) FROM inventory.stock_ledger AS g
               WHERE g.tenant_id = l.tenant_id AND g.variant_id = l.variant_id AND g.warehouse_id = s.warehouse_id
                 AND g.doc_type = 'stocktake' AND g.bucket = 'on_hand') - l.applied_before, 0)
           ELSE l.counted - l.expected_on_shelf
       END)::int AS delta,
       l.counted_at, l.counted_by, l.version,
       coalesce(b.on_hand, 0)::int AS on_hand, coalesce(b.held, 0)::int AS held,
       coalesce(b.in_transit, 0)::int AS in_transit, coalesce(b.damaged, 0)::int AS damaged,
       coalesce(b.on_hand - b.damaged - b.held - b.in_transit, 0)::int AS available,
       v.product_id, v.product_code, v.sku, v.barcode, v.product_name, v.color, v.size,
       coalesce(img.image_id, '00000000-0000-0000-0000-000000000000'::uuid)::uuid AS image_id,
       coalesce(img.file_id, '00000000-0000-0000-0000-000000000000'::uuid)::uuid AS image_file_id
FROM inventory.stocktake_lines AS l
JOIN inventory.stocktakes AS s ON s.tenant_id = l.tenant_id AND s.id = l.stocktake_id
JOIN catalog.variants_v AS v ON v.seller_id = l.seller_id AND v.variant_id = l.variant_id
LEFT JOIN LATERAL (
    SELECT pi.image_id, pi.file_id
    FROM catalog.product_images_v AS pi
    WHERE pi.product_id = v.product_id
    ORDER BY coalesce(pi.color = v.color, false) DESC, pi.position, pi.image_id
    LIMIT 1
) AS img ON true
LEFT JOIN inventory.stock_balances AS b
    ON b.tenant_id = l.tenant_id AND b.variant_id = l.variant_id AND b.warehouse_id = s.warehouse_id
WHERE l.stocktake_id = @stocktake_id AND (sqlc.narg(variant_id)::uuid IS NULL OR l.variant_id = sqlc.narg(variant_id)::uuid)
ORDER BY l.variant_id;

-- name: ApplyStocktake :one
-- Áp dụng: chỉ phiên mở đúng version và đúng loại (kiểm thường qua ApplyStocktake, mở sổ qua PostOpening, Task 262);
-- hai yêu cầu song song → một dòng đổi, bên kia 0 dòng (đọc lại sau khóa).
UPDATE inventory.stocktakes
SET status = 'applied', applied_by = sqlc.narg(applied_by)::uuid, applied_at = now(), version = version + 1,
    updated_at = now()
WHERE id = @id AND status = 'open' AND version = @version AND kind = @kind
RETURNING warehouse_id, code;

-- name: CancelStocktake :one
UPDATE inventory.stocktakes
SET status = 'cancelled', cancelled_by = sqlc.narg(cancelled_by)::uuid, cancelled_at = now(), version = version + 1,
    updated_at = now()
WHERE id = @id AND status = 'open' AND version = @version
RETURNING version;

-- name: ListStocktakes :many
-- Task 695: lần kiểm thường (không gồm mở sổ), mới nhất trước (id uuidv7 giảm dần), trang sau id con trỏ;
-- all_warehouses = false → chỉ các kho warehouse_ids. Số gộp từ dòng đếm (phiên chưa đếm: 0), chênh từng dòng theo
-- ListStocktakeLines.
SELECT s.id, s.warehouse_id, s.code, s.status, s.started_by, s.applied_at, s.created_at,
       coalesce(l.lines_counted, 0)::int AS lines_counted, coalesce(l.units_delta, 0)::int AS units_delta,
       coalesce(l.lines_diff, 0)::int AS lines_diff
FROM inventory.stocktakes AS s
LEFT JOIN LATERAL (
    SELECT count(*) AS lines_counted, sum(d.delta) AS units_delta, count(*) FILTER (WHERE d.delta <> 0) AS lines_diff
    FROM (
        SELECT CASE s.status
            WHEN 'applied' THEN (
                SELECT coalesce(sum(g.delta), 0) FROM inventory.stock_ledger AS g
                WHERE g.tenant_id = x.tenant_id AND g.variant_id = x.variant_id AND g.warehouse_id = s.warehouse_id
                  AND g.doc_type = 'stocktake' AND g.bucket = 'on_hand' AND g.doc_id = s.id)
            WHEN 'open' THEN x.counted - x.expected_on_shelf - coalesce((
                SELECT coalesce(sum(g.delta), 0) FROM inventory.stock_ledger AS g
                WHERE g.tenant_id = x.tenant_id AND g.variant_id = x.variant_id AND g.warehouse_id = s.warehouse_id
                  AND g.doc_type = 'stocktake' AND g.bucket = 'on_hand') - x.applied_before, 0)
            ELSE x.counted - x.expected_on_shelf
        END AS delta
        FROM inventory.stocktake_lines AS x
        WHERE x.tenant_id = s.tenant_id AND x.stocktake_id = s.id
    ) AS d
) AS l ON true
WHERE s.kind = 'regular'
  AND (@all_warehouses::bool OR s.warehouse_id = ANY (@warehouse_ids::uuid[]))
  AND (sqlc.narg(cursor)::uuid IS NULL OR s.id < sqlc.narg(cursor)::uuid)
ORDER BY s.id DESC
LIMIT @lim::int;
