-- Phiếu thu, cọc, phiếu chi hoàn của đơn (kế hoạch M3, Task M3-30; Q-17). Chạy trong tenancy.WithTenant, trong tx của
-- bên gọi. Đường ghi khóa đơn trước (order.LockSnapshot, ADR-46 nhóm 7) rồi mới chạm cash.payments (nhóm 9).

-- name: OrderForPayment :one
-- Người bán, trạng thái, loại đơn, tổng đã thanh toán của đơn qua view công bố của ord (không khóa; RLS: tenant khác
-- như không có).
SELECT seller_id, status, order_type, prepaid_total
FROM ord.orders_v
WHERE id = @id;

-- name: InsertPayment :one
-- Chèn một phiếu (thu: amount > 0; chi hoàn: method refund, amount < 0, refund_obligation_id có; giảm cọc hay chuyển khoản
-- đã ghi: is_correction, amount < 0). Người ghi: staff có actor_id, system thì actor_id NULL. Chỉ ghi thêm.
-- Phiếu chi hoàn bằng chuyển khoản mang ảnh chụp tài khoản đã chuyển (năm cột refund_*; không có thì cả năm NULL).
INSERT INTO cash.payments (tenant_id, order_id, method, amount, reference, received_at, refund_obligation_id, actor_type,
                           actor_id, is_correction, refund_account_id, refund_bank_bin, refund_bank_name,
                           refund_account_holder, refund_account_last4)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @order_id, @method, @amount, @reference,
        @received_at::timestamptz, sqlc.narg(refund_obligation_id)::uuid, @actor_type,
        sqlc.narg(actor_id)::uuid, @is_correction, sqlc.narg(refund_account_id)::uuid,
        sqlc.narg(refund_bank_bin)::text, sqlc.narg(refund_bank_name)::text,
        sqlc.narg(refund_account_holder)::text, sqlc.narg(refund_account_last4)::text)
RETURNING *;

-- name: OrderTotals :one
-- Ba tổng tiền của đơn; chưa có phiếu → 0:
--   net: mọi phiếu (thu dương, chi hoàn âm);
--   paid: tiền khách đã trả khi đơn còn thu tiền, như net nhưng không trừ phiếu chi hoàn của phiếu khách trả, phiếu đổi, giao một phần
--         (tiền của đơn gốc giữ nguyên khi chi ba loại đó);
--   cash: như paid nhưng không tính tiền món trả đã cấn trừ (exchange_credit).
-- Đơn thay thế: phần cấn trừ shop đã trả lại khách (khoản hoàn exchange đã chi, ghi ở đơn gốc) không còn là tiền của đơn,
-- nên trừ khỏi net và paid.
WITH credit AS (
    SELECT coalesce(max(least(ob.paid_amount, greatest(
               (SELECT coalesce(sum(c.amount), 0)
                FROM cash.payments AS c
                WHERE c.order_id = @order_id AND c.method = 'exchange_credit')
               + ob.paid_amount - v.refund_amount, 0))), 0) AS refunded
    FROM ord.returns_v AS v
    JOIN cash.refund_obligations AS ob ON ob.order_id = v.order_id AND ob.return_id = v.id AND ob.source = 'exchange'
    WHERE v.replacement_order_id = @order_id AND v.kind = 'exchange'
)
SELECT (coalesce(sum(p.amount), 0) - (SELECT refunded FROM credit))::bigint AS net,
       (coalesce(sum(p.amount) FILTER (WHERE coalesce(r.source, '') NOT IN ('customer_return', 'exchange', 'partial_delivery')), 0)
        - (SELECT refunded FROM credit))::bigint AS paid,
       coalesce(sum(p.amount) FILTER (WHERE coalesce(r.source, '') NOT IN ('customer_return', 'exchange', 'partial_delivery')
                                        AND p.method <> 'exchange_credit'), 0)::bigint AS cash
FROM cash.payments AS p
LEFT JOIN cash.refund_obligations AS r ON r.id = p.refund_obligation_id
WHERE p.order_id = @order_id;

-- name: PrepaidEntries :many
-- Phiếu quyết định tiền đặt cọc, chuyển khoản đang còn của đơn, theo thứ tự ghi (mã uuidv7): cọc, chuyển khoản (kể cả phiếu
-- giảm) và chi hoàn tiền khách trả cho đơn (không tính phiếu khách trả, phiếu đổi, giao một phần, như OrderTotals).
SELECT p.method, p.amount, p.actor_type
FROM cash.payments AS p
LEFT JOIN cash.refund_obligations AS r ON r.id = p.refund_obligation_id
WHERE p.order_id = @order_id
  AND (p.method IN ('deposit', 'bank_transfer')
       OR p.method = 'refund' AND coalesce(r.source, '') NOT IN ('customer_return', 'exchange', 'partial_delivery'))
ORDER BY p.id;

-- name: PaidBeforeCancel :one
-- Tổng tiền khách đã trả cho đơn tính vào nghĩa vụ hoàn khi hủy: mọi phiếu trừ bù đổi hàng (exchange_credit là tiền
-- của đơn gốc chuyển sang, không phải tiền khách trả cho đơn này); chưa có phiếu → 0.
SELECT coalesce(sum(amount), 0)::bigint AS total
FROM cash.payments
WHERE order_id = @order_id
  AND method <> 'exchange_credit';

-- name: ListOrderPayments :many
-- Phiếu của đơn mới nhất trước (mã uuidv7 giảm dần); trang sau bắt đầu sau mã before.
SELECT *
FROM cash.payments
WHERE order_id = @order_id
  AND (sqlc.narg(before)::uuid IS NULL OR id < sqlc.narg(before)::uuid)
ORDER BY id DESC
LIMIT @lim;
