-- name: UpsertDispatchReview :exec
-- Ghi (hay thay) dòng "Cần duyệt" của đơn. Chỉ thay khi lần chấm này không cũ hơn: version đơn lúc chấm không lùi, cùng
-- version thì cài đặt không lùi; chấm cũ đến muộn không đè chấm mới.
INSERT INTO fulfillment.dispatch_reviews AS r
    (tenant_id, order_id, seller_id, warehouse_id, carrier_key, order_version, settings_version, groups, decision, decided_at)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @order_id, @seller_id, sqlc.narg(warehouse_id)::uuid,
        @carrier_key, @order_version, @settings_version, @groups::text[], @decision, @decided_at)
ON CONFLICT (tenant_id, order_id) DO UPDATE
SET seller_id = EXCLUDED.seller_id, warehouse_id = EXCLUDED.warehouse_id, carrier_key = EXCLUDED.carrier_key,
    order_version = EXCLUDED.order_version, settings_version = EXCLUDED.settings_version, groups = EXCLUDED.groups,
    decision = EXCLUDED.decision, decided_at = EXCLUDED.decided_at
WHERE (r.order_version, r.settings_version) <= (EXCLUDED.order_version, EXCLUDED.settings_version);

-- name: DeleteDispatchReview :exec
-- Xóa dòng của đơn khi chấm mới ra "tự gửi" hay "loại", trừ khi dòng được ghi từ lần chấm mới hơn: cùng thứ tự với
-- UpsertDispatchReview, (version đơn, version cài đặt) của dòng phải không lớn hơn lần chấm này.
DELETE FROM fulfillment.dispatch_reviews
WHERE order_id = @order_id AND (order_version, settings_version) <= (@order_version::bigint, @settings_version::bigint);

-- name: ListDispatchReviews :many
-- Một trang đơn "Cần duyệt" còn mở (đơn new/confirmed chưa có vận đơn) của người bán seller_id trong phạm vi kho, cũ nhất
-- trước (decided_at, order_id). group_name lọc nhóm luật chặn; stale_only: chỉ đơn đã đổi sau khi chấm; code_query: mã
-- đơn bắt đầu bằng. after_at/after_id: con trỏ. lim = cỡ trang + 1.
SELECT r.order_id, o.code AS order_code, o.channel, o.cod_amount, o.version AS order_version_now, r.order_version,
       r.settings_version, r.warehouse_id, r.carrier_key, r.groups, r.decision, r.decided_at
FROM fulfillment.dispatch_reviews r
JOIN ord.orders_v o ON o.tenant_id = r.tenant_id AND o.id = r.order_id
WHERE r.seller_id = @seller_id
  AND ord.order_visible(r.order_id)
  AND o.status IN ('new', 'confirmed') AND o.current_shipment_id IS NULL AND o.deleted_at IS NULL
  AND (sqlc.arg(all_warehouses)::bool OR r.warehouse_id = ANY (sqlc.arg(warehouse_ids)::uuid[]))
  AND (sqlc.narg(group_name)::text IS NULL OR sqlc.narg(group_name)::text = ANY (r.groups))
  AND (NOT sqlc.arg(stale_only)::bool OR o.version <> r.order_version)
  AND (sqlc.narg(code_query)::text IS NULL OR o.code ILIKE sqlc.narg(code_query)::text || '%')
  AND (sqlc.narg(after_at)::timestamptz IS NULL
       OR (r.decided_at, r.order_id) > (sqlc.narg(after_at)::timestamptz, sqlc.narg(after_id)::uuid))
ORDER BY r.decided_at, r.order_id
LIMIT sqlc.arg(lim)::int;

-- name: CountDispatchReviews :one
-- Số đơn "Cần duyệt" còn mở của người bán seller_id trong phạm vi kho: tất cả, theo nhóm luật chặn, đã đổi sau khi chấm.
SELECT count(*) AS total,
       count(*) FILTER (WHERE 'customer' = ANY (r.groups)) AS customer,
       count(*) FILTER (WHERE 'order' = ANY (r.groups)) AS ord,
       count(*) FILTER (WHERE 'address' = ANY (r.groups)) AS address,
       count(*) FILTER (WHERE 'stock' = ANY (r.groups)) AS stock,
       count(*) FILTER (WHERE o.version <> r.order_version) AS stale
FROM fulfillment.dispatch_reviews r
JOIN ord.orders_v o ON o.tenant_id = r.tenant_id AND o.id = r.order_id
WHERE r.seller_id = @seller_id
  AND ord.order_visible(r.order_id)
  AND o.status IN ('new', 'confirmed') AND o.current_shipment_id IS NULL AND o.deleted_at IS NULL
  AND (sqlc.arg(all_warehouses)::bool OR r.warehouse_id = ANY (sqlc.arg(warehouse_ids)::uuid[]));
