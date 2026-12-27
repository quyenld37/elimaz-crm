-- Theo dõi sát 14 ngày sau mở bán (kế hoạch M7, Task 271 = M7-26). Chạy trong tenancy.WithTenant. Thứ tự khóa ADR-46
-- nhóm 12a: launch_runs (FOR UPDATE) → watch_days. Số liệu của ngày đọc qua view công bố của module chủ (docs/views.md);
-- chỉ số đếm và cờ.

-- name: GetLiveRunForWatch :one
-- Lượt live đã hoàn tất (điểm không quay lại): mỗi shop tối đa một (chỉ số launch_runs_one_live_completed).
SELECT id, decider_user_id, point_of_no_return_at, watch_closed_at, watch_closed_by
FROM reporting.launch_runs
WHERE mode = 'live' AND status = 'completed';

-- name: LockLiveRunForWatch :one
SELECT id, decider_user_id, point_of_no_return_at, watch_closed_at
FROM reporting.launch_runs
WHERE mode = 'live' AND status = 'completed'
FOR UPDATE;

-- name: CloseWatchRun :execrows
UPDATE reporting.launch_runs
SET watch_closed_at = @now, watch_closed_by = @by, version = version + 1
WHERE id = @id AND watch_closed_at IS NULL;

-- name: WatchStockRun :one
-- Lần đối chiếu tồn cuối cùng có ran_at trong [from_at, to_at); không có dòng → thiếu số liệu.
SELECT ok
FROM inventory.reconcile_runs_v
WHERE ran_at >= sqlc.arg(from_at)::timestamptz AND ran_at < sqlc.arg(to_at)::timestamptz
ORDER BY ran_at DESC, run_id DESC
LIMIT 1;

-- name: WatchCodRun :one
-- Lần đối chiếu COD cuối cùng trong ngày: đạt khi ok và không phát hiện nào.
SELECT (ok AND findings = 0)::bool AS clean
FROM cash.reconcile_runs_v
WHERE ran_at >= sqlc.arg(from_at)::timestamptz AND ran_at < sqlc.arg(to_at)::timestamptz
ORDER BY ran_at DESC, id DESC
LIMIT 1;

-- name: WatchDayCounts :one
-- Số đếm của ngày [from_at, to_at); phiếu điều chỉnh tính từ sau mở sổ (opened_at) tới hết ngày.
SELECT (SELECT coalesce(sum(missing), 0) FROM conversation.delivery_audits_v
        WHERE status = 'done' AND window_start >= sqlc.arg(from_at)::timestamptz
          AND window_start < sqlc.arg(to_at)::timestamptz)::int AS msg_missing,
       (SELECT count(*) FROM fulfillment.unmatched_carrier_events_v
        WHERE last_seen_at >= sqlc.arg(from_at)::timestamptz AND last_seen_at < sqlc.arg(to_at)::timestamptz)::int AS unmatched_carrier_events,
       (SELECT count(*) FROM inventory.legacy_returns_v
        WHERE created_at >= sqlc.arg(from_at)::timestamptz AND created_at < sqlc.arg(to_at)::timestamptz)::int AS legacy_returns,
       (SELECT count(DISTINCT doc_id) FROM inventory.stock_ledger_v
        WHERE doc_type = 'adjust' AND created_at >= sqlc.arg(opened_at)::timestamptz
          AND created_at < sqlc.arg(to_at)::timestamptz)::int AS adjustments_since_opening,
       (SELECT count(*) FROM ord.orders_v
        WHERE created_at >= sqlc.arg(from_at)::timestamptz AND created_at < sqlc.arg(to_at)::timestamptz
          AND deleted_at IS NULL AND order_type <> 'customer_return')::int AS orders;

-- name: UpsertWatchDay :exec
INSERT INTO reporting.watch_days (tenant_id, day, computed_at, stock_ok, cod_ok, in_doubt_over_24h, dead_open,
                                  urgent_alerts, inbox_p95_ms, msg_missing, unmatched_carrier_events, legacy_returns,
                                  adjustments_since_opening, orders, green)
VALUES (@tenant_id, @day, @computed_at, @stock_ok, @cod_ok, @in_doubt_over_24h, @dead_open, @urgent_alerts,
        @inbox_p95_ms, @msg_missing, @unmatched_carrier_events, @legacy_returns, @adjustments_since_opening, @orders,
        @green)
ON CONFLICT (tenant_id, day) DO UPDATE
SET computed_at = EXCLUDED.computed_at, stock_ok = EXCLUDED.stock_ok, cod_ok = EXCLUDED.cod_ok,
    in_doubt_over_24h = EXCLUDED.in_doubt_over_24h, dead_open = EXCLUDED.dead_open,
    urgent_alerts = EXCLUDED.urgent_alerts, inbox_p95_ms = EXCLUDED.inbox_p95_ms, msg_missing = EXCLUDED.msg_missing,
    unmatched_carrier_events = EXCLUDED.unmatched_carrier_events, legacy_returns = EXCLUDED.legacy_returns,
    adjustments_since_opening = EXCLUDED.adjustments_since_opening, orders = EXCLUDED.orders, green = EXCLUDED.green;

-- name: ListWatchDays :many
SELECT day, stock_ok, cod_ok, in_doubt_over_24h, dead_open, urgent_alerts, inbox_p95_ms, msg_missing,
       unmatched_carrier_events, legacy_returns, adjustments_since_opening, orders, green
FROM reporting.watch_days
ORDER BY day;
