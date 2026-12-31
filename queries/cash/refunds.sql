-- Nghĩa vụ hoàn tiền cho khách (kế hoạch M3, Task M3-30; Q-2, TI09). Chạy trong tenancy.WithTenant, trong tx của bên
-- gọi. Chi, miễn khóa đơn trước (ADR-46 nhóm 7) rồi nghĩa vụ (nhóm 9, FOR UPDATE).

-- name: InsertRefundObligation :execrows
-- Mở nghĩa vụ hoàn; đã có nghĩa vụ cùng (đơn, nguồn, phiếu trả) → 0 dòng (sự kiện giao lại không mở thêm), trừ nghĩa vụ
-- đã khép vì đơn mở lại (reopened_at, ADR-51): đơn hủy lần nữa thì mở lại đúng dòng đó, số tiền = đã chi + phần mới.
INSERT INTO cash.refund_obligations (tenant_id, order_id, return_id, source, amount)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @order_id, sqlc.narg(return_id)::uuid, @source,
        @amount)
ON CONFLICT ON CONSTRAINT refund_obligations_source_key DO UPDATE
SET amount       = refund_obligations.paid_amount + EXCLUDED.amount,
    status       = 'open',
    waive_reason = NULL,
    reopened_at  = NULL,
    updated_at   = now(),
    version      = refund_obligations.version + 1
WHERE refund_obligations.reopened_at IS NOT NULL;

-- name: CloseReopenedRefund :execrows
-- Khép nghĩa vụ order_cancel của đơn (đã khóa) khi đơn mở lại (ADR-51): còn open → waived lý do order_reopened; đã chi,
-- đã miễn giữ trạng thái; nhớ phần đã chi. Đơn không có nghĩa vụ đang hiệu lực → 0 dòng.
UPDATE cash.refund_obligations
SET waive_reason  = CASE WHEN status = 'open' THEN 'order_reopened' ELSE waive_reason END,
    status        = CASE WHEN status = 'open' THEN 'waived' ELSE status END,
    reopened_at   = @now::timestamptz,
    reopened_paid = paid_amount,
    updated_at    = @now::timestamptz,
    version       = version + 1
WHERE order_id = @order_id
  AND source = 'order_cancel'
  AND reopened_at IS NULL;

-- name: OpenOtherRefunds :one
-- Phần chưa chi của các nghĩa vụ customer_return, order_excess, partial_delivery còn mở của đơn (đơn đã khóa), trừ nguồn skip_source: số này đã
-- có khoản hoàn riêng nên không hoàn lần hai.
SELECT coalesce(sum(amount - paid_amount), 0)::bigint AS total
FROM cash.refund_obligations
WHERE order_id = @order_id
  AND source IN ('customer_return', 'order_excess', 'partial_delivery')
  AND source <> @skip_source::text
  AND status = 'open';

-- name: PartialDelivery :one
-- Lần giao một phần của đơn (đơn đã khóa): undelivered là tiền phần khách không nhận, từng dòng floor(net_amount × số không
-- nhận / số mua) như order.priceReturnLines; collected là COD hãng đã thu (nhân viên ghi). Đơn không giao một phần → 0, 0.
SELECT coalesce((SELECT sum(div(i.net_amount::numeric * u.qty, i.quantity))
                 FROM (SELECT ri.order_item_id, sum(ri.quantity) AS qty
                       FROM ord.returns_v AS r
                       JOIN ord.return_items_v AS ri ON ri.return_id = r.id
                       WHERE r.order_id = @order_id AND r.kind = 'partial_delivery' AND r.status <> 'cancelled'
                       GROUP BY ri.order_item_id) AS u
                 JOIN ord.order_items_v AS i ON i.id = u.order_item_id), 0)::bigint AS undelivered,
       coalesce((SELECT sum(s.cod_collected_amount)
                 FROM fulfillment.shipments_v AS s
                 WHERE s.order_id = @order_id AND s.partial), 0)::bigint AS collected;

-- name: LockRefundOf :one
-- Khóa nghĩa vụ của (đơn, nguồn, phiếu trả) sau khi đã khóa đơn; mỗi bộ ba một dòng (refund_obligations_source_key).
SELECT id, amount, paid_amount, status, waive_reason
FROM cash.refund_obligations
WHERE order_id = @order_id
  AND source = @source
  AND return_id IS NOT DISTINCT FROM sqlc.narg(return_id)::uuid
FOR UPDATE;

-- name: SetRefundAmount :exec
-- Đặt lại số phải hoàn, trạng thái của nghĩa vụ (đã khóa) theo số tính lại; reason chỉ có khi status là waived.
UPDATE cash.refund_obligations
SET amount       = @amount,
    status       = @status,
    waive_reason = sqlc.narg(reason)::text,
    updated_at   = @now::timestamptz,
    version      = version + 1
WHERE id = @id;

