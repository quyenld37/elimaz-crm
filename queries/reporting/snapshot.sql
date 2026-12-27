-- Chụp tồn hằng ngày (kế hoạch M6, Task 233; Q7). Chạy trong tenancy.WithTenant, transaction của việc
-- reporting.stock_snapshot. Đọc tồn qua view công bố của inventory; ghi chỉ thêm vào hai bảng chụp của reporting
-- (ADR-46 nhóm 12a: stock_snapshot_days trước stock_daily_snapshots).

-- name: SnapshotBounds :one
-- Ngày chụp gần nhất ('' khi chưa chụp) và mốc ghi sổ đầu tiên của tenant (has_ledger = false khi chưa có sổ; khi đó
-- first_ledger_at là giá trị giữ chỗ, không dùng). Chỉ mục stock_ledger_created (tenant_id, created_at) của 0603.
WITH first_ledger AS (SELECT min(created_at) AS at FROM inventory.stock_ledger_v)
SELECT coalesce((SELECT to_char(max(day), 'YYYY-MM-DD') FROM reporting.stock_snapshot_days), '')::text AS last_day,
       (f.at IS NOT NULL)::boolean AS has_ledger,
       coalesce(f.at, 'epoch'::timestamptz)::timestamptz AS first_ledger_at
FROM first_ledger AS f;

-- name: TakeSnapshot :one
-- Chụp ngày day với mốc cutoff (24:00 giờ VN của day) trong MỘT câu: số dư hiện tại trừ tổng sổ ghi từ mốc trở đi,
-- đọc cùng một ảnh dữ liệu. Chỉ giữ dòng có ít nhất một ngăn khác 0. on_hand giữ đúng số
-- âm (bán âm, 0819); ngăn khác kẹp về 0 (QĐ-233-1: sổ ghi mốc lúc bắt đầu transaction, nên tổng trước mốc có thể âm khi hai transaction quanh mốc commit ngược thứ tự). Dòng ngày chèn
-- ON CONFLICT DO NOTHING: lượt chạy trùng chờ lượt trước commit rồi không chèn gì; dòng chụp chỉ chèn khi dòng ngày
-- vừa được chèn. taken = 1 khi lượt này chụp ngày đó.
WITH after AS (
    SELECT warehouse_id, variant_id,
           coalesce(sum(delta) FILTER (WHERE bucket = 'on_hand'), 0) AS on_hand,
           coalesce(sum(delta) FILTER (WHERE bucket = 'held'), 0) AS held,
           coalesce(sum(delta) FILTER (WHERE bucket = 'in_transit'), 0) AS in_transit,
           coalesce(sum(delta) FILTER (WHERE bucket = 'damaged'), 0) AS damaged
    FROM inventory.stock_ledger_v
    WHERE created_at >= sqlc.arg(cutoff)::timestamptz
    GROUP BY warehouse_id, variant_id
), src AS (
    SELECT b.warehouse_id, b.variant_id, b.seller_id,
           (b.on_hand - coalesce(a.on_hand, 0))::int AS on_hand,
           greatest(b.held - coalesce(a.held, 0), 0)::int AS held,
           greatest(b.in_transit - coalesce(a.in_transit, 0), 0)::int AS in_transit,
           greatest(b.damaged - coalesce(a.damaged, 0), 0)::int AS damaged
    FROM inventory.stock_available_v AS b
    LEFT JOIN after AS a ON a.warehouse_id = b.warehouse_id AND a.variant_id = b.variant_id
), keep AS (
    SELECT * FROM src WHERE on_hand <> 0 OR held <> 0 OR in_transit <> 0 OR damaged <> 0
), taken_day AS (
    INSERT INTO reporting.stock_snapshot_days (tenant_id, day, cutoff_at, row_count)
    SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid, sqlc.arg(day)::text::date,
           sqlc.arg(cutoff)::timestamptz, (SELECT count(*) FROM keep)
    ON CONFLICT (tenant_id, day) DO NOTHING
    RETURNING day
), ins AS (
    INSERT INTO reporting.stock_daily_snapshots (tenant_id, day, warehouse_id, variant_id, seller_id, on_hand, held,
        in_transit, damaged)
    SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid, d.day, k.warehouse_id, k.variant_id, k.seller_id,
           k.on_hand, k.held, k.in_transit, k.damaged
    FROM keep AS k CROSS JOIN taken_day AS d
    RETURNING 1
)
SELECT (SELECT count(*) FROM taken_day)::int AS taken, (SELECT count(*) FROM ins)::int AS row_count;
