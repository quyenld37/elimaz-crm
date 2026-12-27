-- Quản lý mã giảm giá và đợt mã (kế hoạch M2, Task M2-14). Mọi câu chạy trong tx tenant của bên gọi (RLS lọc theo
-- tenant). Câu chèn mã dùng ON CONFLICT DO NOTHING: mã trùng là 0 dòng, không làm hỏng transaction.

-- name: InsertCoupon :one
INSERT INTO promotion.coupons (tenant_id, code, name, discount_kind, value, max_discount, min_subtotal, channels,
                               bound_customer_id, bound_phone, max_uses, per_customer_limit, release_on_cancel,
                               valid_from, valid_to, created_by, status)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, sqlc.arg(code)::text::citext, @name, @discount_kind,
        @value, sqlc.narg(max_discount), @min_subtotal, sqlc.arg(channels)::text[], sqlc.narg(bound_customer_id),
        sqlc.narg(bound_phone), sqlc.narg(max_uses), sqlc.narg(per_customer_limit), @release_on_cancel, @valid_from,
        @valid_to, @created_by, @status)
ON CONFLICT (tenant_id, code) DO NOTHING
RETURNING id, code::text AS code, batch_id, name, discount_kind, value, max_discount, min_subtotal, channels, seller_id,
          bound_customer_id, bound_phone, max_uses, used_count, per_customer_limit, release_on_cancel, valid_from,
          valid_to, status, created_by, created_at, updated_at, version, given_at;

-- name: InsertCouponsBulk :many
-- Một lô mã của đợt (tối đa 1.000 dòng mỗi câu); phones[i] rỗng = mã không gắn SĐT. Trả các mã đã chèn (mã trùng bị
-- bỏ qua, bên gọi sinh lại). Đợt tạo ở trạng thái tắt: mã tắt theo đợt (disabled_by_batch), bật đợt là bật mã.
INSERT INTO promotion.coupons (tenant_id, code, batch_id, name, discount_kind, value, max_discount, min_subtotal,
                               channels, bound_phone, max_uses, per_customer_limit, valid_from, valid_to, created_by,
                               status, disabled_by_batch)
SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid, (sqlc.arg(codes)::text[])[i]::citext, @batch_id::uuid, @name::text,
       @discount_kind::text, @value::bigint, sqlc.narg(max_discount)::bigint, @min_subtotal::bigint,
       sqlc.arg(channels)::text[], NULLIF((sqlc.arg(phones)::text[])[i], ''), @max_uses::int, sqlc.narg(per_customer_limit)::int,
       @valid_from::timestamptz, @valid_to::timestamptz, @created_by::uuid, @status::text, @status::text = 'disabled'
FROM generate_series(1, cardinality(sqlc.arg(codes)::text[])) AS i
ON CONFLICT (tenant_id, code) DO NOTHING
RETURNING code::text AS code;

-- name: InsertBatch :one
INSERT INTO promotion.coupon_batches (tenant_id, name, code_prefix, quantity, template, created_by, status, valid_from,
                                      valid_to)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @name, @code_prefix, @quantity, @template,
        @created_by, @status, @valid_from::timestamptz, @valid_to::timestamptz)
RETURNING id, name, code_prefix, quantity, template, created_by, created_at, purpose, status, version;

-- name: GetBatch :one
SELECT id, name, code_prefix, quantity, template, created_by, created_at, purpose, status, version
FROM promotion.coupon_batches
WHERE id = @id;

-- name: CouponByID :one
SELECT id, code::text AS code, batch_id, name, discount_kind, value, max_discount, min_subtotal, channels, seller_id,
       bound_customer_id, bound_phone, max_uses, used_count, per_customer_limit, release_on_cancel, valid_from,
       valid_to, status, created_by, created_at, updated_at, version, given_at
FROM promotion.coupons
WHERE id = @id;

-- name: HasRedemptions :one
-- Mã đã có lượt dùng nào (active hay released): khóa điều kiện của mã (bên gọi đã khóa dòng mã).
SELECT EXISTS (SELECT 1 FROM promotion.coupon_redemptions WHERE coupon_id = @coupon_id) AS used;

