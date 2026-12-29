-- Tặng mã cho nhóm khách (Chăm sóc khách đợt 2, việc 7). Mã chăm sóc là mã của đợt có care_tag_id.

-- name: LockCareGifts :exec
-- Hai lần tặng cùng lúc nối tiếp nhau: lần sau thấy mã lần trước vừa tạo (ADR-46, khóa tư vấn).
SELECT pg_advisory_xact_lock(hashtextextended('promotion.care_gift:' || current_setting('app.tenant_id'), 0));

-- name: OpenCareCodePhones :many
-- SĐT còn giữ mã chăm sóc dùng được.
SELECT DISTINCT c.bound_phone::text AS phone
FROM promotion.coupon_batches AS b
JOIN promotion.coupons AS c ON c.tenant_id = b.tenant_id AND c.batch_id = b.id
WHERE b.care_tag_id IS NOT NULL
  AND c.bound_phone IS NOT NULL
  AND c.status = 'active'
  AND c.valid_to > @now
  AND (c.max_uses IS NULL OR c.used_count < c.max_uses);

-- name: MarkCareBatch :exec
UPDATE promotion.coupon_batches SET care_tag_id = @care_tag_id::uuid WHERE id = @id;

-- name: GiveCareCoupons :many
-- Mã của đợt vừa tạo tính là đã trao: nhân viên báo khách ngay, đợt không xóa được nữa.
UPDATE promotion.coupons
SET given_at = @at::timestamptz
WHERE batch_id = @batch_id::uuid AND given_at IS NULL
RETURNING code::text AS code, bound_phone::text AS phone;
