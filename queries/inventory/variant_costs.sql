-- Giá vốn của biến thể (SP-2, migration 0808). Chạy trong tenancy.WithTenant: RLS giới hạn trong tenant.

-- name: ListAverageCosts :many
-- Giá vốn của các biến thể đã có số; biến thể chưa có Giá vốn không có trong kết quả. Chỉ đọc, không khóa.
SELECT variant_id, avg_cost::bigint AS avg_cost
FROM inventory.variant_costs
WHERE variant_id = ANY (@variant_ids::uuid[]) AND avg_cost IS NOT NULL;

-- Tính Giá vốn (KHO-2). Thứ tự khóa (ADR-46 nhóm 11): variant_costs theo variant_id → stock_balances mọi kho của các mã
-- đó. Hai phiếu nhập cùng mã, kể cả ở hai kho, chờ nhau ở variant_costs.

-- name: EnsureVariantCosts :exec
-- Chèn dòng chưa có Giá vốn cho mã chưa có dòng, để có dòng mà khóa. Tenant lấy từ kho (RLS: chỉ kho của tenant này).
INSERT INTO inventory.variant_costs (tenant_id, variant_id)
SELECT w.tenant_id, v.id
FROM (SELECT tenant_id FROM inventory.warehouses LIMIT 1) AS w
CROSS JOIN unnest(@variant_ids::uuid[]) AS v (id)
ORDER BY v.id
ON CONFLICT (tenant_id, variant_id) DO NOTHING;

-- name: LockVariantCosts :many
SELECT variant_id, avg_cost
FROM inventory.variant_costs
WHERE variant_id = ANY (@variant_ids::uuid[])
ORDER BY variant_id
FOR UPDATE;

-- name: LockOnHandOfVariants :many
-- on_hand từng kho của các mã, đã khóa: tổng theo mã là "tồn" của công thức (gồm cả hàng đang giao).
SELECT variant_id, on_hand
FROM inventory.stock_balances
WHERE variant_id = ANY (@variant_ids::uuid[])
ORDER BY variant_id, warehouse_id
FOR UPDATE;

-- name: SetVariantCost :exec
UPDATE inventory.variant_costs
SET avg_cost = sqlc.narg(avg_cost)::bigint, updated_at = now()
WHERE variant_id = @variant_id;

-- name: ListCostEvents :many
-- Mọi thay đổi on_hand của các mã theo thứ tự id sổ (uuidv7 sinh sau khi đã có khóa; created_at là lúc transaction bắt
-- đầu nên có thể ngược). Dòng sổ của phiếu nhập, xuất thay bằng dòng phiếu hiện tại, đặt ở dòng sổ post đầu tiên của cả
-- phiếu (mã thêm vào lúc sửa phiếu cũng có chỗ); bút toán bù của lần sửa bị bỏ; phiếu đã xóa (có bước delete) bỏ cả.
-- Dòng sổ import, export không có phiếu cùng loại giữ nguyên. priced: chỉ dòng phiếu nhập có giá.
SELECT e.variant_id::uuid AS variant_id, e.qty::int AS qty, e.priced::bool AS priced, e.unit_cost::bigint AS unit_cost
FROM (
    SELECT l.variant_id, l.id AS pos, l.delta AS qty, false AS priced, 0::bigint AS unit_cost
    FROM inventory.stock_ledger AS l
    WHERE l.variant_id = ANY (@variant_ids::uuid[]) AND l.bucket = 'on_hand'
      AND NOT EXISTS (
          SELECT 1 FROM inventory.stock_documents AS d
          WHERE d.tenant_id = l.tenant_id AND d.id = l.doc_id AND d.kind = l.doc_type AND d.kind IN ('import', 'export')
      )
    UNION ALL
    SELECT dl.variant_id, p.id, CASE d.kind WHEN 'import' THEN dl.quantity ELSE -dl.quantity END,
           d.kind = 'import' AND dl.unit_cost IS NOT NULL, coalesce(dl.unit_cost, 0)
    FROM inventory.stock_document_lines AS dl
    JOIN inventory.stock_documents AS d ON d.tenant_id = dl.tenant_id AND d.id = dl.document_id
    CROSS JOIN LATERAL (
        SELECT l.id
        FROM inventory.stock_ledger AS l
        WHERE l.tenant_id = d.tenant_id AND l.doc_type = d.kind AND l.doc_id = d.id AND l.bucket = 'on_hand'
          AND l.step = 'post'
        ORDER BY l.id
        LIMIT 1
    ) AS p
    WHERE dl.variant_id = ANY (@variant_ids::uuid[]) AND d.kind IN ('import', 'export') AND d.status = 'posted'
      AND NOT EXISTS (
          SELECT 1 FROM inventory.stock_ledger AS x
          WHERE x.tenant_id = d.tenant_id AND x.doc_type = d.kind AND x.doc_id = d.id AND x.step = 'delete'
      )
) AS e
ORDER BY e.variant_id, e.pos;

-- name: ListImportedVariantsAfter :many
-- Lô mã > @after đã có trong phiếu nhập ghi sổ, theo mã tăng dần; lệnh recompute-variant-costs duyệt bằng câu này.
SELECT DISTINCT dl.variant_id
FROM inventory.stock_document_lines AS dl
JOIN inventory.stock_documents AS d ON d.tenant_id = dl.tenant_id AND d.id = dl.document_id
WHERE d.kind = 'import' AND d.status = 'posted' AND dl.variant_id > @after::uuid
ORDER BY dl.variant_id
LIMIT @max_rows::int;