-- name: UpdateCoupon :one
-- Sửa điều khoản khi version khớp (bên gọi đã khóa dòng mã và so version); 0 dòng → version đã đổi. Đổi trạng thái
-- riêng một mã thì mã đó thôi theo lần tắt của đợt (disabled_by_batch).
UPDATE promotion.coupons
SET name = @name, discount_kind = @discount_kind, value = @value, max_discount = sqlc.narg(max_discount),
    min_subtotal = @min_subtotal, channels = sqlc.arg(channels)::text[], max_uses = sqlc.narg(max_uses),
    per_customer_limit = sqlc.narg(per_customer_limit), release_on_cancel = @release_on_cancel,
    valid_from = @valid_from, valid_to = @valid_to, status = @status, disabled_by_batch = disabled_by_batch AND status = @status,
    updated_at = now(), version = version + 1
WHERE id = @id AND version = @version
RETURNING id, code::text AS code, batch_id, name, discount_kind, value, max_discount, min_subtotal, channels, seller_id,
          bound_customer_id, bound_phone, max_uses, used_count, per_customer_limit, release_on_cancel, valid_from,
          valid_to, status, created_by, created_at, updated_at, version, given_at;

-- name: ListCoupons :many
-- Mới nhất trước (id uuidv7 giảm dần), sau con trỏ after; q tìm trong mã hoặc tên, không phân biệt hoa thường, không
-- phải mẫu LIKE.
SELECT id, code::text AS code, batch_id, name, discount_kind, value, max_discount, min_subtotal, channels, seller_id,
       bound_customer_id, bound_phone, max_uses, used_count, per_customer_limit, release_on_cancel, valid_from,
       valid_to, status, created_by, created_at, updated_at, version, given_at
FROM promotion.coupons
WHERE (sqlc.narg(after)::uuid IS NULL OR id < sqlc.narg(after)::uuid)
  AND (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status)::text)
  AND (sqlc.narg(batch_id)::uuid IS NULL OR batch_id = sqlc.narg(batch_id)::uuid)
  -- Tình trạng tính lúc đọc (Task 576), đúng các ô của CouponStateCounts.
  AND (sqlc.narg(state)::text IS NULL OR CASE sqlc.narg(state)::text
        WHEN 'disabled' THEN status = 'disabled'
        WHEN 'upcoming' THEN status = 'active' AND valid_from > @now::timestamptz
        WHEN 'running' THEN status = 'active' AND valid_from <= @now::timestamptz AND valid_to > @now::timestamptz
                            AND (max_uses IS NULL OR used_count < max_uses)
        WHEN 'nearly_used_up' THEN status = 'active' AND valid_from <= @now::timestamptz AND valid_to > @now::timestamptz
                            AND max_uses IS NOT NULL AND used_count < max_uses AND (max_uses - used_count) * 10 < max_uses
        WHEN 'ended' THEN status = 'active' AND valid_from <= @now::timestamptz
                          AND (valid_to <= @now::timestamptz OR (max_uses IS NOT NULL AND used_count >= max_uses))
        ELSE false END)
  -- Trạng thái từng mã (KM-3), cùng luật với Coupon.CodeState.
  AND (sqlc.narg(code_state)::text IS NULL OR sqlc.narg(code_state)::text =
        CASE WHEN status = 'disabled' THEN 'cancelled'
             WHEN max_uses IS NOT NULL AND used_count >= max_uses THEN 'used'
             WHEN given_at IS NOT NULL THEN 'given'
             ELSE 'new' END)
  AND (sqlc.narg(q)::text IS NULL
       OR strpos(lower(code::text), lower(sqlc.narg(q)::text)) > 0
       OR strpos(lower(name), lower(sqlc.narg(q)::text)) > 0)
ORDER BY id DESC
LIMIT sqlc.arg(row_limit)::int;

-- name: ListRedemptions :many
-- Lượt dùng của một mã, mới nhất trước. Không có SĐT, khách; mã đơn do lớp HTTP ghép (promotion không gọi order).
SELECT id, order_id, discount, status, created_at, released_at
FROM promotion.coupon_redemptions
WHERE coupon_id = @coupon_id
  AND ord.order_visible(order_id)
  AND (sqlc.narg(after)::uuid IS NULL OR id < sqlc.narg(after)::uuid)
