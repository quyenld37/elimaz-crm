-- Sổ điểm và số dư điểm (plan tich-diem-may-chu, TD-3). Chạy trong tenancy.WithTenant; bên gọi đường ghi đã khóa khách
-- (ADR-46 nhóm 5) nên nhóm hồ sơ không đổi tới cuối transaction. Thứ tự khóa: point_accounts → point_entries.

-- name: PointBalances :many
-- Điểm của khách theo từng mã trong customer_ids (gốc hay hồ sơ con): tổng số dư mọi hồ sơ cùng gốc, 0 khi chưa có dòng.
SELECT c.id, coalesce(sum(a.balance), 0)::bigint AS balance
FROM customer.customers_v AS c
JOIN customer.customers_v AS m ON m.root_id = c.root_id
LEFT JOIN promotion.point_accounts AS a ON a.customer_id = m.id
WHERE c.id = ANY(sqlc.arg(customer_ids)::uuid[])
GROUP BY c.id;

-- name: LockPointAccounts :many
-- Khóa số dư của các hồ sơ members, theo customer_id tăng dần; hồ sơ chưa có dòng thì không trả.
SELECT customer_id, balance
FROM promotion.point_accounts
WHERE customer_id = ANY(sqlc.arg(members)::uuid[])
ORDER BY customer_id
FOR UPDATE;

-- name: AddPoints :exec
INSERT INTO promotion.point_accounts (tenant_id, customer_id, balance)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @customer_id, @points)
ON CONFLICT (tenant_id, customer_id) DO UPDATE
SET balance = promotion.point_accounts.balance + excluded.balance, updated_at = excluded.updated_at;

-- name: TakePoints :exec
-- Trừ số dư của một hồ sơ đã khóa; quá số dư thì CHECK (balance >= 0) từ chối.
UPDATE promotion.point_accounts
SET balance = balance - sqlc.arg(points)::int, updated_at = clock_timestamp()
WHERE customer_id = @customer_id;

-- name: InsertPointEntry :exec
INSERT INTO promotion.point_entries (tenant_id, customer_id, order_id, kind, points, shortfall, earn_unit, multiplier_pct,
                                     cause, reason, actor_id)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @customer_id, sqlc.narg(order_id), @kind, @points,
        @shortfall, sqlc.narg(earn_unit), sqlc.narg(multiplier_pct), sqlc.narg(cause), sqlc.narg(reason),
        sqlc.narg(actor_id));

-- name: ListPointEntries :many
-- Sổ điểm của các hồ sơ members, mới nhất trước (id uuidv7 giảm dần), sau con trỏ after. balance: điểm của cả nhóm sau
-- dòng đó, tính trên mọi dòng của nhóm trước khi cắt trang. order_seen: người xem được thấy đơn của dòng (giới hạn xem
-- đơn, PQ-5).
SELECT e.id, e.created_at, e.kind, e.points, e.shortfall, e.balance, e.order_id, e.cause, e.reason, e.actor_id,
       coalesce(ord.order_visible(e.order_id), false)::boolean AS order_seen
FROM (
    SELECT p.id, p.created_at, p.kind, p.points, p.shortfall, p.order_id, p.cause, p.reason, p.actor_id,
           (sum(p.points::bigint + p.shortfall) OVER (ORDER BY p.id))::bigint AS balance
    FROM promotion.point_entries AS p
    WHERE p.customer_id = ANY(sqlc.arg(members)::uuid[])
) AS e
WHERE sqlc.narg(after)::uuid IS NULL OR e.id < sqlc.narg(after)::uuid
ORDER BY e.id DESC
LIMIT sqlc.arg(row_limit);

-- name: OrderRedeemEntries :many
-- Các dòng tiêu điểm và trả lại điểm đã tiêu của các đơn order_ids, cũ trước. Bên gọi đã khóa đơn nên dòng không đổi tới
-- cuối transaction.
SELECT customer_id, order_id::uuid AS order_id, kind, points
FROM promotion.point_entries
WHERE order_id = ANY(sqlc.arg(order_ids)::uuid[]) AND kind IN ('redeem', 'redeem_release')
ORDER BY id;

-- name: OrderEarnedPoints :one
-- Điểm khách được cộng nhờ đơn, đã trừ phần trừ lại (trả hàng, hoàn, giao lại); 0 khi chưa cộng.
SELECT coalesce(sum(points), 0)::bigint AS points
FROM promotion.point_entries
WHERE order_id = @order_id::uuid AND kind IN ('earn', 'earn_reversal');