-- name: ReturnRefundDue :one
-- Phần tiền hoàn refund của phiếu khách trả return_id chưa được nghĩa vụ nào của đơn tính (đơn đã khóa): tổng tiền hoàn
-- mọi phiếu khách trả kho đã nhận trừ nghĩa vụ hủy đơn và nghĩa vụ của các phiếu khác, trong khoảng 0 đến refund. Đơn
-- không có nghĩa vụ hủy → đúng bằng refund. Nghĩa vụ hủy đã khép vì đơn mở lại, và phần đã chi cho các lần hủy trước,
-- không tính (ADR-51).
SELECT least(@refund::bigint, greatest(
           (SELECT coalesce(sum(v.refund_amount), 0)
            FROM ord.returns_v AS v
            WHERE v.order_id = @order_id AND v.kind = 'customer_return' AND v.status IN ('restocked', 'closed'))
           - (SELECT coalesce(sum(o.amount - o.reopened_paid), 0)
              FROM cash.refund_obligations AS o
              WHERE o.order_id = @order_id
                AND o.reopened_at IS NULL
                AND (o.source = 'order_cancel'
                     OR (o.source = 'customer_return' AND o.return_id <> @return_id::uuid))), 0))::bigint AS due;

-- name: RefundObligationOrder :one
-- Đơn, nguồn, phiếu trả của nghĩa vụ (không khóa: bên gọi khóa đơn trước rồi mới khóa nghĩa vụ).
SELECT order_id, source, return_id
FROM cash.refund_obligations
WHERE id = @id;

-- name: LockRefundObligation :one
-- Khóa nghĩa vụ (nhóm 9) sau khi đã khóa đơn của nó.
SELECT *
FROM cash.refund_obligations
WHERE id = @id
FOR UPDATE;

-- name: PayRefundObligation :one
-- Cộng amount vào số đã chi khi còn mở và không vượt số phải hoàn; chi đủ → paid. Không dòng → bên gọi trả lỗi.
UPDATE cash.refund_obligations
SET paid_amount = paid_amount + @pay::bigint,
    status      = CASE WHEN paid_amount + @pay::bigint = amount THEN 'paid' ELSE 'open' END,
    updated_at  = @now::timestamptz,
    version     = version + 1
WHERE id = @id
  AND status = 'open'
  AND paid_amount + @pay::bigint <= amount
RETURNING *;

-- name: WaiveRefundObligation :one
-- Đóng nghĩa vụ còn mở là "không hoàn" kèm lý do. Không dòng → nghĩa vụ không còn mở.
UPDATE cash.refund_obligations
SET status       = 'waived',
    waive_reason = @reason::text,
    updated_at   = @now::timestamptz,
    version      = version + 1
WHERE id = @id
  AND status = 'open'
RETURNING *;

-- name: GetRefundObligation :one
-- Nghĩa vụ kèm mã đơn và mã khách của đơn (view công bố của ord).
SELECT r.*, coalesce(o.code, '')::text AS order_code, o.customer_id
FROM cash.refund_obligations r
LEFT JOIN ord.orders_v o ON o.id = r.order_id
WHERE r.id = @id;

-- name: ListRefundObligations :many
-- Nghĩa vụ mới nhất trước (mã uuidv7 giảm dần), lọc theo trạng thái (NULL: mọi trạng thái) và đơn (NULL: mọi đơn;
-- đơn thay thế thấy cả khoản exchange của phiếu đổi đã tạo ra nó, dù khoản đó ghi ở đơn gốc); trang sau bắt đầu sau mã before. Chỉ nghĩa vụ của đơn của người bán
-- @seller_id (ADR-29; câu con theo khóa chính của đơn), trong giới hạn xem đơn của người gọi (ord.order_visible, PQ-5).
SELECT r.*, coalesce(o.code, '')::text AS order_code, o.customer_id
FROM cash.refund_obligations r
LEFT JOIN ord.orders_v o ON o.id = r.order_id
WHERE (SELECT so.seller_id FROM ord.orders_v so WHERE so.id = r.order_id) = @seller_id
  AND ord.order_visible(r.order_id)
  AND (sqlc.narg(status)::text IS NULL OR r.status = sqlc.narg(status)::text)
  AND (sqlc.narg(order_id)::uuid IS NULL OR r.order_id = sqlc.narg(order_id)::uuid
       OR (r.source = 'exchange' AND EXISTS (SELECT 1
                                             FROM ord.returns_v v
                                             WHERE v.id = r.return_id
                                               AND v.replacement_order_id = sqlc.narg(order_id)::uuid)))
  AND (sqlc.narg(before)::uuid IS NULL OR r.id < sqlc.narg(before)::uuid)
ORDER BY r.id DESC
LIMIT @lim;

-- name: RefundObligationCounts :one
-- Số nghĩa vụ theo trạng thái và tổng còn phải hoàn của nghĩa vụ đang mở (số tiền trừ số đã chi), cùng phạm vi người
-- bán như ListRefundObligations (Task 647). sum() trên tập rỗng là NULL nên coalesce.
SELECT count(*) FILTER (WHERE r.status = 'open')::int AS open_count,
       count(*) FILTER (WHERE r.status = 'paid')::int AS paid_count,
       count(*) FILTER (WHERE r.status = 'waived')::int AS waived_count,
       coalesce(sum(r.amount - r.paid_amount) FILTER (WHERE r.status = 'open'), 0)::bigint AS open_remaining
FROM cash.refund_obligations r
WHERE (SELECT so.seller_id FROM ord.orders_v so WHERE so.id = r.order_id) = @seller_id
  AND ord.order_visible(r.order_id);

-- name: RefundObligationCustomer :one
-- Khách của đơn của nghĩa vụ (không khóa): bên gọi khóa khách (nhóm 5) trước khi chi (đơn nhóm 7, nghĩa vụ nhóm 9).
SELECT o.customer_id, r.status
FROM cash.refund_obligations r
JOIN ord.orders_v o ON o.id = r.order_id
WHERE r.id = @id;