ORDER BY id DESC
LIMIT sqlc.arg(row_limit)::int;

-- name: CustomerRoot :one
-- Hồ sơ gốc của khách (sau gộp), đọc qua view customer.customers_v.
SELECT root_id FROM customer.customers_v WHERE id = @id;

-- name: CouponUsedOrders :many
-- Đơn của lượt dùng còn hiệu lực mới nhất của mỗi mã trong coupon_ids (Task 487: "Đã dùng · <mã đơn>").
SELECT DISTINCT ON (coupon_id) coupon_id, order_id
FROM promotion.coupon_redemptions
WHERE coupon_id = ANY(sqlc.arg(coupon_ids)::uuid[]) AND status = 'active' AND ord.order_visible(order_id)
ORDER BY coupon_id, id DESC;

-- name: CouponStateCounts :one
-- Số mã theo tình trạng tính lúc now (Task 576): disabled (đã tắt); upcoming (bật, chưa tới valid_from); running (bật,
-- trong [valid_from, valid_to), còn lượt); nearly_used_up (running và còn dưới 10% lượt; nằm trong running); ended (bật,
-- đã tới valid_from và hết hạn hay hết lượt). disabled + upcoming + running + ended = total.
SELECT
    count(*)::int AS total,
    (count(*) FILTER (WHERE status = 'disabled'))::int AS disabled,
    (count(*) FILTER (WHERE status = 'active' AND valid_from > @now::timestamptz))::int AS upcoming,
    (count(*) FILTER (WHERE status = 'active' AND valid_from <= @now::timestamptz AND valid_to > @now::timestamptz
                        AND (max_uses IS NULL OR used_count < max_uses)))::int AS running,
    (count(*) FILTER (WHERE status = 'active' AND valid_from <= @now::timestamptz AND valid_to > @now::timestamptz
                        AND max_uses IS NOT NULL AND used_count < max_uses
                        AND (max_uses - used_count) * 10 < max_uses))::int AS nearly_used_up,
    (count(*) FILTER (WHERE status = 'active' AND valid_from <= @now::timestamptz
                        AND (valid_to <= @now::timestamptz OR (max_uses IS NOT NULL AND used_count >= max_uses))))::int AS ended
FROM promotion.coupons;

-- name: ActiveRedemptionOrders :many
-- Đơn của mọi lượt dùng còn hiệu lực của các mã (Task 576: doanh số mang về; lớp HTTP đọc tiền của đơn qua
-- internal/queries — promotion không gọi order).
SELECT coupon_id, order_id
FROM promotion.coupon_redemptions
WHERE coupon_id = ANY (@coupon_ids::uuid[]) AND status = 'active'
ORDER BY coupon_id, order_id;

-- name: ProgramOrders :many
-- Đơn của mọi lượt còn hiệu lực của một mã lẻ hay cả một đợt (KM-3: doanh số mang về); program_id là id của mã hoặc đợt.
SELECT r.order_id
FROM promotion.coupon_redemptions AS r
JOIN promotion.coupons AS c ON c.tenant_id = r.tenant_id AND c.id = r.coupon_id
WHERE (c.id = @program_id::uuid OR c.batch_id = @program_id::uuid) AND r.status = 'active'
ORDER BY r.order_id;

-- name: CouponHasCustomerUses :one
-- Mã đã có dòng lượt dùng của khách nào (bên gọi đã khóa dòng mã): chặn xóa mã (Task 637).
SELECT EXISTS (SELECT 1 FROM promotion.coupon_customer_uses WHERE coupon_id = @coupon_id) AS used;

-- name: DeleteCoupon :execrows
-- Chỉ mã chưa ai dùng, chưa trao cho khách (Task 637); bên gọi đã khóa dòng và kiểm lượt dùng.
DELETE FROM promotion.coupons WHERE id = @id AND used_count = 0 AND given_at IS NULL;

-- name: BatchByIDForUpdate :one
-- Sửa, xóa đợt (KM-2): khóa dòng đợt trước mọi mã của đợt (ADR-46 nhóm 10).
SELECT id, name, code_prefix, quantity, template, created_by, created_at, purpose, status, version
FROM promotion.coupon_batches
WHERE id = @id
FOR UPDATE;

