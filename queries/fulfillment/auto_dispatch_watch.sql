-- Tự gửi hãng, Task E (Task 584): cầu dao theo hãng, đếm lỗi lạ theo đơn, đơn rơi, tỷ lệ cần duyệt, đối soát 07:00.
-- Chạy trong tenancy.WithTenant. Thứ tự khóa (ADR-46 nhóm 8): ord.orders → auto_dispatch_orders →
-- auto_dispatch_failures → auto_dispatch_breakers → carrier_accounts → shipments.

-- name: EnsureAutoDispatchBreaker :exec
-- Tạo dòng cầu dao của hãng nếu chưa có (đóng, 0 lỗi) để khóa được.
INSERT INTO fulfillment.auto_dispatch_breakers (tenant_id, carrier_key)
VALUES (@tenant_id, @carrier_key)
ON CONFLICT (tenant_id, carrier_key) DO NOTHING;

-- name: LockAutoDispatchBreaker :one
-- Cầu dao của hãng, khóa dòng.
SELECT carrier_key, failures, opened_at, open_until, probe_at, last_failure
FROM fulfillment.auto_dispatch_breakers
WHERE carrier_key = @carrier_key
FOR UPDATE;

-- name: UpdateAutoDispatchBreaker :exec
-- Ghi trạng thái mới của cầu dao (đã khóa dòng).
UPDATE fulfillment.auto_dispatch_breakers
SET failures     = @failures,
    opened_at    = sqlc.narg('opened_at'),
    open_until   = sqlc.narg('open_until'),
    probe_at     = sqlc.narg('probe_at'),
    last_failure = sqlc.narg('last_failure'),
    updated_at   = now()
WHERE carrier_key = @carrier_key;

-- name: ListAutoDispatchBreakers :many
-- Mọi cầu dao của tenant, theo hãng.
SELECT carrier_key, failures, opened_at, open_until, probe_at, last_failure
FROM fulfillment.auto_dispatch_breakers
ORDER BY carrier_key;

-- name: ClaimAutoDispatchProbe :execrows
-- Nhận lượt thử một đơn khi cầu dao nửa mở (đủ lỗi, hết lúc dừng, chưa ai thử hay lượt thử trước đã quá hạn): đúng
-- một lượt nhận được (1 dòng), lượt khác 0.
UPDATE fulfillment.auto_dispatch_breakers
SET probe_at = @now::timestamptz, updated_at = now()
WHERE carrier_key = @carrier_key
  AND failures >= @threshold::integer
  AND open_until <= @now::timestamptz
  AND (probe_at IS NULL OR probe_at <= @probe_stale_before::timestamptz);

-- name: BumpAutoDispatchFailure :one
-- Đếm thêm một lỗi lạ cho đơn (dưới khóa đơn và dòng trạng thái); trả số lỗi sau khi đếm.
INSERT INTO fulfillment.auto_dispatch_failures (tenant_id, order_id, seller_id, failures, last_stage, last_failed_at)
VALUES (@tenant_id, @order_id, @seller_id, 1, @last_stage, @failed_at)
ON CONFLICT (tenant_id, order_id) DO UPDATE
SET failures       = fulfillment.auto_dispatch_failures.failures + 1,
    last_stage     = excluded.last_stage,
    last_failed_at = excluded.last_failed_at
RETURNING failures;

-- name: AutoDispatchInDoubtRows :many
-- Đơn việc nền đã gửi mà vận đơn đang "không rõ hãng đã tạo chưa" và chưa được đếm vào cầu dao (reason khác in_doubt);
-- gửi sớm nhất trước.
SELECT a.order_id, a.seller_id, a.shipment_id, s.carrier_key
FROM fulfillment.auto_dispatch_orders AS a
JOIN fulfillment.shipments AS s ON s.id = a.shipment_id
WHERE a.state = 'sent'
  AND s.status = 'creating' AND s.create_state = 'unknown'
  AND a.reason IS DISTINCT FROM 'in_doubt'
ORDER BY a.sent_at, a.order_id
LIMIT @row_limit;

-- name: AutoDispatchQueuedBefore :many
-- Đơn chờ lô vào hàng trước before (ứng viên đơn rơi), cũ nhất trước.
SELECT order_id, queued_at
FROM fulfillment.auto_dispatch_orders
WHERE state = 'queued' AND queued_at < @before::timestamptz
ORDER BY queued_at, order_id
LIMIT @row_limit;

-- name: CountAutoDispatchSentNoTracking :one
-- Đơn việc nền đã gửi từ trước before mà vận đơn vẫn đang tạo, chưa có mã của hãng (đơn rơi).
SELECT count(*)
FROM fulfillment.auto_dispatch_orders AS a
JOIN fulfillment.shipments AS s ON s.id = a.shipment_id
WHERE a.state = 'sent' AND a.sent_at <= @before::timestamptz
  AND s.status = 'creating' AND s.tracking_code IS NULL;

-- name: CountAutoDispatchSeparated :one
-- Đơn đã tách sang Cần duyệt vì lỗi lạ lặp lại (reason auto_failed) có lỗi cuối từ since.
SELECT count(*)
FROM fulfillment.auto_dispatch_orders AS a
JOIN fulfillment.auto_dispatch_failures AS f ON f.order_id = a.order_id
WHERE a.state = 'review' AND a.reason = 'auto_failed' AND f.last_failed_at >= @since::timestamptz;

-- name: AutoDispatchEvaluateOutcomes :one
-- Số lần chấm ra "Cần duyệt" và "tự gửi" trong window_minutes phút gần nhất (đồng hồ của database: decided_at là
-- clock_timestamp() lúc ghi).
SELECT count(*) FILTER (WHERE outcome = 'review')   AS review,
       count(*) FILTER (WHERE outcome = 'dispatch') AS dispatch
FROM fulfillment.auto_dispatch_decisions
WHERE stage = 'evaluate'
  AND decided_at >= clock_timestamp() - make_interval(mins => @window_minutes::integer);

-- name: AutoDispatchReconcileCounts :many
-- Đối soát đơn việc nền đã gửi thật trong [from, to): mỗi đơn một nhóm — vận đơn đã hủy; đơn không còn mang vận đơn tự
-- gửi (đơn hủy, gửi tay vận đơn khác); chưa có mã của hãng; có mã, chưa kết thúc mà hãng chưa cập nhật từ stale_before;
-- còn lại khớp.
SELECT (CASE
            WHEN s.status = 'cancelled' THEN 'cancelled'
            WHEN o.id IS NULL OR o.status = 'cancelled' OR o.current_shipment_id IS DISTINCT FROM a.shipment_id
                THEN 'replaced'
            WHEN s.tracking_code IS NULL THEN 'no_tracking'
            WHEN s.status NOT IN ('delivered', 'returned')
                AND coalesce(s.last_carrier_event_at, s.last_synced_at, a.sent_at) < @stale_before::timestamptz
                THEN 'not_synced'
            ELSE 'matched'
        END)::text AS category,
       count(*)    AS n
FROM fulfillment.auto_dispatch_orders AS a
JOIN fulfillment.shipments AS s ON s.id = a.shipment_id
LEFT JOIN ord.orders_v AS o ON o.id = a.order_id
WHERE a.sent_at >= @from_at::timestamptz AND a.sent_at < @to_at::timestamptz
GROUP BY 1
ORDER BY 1;
