-- Giữ hàng theo dòng đơn (kế hoạch M1, Task M1-28; 05 mục 2 B2). Chạy trong tenancy.WithTenant.

-- name: InsertReservation :exec
INSERT INTO inventory.stock_reservations
    (id, tenant_id, order_item_id, variant_id, warehouse_id, quantity, expires_at, allow_negative)
VALUES (@id, @tenant_id, @order_item_id::uuid, @variant_id, @warehouse_id, @quantity,
        sqlc.narg(expires_at)::timestamptz, @allow_negative);

-- name: LockReservations :many
-- Khóa theo id tăng dần (ADR-46), sau khi đã khóa số dư (LockBalancesOfReservations).
SELECT id, variant_id, warehouse_id, quantity, state, allow_negative
FROM inventory.stock_reservations
WHERE id = ANY (@ids::uuid[])
ORDER BY id
FOR UPDATE;

-- name: SetReservationState :many
-- Đổi trạng thái chỉ khi đang ở trạng thái cũ; trả các dòng đã đổi (ít hơn số mã → sai trạng thái).
-- unit_cost (BC-1): sang consumed thì chép Giá vốn hiện tại (chưa có → NULL), sang trạng thái khác (cả đảo giao) thì về
-- NULL. Đọc variant_costs không khóa, sau khi bên gọi đã khóa số dư: lý do ở ADR-46 "Giá vốn lúc giao xong".
UPDATE inventory.stock_reservations AS r
SET state = @to_state::text, release_reason = sqlc.narg(release_reason)::text, state_changed_at = now(),
    unit_cost = CASE WHEN @to_state::text = 'consumed' THEN (
        SELECT c.avg_cost FROM inventory.variant_costs AS c
        WHERE c.tenant_id = r.tenant_id AND c.variant_id = r.variant_id
    ) END
WHERE r.id = ANY (@ids::uuid[]) AND r.state = @from_state
RETURNING r.id;

-- name: ReservationIDsByItems :many
-- Dòng giữ hàng của các dòng đơn đang ở trạng thái state (không khóa: lõi khóa theo thứ tự ADR-46).
SELECT id
FROM inventory.stock_reservations
WHERE order_item_id = ANY (@order_item_ids::uuid[]) AND state = @state
ORDER BY id;

-- name: CountReservationsByItems :many
-- Số dòng giữ hàng của các dòng đơn theo trạng thái (không khóa; bên gọi đã khóa đơn, ADR-46 nhóm 7).
SELECT state, count(*)::int AS n
FROM inventory.stock_reservations
WHERE order_item_id = ANY (@order_item_ids::uuid[])
GROUP BY state;

-- name: HeldReservationsOfVariants :many
-- Dòng giữ hàng held của các biến thể ở một kho, kèm người bán của số dư (Task 406: biến thể thiếu sau kiểm kho). Không
-- khóa: chỉ để báo cho nhân viên, bước lấy hàng tự kiểm dưới khóa.
SELECT r.id, r.order_item_id, r.variant_id, r.quantity, b.seller_id
FROM inventory.stock_reservations AS r
JOIN inventory.stock_balances AS b ON b.variant_id = r.variant_id AND b.warehouse_id = r.warehouse_id
WHERE r.warehouse_id = @warehouse_id AND r.variant_id = ANY (@variant_ids::uuid[]) AND r.state = 'held'
ORDER BY r.variant_id, r.id;