-- name: LockBatchCoupons :one
-- Khóa mọi mã của đợt theo id tăng dần (ADR-46 nhóm 10) và gộp phần cần để kiểm: số lượt đã dùng cao nhất của một mã,
-- số mã đã trao, ngày bắt đầu muộn nhất, hạn cuối sớm nhất (mã sửa riêng có thể khác đợt); đợt không còn mã → 1970, 9999.
WITH locked AS MATERIALIZED (
    SELECT used_count, given_at, valid_from, valid_to
    FROM promotion.coupons
    WHERE batch_id = @batch_id::uuid
    ORDER BY id
    FOR UPDATE
)
SELECT coalesce(max(used_count), 0)::int AS max_used, count(given_at)::int AS given,
       coalesce(max(valid_from), '1970-01-01 00:00:00+00')::timestamptz AS latest_from,
       coalesce(min(valid_to), '9999-01-01 00:00:00+00')::timestamptz AS earliest_to
FROM locked;

-- name: BatchHasUses :one
-- Một mã của đợt từng có lượt dùng (của đơn, kể cả đã trả, hay của khách). Chạy sau LockBatchCoupons, câu riêng để thấy
-- lượt vừa commit trong lúc chờ khóa.
SELECT (EXISTS (SELECT 1 FROM promotion.coupon_redemptions r
               JOIN promotion.coupons c ON c.tenant_id = r.tenant_id AND c.id = r.coupon_id
               WHERE c.batch_id = @batch_id::uuid)
    OR EXISTS (SELECT 1 FROM promotion.coupon_customer_uses u
               JOIN promotion.coupons c ON c.tenant_id = u.tenant_id AND c.id = u.coupon_id
               WHERE c.batch_id = @batch_id::uuid))::bool AS used;

-- name: UpdateBatch :one
-- Bên gọi đã khóa dòng đợt và so version.
UPDATE promotion.coupon_batches
SET name = @name, template = @template, status = @status, valid_from = @valid_from::timestamptz,
    valid_to = @valid_to::timestamptz, updated_at = now(), version = version + 1
WHERE id = @id
RETURNING id, name, code_prefix, quantity, template, created_by, created_at, purpose, status, version;

-- name: UpdateBatchCoupons :execrows
-- Ghi các ô vừa đổi của đợt xuống mọi mã của đợt (bên gọi đã khóa); ô rỗng giữ giá trị của từng mã. Tắt: mã đang bật
-- tắt theo đợt; bật: chỉ mã tắt theo đợt được bật, mã tắt riêng giữ nguyên.
UPDATE promotion.coupons
SET name = coalesce(sqlc.narg(name)::text, name),
    discount_kind = coalesce(sqlc.narg(discount_kind)::text, discount_kind),
    value = coalesce(sqlc.narg(value)::bigint, value),
    max_discount = CASE WHEN @set_max_discount::bool THEN sqlc.narg(max_discount)::bigint ELSE max_discount END,
    min_subtotal = coalesce(sqlc.narg(min_subtotal)::bigint, min_subtotal),
    max_uses = coalesce(sqlc.narg(max_uses)::int, max_uses),
    valid_from = coalesce(sqlc.narg(valid_from)::timestamptz, valid_from),
    valid_to = coalesce(sqlc.narg(valid_to)::timestamptz, valid_to),
    status = CASE WHEN sqlc.narg(status)::text = 'disabled' THEN 'disabled'
                  WHEN sqlc.narg(status)::text = 'active' AND disabled_by_batch THEN 'active'
                  ELSE status END,
    disabled_by_batch = CASE WHEN sqlc.narg(status)::text = 'disabled' THEN disabled_by_batch OR status = 'active'
                             WHEN sqlc.narg(status)::text = 'active' THEN false
                             ELSE disabled_by_batch END,
    updated_at = now(), version = version + 1
WHERE batch_id = @batch_id::uuid;

-- name: DeleteBatchCoupons :execrows
-- Bên gọi đã khóa đợt, các mã và kiểm chưa dùng, chưa trao.
DELETE FROM promotion.coupons WHERE batch_id = @batch_id::uuid;

-- name: DeleteBatch :execrows
DELETE FROM promotion.coupon_batches WHERE id = @id;
