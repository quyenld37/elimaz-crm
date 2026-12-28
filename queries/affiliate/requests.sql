-- Đề nghị gắn, đổi CTV của đơn và cộng số dư (CTV-8). Đơn chỉ đọc qua view công bố.

-- name: InsertChangeRequest :one
INSERT INTO affiliate.change_requests (tenant_id, kind, status, affiliate_id, order_id, current_affiliate_id,
                                       attribution_version, amount, reason, requested_by, requested_at, decided_by, decided_at)
VALUES (current_setting('app.tenant_id')::uuid, @kind, @status, @affiliate_id, sqlc.narg(order_id)::uuid,
        sqlc.narg(current_affiliate_id)::uuid, sqlc.narg(attribution_version)::bigint, sqlc.narg(amount)::bigint, @reason,
        @requested_by, @now, sqlc.narg(decided_by)::uuid, sqlc.narg(decided_at)::timestamptz)
RETURNING *;

-- name: GetChangeRequest :one
SELECT * FROM affiliate.change_requests WHERE id = @id;

-- name: LockChangeRequest :one
SELECT * FROM affiliate.change_requests WHERE id = @id FOR UPDATE;

-- name: CloseChangeRequest :one
UPDATE affiliate.change_requests
SET status        = @status,
    decided_by    = @decided_by::uuid,
    decided_at    = @now::timestamptz,
    decision_note = @decision_note,
    version       = version + 1
WHERE id = @id AND status = 'open'
RETURNING *;

-- name: HasOpenChangeRequest :one
SELECT EXISTS (SELECT 1 FROM affiliate.change_requests WHERE order_id = @order_id::uuid AND status = 'open')::bool;

-- name: ListChangeRequests :many
-- Đề nghị của đơn đã xóa hay ngoài giới hạn xem của người gọi không hiện; gọi theo @id thì vẫn trả, không kèm mã đơn, để
-- từ chối, hủy được đề nghị của đơn đã xóa (cổng xem đơn đã chặn người ngoài phạm vi).
SELECT sqlc.embed(r), f.code AS affiliate_code, f.full_name AS affiliate_name, coalesce(o.code, '')::text AS order_code,
       coalesce(c.code, '')::text AS current_affiliate_code, coalesce(c.full_name, '')::text AS current_affiliate_name,
       coalesce((SELECT u.display_name FROM identity.users_v AS u WHERE u.id = r.requested_by), '')::text AS requested_by_name,
       coalesce((SELECT u.display_name FROM identity.users_v AS u WHERE u.id = r.decided_by), '')::text AS decided_by_name
FROM affiliate.change_requests AS r
JOIN affiliate.affiliates AS f ON f.tenant_id = r.tenant_id AND f.id = r.affiliate_id
LEFT JOIN affiliate.affiliates AS c ON c.tenant_id = r.tenant_id AND c.id = r.current_affiliate_id
LEFT JOIN ord.orders_v AS o ON o.id = r.order_id AND o.deleted_at IS NULL AND ord.order_visible(o.id)
WHERE (r.order_id IS NULL OR o.id IS NOT NULL OR r.id = sqlc.narg(id)::uuid)
  AND (sqlc.narg(id)::uuid IS NULL OR r.id = sqlc.narg(id)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR r.status = sqlc.narg(status)::text)
  AND (sqlc.narg(kind)::text IS NULL OR r.kind = sqlc.narg(kind)::text)
  AND (sqlc.narg(affiliate_id)::uuid IS NULL OR r.affiliate_id = sqlc.narg(affiliate_id)::uuid)
  AND (sqlc.narg(order_id)::uuid IS NULL OR r.order_id = sqlc.narg(order_id)::uuid)
  AND (sqlc.narg(before)::uuid IS NULL OR r.id < sqlc.narg(before)::uuid)
ORDER BY r.id DESC
LIMIT @lim::int;

-- name: CountChangeRequests :one
-- Tổng số dòng của ListChangeRequests với cùng bộ lọc, không kể con trỏ trang.
SELECT count(*)::int
FROM affiliate.change_requests AS r
LEFT JOIN ord.orders_v AS o ON o.id = r.order_id AND o.deleted_at IS NULL AND ord.order_visible(o.id)
WHERE (r.order_id IS NULL OR o.id IS NOT NULL)
  AND (sqlc.narg(status)::text IS NULL OR r.status = sqlc.narg(status)::text)
  AND (sqlc.narg(kind)::text IS NULL OR r.kind = sqlc.narg(kind)::text)
  AND (sqlc.narg(affiliate_id)::uuid IS NULL OR r.affiliate_id = sqlc.narg(affiliate_id)::uuid)
  AND (sqlc.narg(order_id)::uuid IS NULL OR r.order_id = sqlc.narg(order_id)::uuid);
