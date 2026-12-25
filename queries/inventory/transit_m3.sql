-- Giao một phần và đảo phiếu xuất (kế hoạch M3, Task M3-05; inventory.Writer.ConsumePartial, ReverseConsumption).
-- Chạy trong tenancy.WithTenant. Thứ tự khóa ADR-46 nhóm 11: số dư (LockBalancesOfReservations) trước giữ hàng
-- (LockReservations), rồi mới đổi.

-- name: InTransitReservationsByItems :many
-- Dòng giữ hàng in_transit của các dòng đơn (không khóa: bên gọi khóa theo thứ tự ADR-46 rồi kiểm lại trạng thái).
SELECT id, order_item_id
FROM inventory.stock_reservations
WHERE order_item_id = ANY (@order_item_ids::uuid[]) AND state = 'in_transit'
ORDER BY id;

-- name: ConsumeReservationPart :execrows
-- Giao một phần dòng giữ hàng đã khóa: bớt qty, phần còn lại vẫn in_transit (CHECK quantity > 0 giữ bởi quantity > qty).
-- partial_unit_cost (BC-1): Giá vốn lúc này của phần vừa giao, đọc như SetReservationState; số cái ở dòng sổ
-- consume_partial.
UPDATE inventory.stock_reservations AS r
SET quantity = r.quantity - @qty::int,
    partial_unit_cost = (
        SELECT c.avg_cost FROM inventory.variant_costs AS c
        WHERE c.tenant_id = r.tenant_id AND c.variant_id = r.variant_id
    )
WHERE r.id = @id AND r.state = 'in_transit' AND r.quantity > @qty::int;

-- name: ReservationsWithStep :many
-- Dòng giữ hàng (trong ids) đã có dòng sổ doc_type order ở một bước trong steps: giao một phần, giao đủ không ghi lần
-- hai (khóa unique của sổ).
SELECT DISTINCT doc_id, step
FROM inventory.stock_ledger
WHERE doc_type = 'order' AND doc_id = ANY (@ids::uuid[]) AND step = ANY (@steps::text[]);
