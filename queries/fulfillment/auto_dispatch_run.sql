-- Việc nền tự gửi hãng (đề xuất tự gửi 29/11/2026 mục 1, 3 "Kiểm lại", 4; Task 582; fulfillment.AutoDispatchCommand).
-- Chạy trong tenancy.WithTenant. Thứ tự khóa (ADR-46): ord.orders (order.LockSnapshot, nhóm 7) trước
-- fulfillment.auto_dispatch_orders, rồi carrier_accounts, shipments (nhóm 8). Đơn đọc qua view của order.

-- name: AutoDispatchCandidates :many
-- Đơn chờ gửi của các kênh channels đã qua thời gian giữ ngắn nhất (tạo từ since tới held_before), chưa từng chấm,
-- hoặc đã chấm LOẠI mà version đơn đã đổi; cũ nhất trước.
SELECT o.id, o.seller_id, o.created_at, o.version
FROM ord.orders_v AS o
LEFT JOIN fulfillment.auto_dispatch_orders AS a ON a.order_id = o.id
WHERE o.channel = ANY (@channels::text[])
  AND o.status IN ('new', 'confirmed') AND o.deleted_at IS NULL AND o.order_type <> 'customer_return'
  AND o.current_shipment_id IS NULL
  AND o.created_at <= @held_before::timestamptz
  AND o.created_at >= @since::timestamptz
  AND (a.order_id IS NULL OR (a.state = 'excluded' AND a.decided_version <> o.version))
ORDER BY o.created_at, o.id
LIMIT @row_limit;

-- name: LockAutoDispatchOrder :one
-- Trạng thái tự gửi của đơn, khóa dòng (sau khi đã khóa đơn).
SELECT order_id, seller_id, state, decided_version, decision_id, reason, queued_at, batch_at, shipment_id, resent,
       sent_at
FROM fulfillment.auto_dispatch_orders
WHERE order_id = @order_id
FOR UPDATE;

-- name: GetAutoDispatchOrder :one
-- Trạng thái tự gửi của đơn, không khóa.
SELECT order_id, seller_id, state, decided_version, decision_id, reason, queued_at, batch_at, shipment_id, resent,
       sent_at, updated_at
FROM fulfillment.auto_dispatch_orders
WHERE order_id = @order_id;

-- name: UpsertAutoDispatchOrder :exec
-- Ghi trạng thái tự gửi của đơn (đã khóa dòng nếu có).
INSERT INTO fulfillment.auto_dispatch_orders (tenant_id, order_id, seller_id, state, decided_version, decision_id,
                                              reason, queued_at, batch_at, shipment_id, resent, sent_at)
VALUES (@tenant_id, @order_id, @seller_id, @state, @decided_version, @decision_id, sqlc.narg('reason'),
        sqlc.narg('queued_at'), sqlc.narg('batch_at'), sqlc.narg('shipment_id'), @resent, sqlc.narg('sent_at'))
ON CONFLICT (tenant_id, order_id) DO UPDATE
SET state           = excluded.state,
    decided_version = excluded.decided_version,
    decision_id     = excluded.decision_id,
    reason          = excluded.reason,
    queued_at       = excluded.queued_at,
    batch_at        = excluded.batch_at,
    shipment_id     = excluded.shipment_id,
    resent          = excluded.resent,
    sent_at         = excluded.sent_at,
    updated_at      = now();

-- name: InsertAutoDispatchDecision :one
-- Một dòng nhật ký quyết định (sổ chỉ ghi thêm).
INSERT INTO fulfillment.auto_dispatch_decisions (tenant_id, order_id, seller_id, stage, outcome, exclude_reason, shadow,
                                                 settings_version, order_version, hold_minutes, batch_at, shipment_id,
                                                 results)
VALUES (@tenant_id, @order_id, @seller_id, @stage, @outcome, sqlc.narg('exclude_reason'), @shadow, @settings_version,
        @order_version, @hold_minutes, sqlc.narg('batch_at'), sqlc.narg('shipment_id'), @results)
RETURNING id;

-- name: AutoDispatchDue :many
-- Đơn chờ lô vào hàng trước mốc bound, cũ nhất trước.
SELECT order_id, seller_id, decided_version, queued_at
FROM fulfillment.auto_dispatch_orders
WHERE state = 'queued' AND queued_at < @bound::timestamptz
ORDER BY queued_at, order_id
LIMIT @row_limit;

-- name: AutoDispatchSentRows :many
-- Đơn việc nền đã gửi hãng mà vận đơn đã có kết quả cần xử lý (bỏ vận đơn còn chờ hãng hay không rõ đã tạo: lệnh tạo
-- tự tra, không chiếm chỗ của lượt), kèm trạng thái và hãng của vận đơn, kênh của đơn (cầu dao, nút tắt; Task 584); gửi sớm nhất trước.
SELECT a.order_id, a.seller_id, a.decided_version, a.shipment_id, a.resent, s.status, s.create_state, s.cancel_kind,
       s.carrier_key, coalesce(o.channel, '')::text AS channel
FROM fulfillment.auto_dispatch_orders AS a
JOIN fulfillment.shipments AS s ON s.id = a.shipment_id
LEFT JOIN ord.orders_v AS o ON o.id = a.order_id
WHERE a.state = 'sent'
  AND NOT (s.status = 'creating' AND s.create_state IN ('pending', 'unknown'))
ORDER BY a.sent_at, a.order_id
LIMIT @row_limit;

-- name: ListAutoDispatchDecisions :many
-- Nhật ký quyết định của đơn, theo thứ tự ghi.
SELECT id, order_id, stage, outcome, exclude_reason, shadow, settings_version, order_version, hold_minutes, batch_at,
       shipment_id, results, decided_at
FROM fulfillment.auto_dispatch_decisions
WHERE order_id = @order_id
ORDER BY decided_at, id;

-- name: AutoDispatchEarlyShipped :many
-- Đơn của các kênh channels mà nhân viên đã gửi tay (có vận đơn, vận đơn đầu tạo từ shipped_since) trước khi việc nền
-- kịp chấm: chưa có dòng trạng thái tự gửi, chưa hủy, tạo từ since. Việc nền chấm bóng "như đang chờ gửi" để báo cáo
-- khớp/lệch có cả các đơn nhân viên gửi sớm hơn hệ thống (Task 599). Cũ nhất trước.
SELECT o.id, o.seller_id, o.created_at, o.version, sh.first_at::timestamptz AS shipped_at
FROM ord.orders_v AS o
JOIN LATERAL (
    SELECT min(s.created_at) AS first_at
    FROM fulfillment.shipments AS s
    WHERE s.order_id = o.id
) AS sh ON sh.first_at IS NOT NULL
LEFT JOIN fulfillment.auto_dispatch_orders AS a ON a.order_id = o.id
WHERE o.channel = ANY (@channels::text[])
  AND o.status <> 'cancelled' AND o.deleted_at IS NULL
  AND o.created_at >= @since::timestamptz
  AND sh.first_at >= @shipped_since::timestamptz
  AND a.order_id IS NULL
ORDER BY sh.first_at, o.id
LIMIT @row_limit;
