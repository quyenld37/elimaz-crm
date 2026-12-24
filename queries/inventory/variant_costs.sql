-- Giá vốn của biến thể (SP-2, migration 0808). Chạy trong tenancy.WithTenant: RLS giới hạn trong tenant.

-- name: ListAverageCosts :many
-- Giá vốn của các biến thể đã có số; biến thể chưa có Giá vốn không có trong kết quả. Chỉ đọc, không khóa.
SELECT variant_id, avg_cost::bigint AS avg_cost
FROM inventory.variant_costs
WHERE variant_id = ANY (@variant_ids::uuid[]) AND avg_cost IS NOT NULL;
