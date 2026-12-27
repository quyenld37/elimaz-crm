-- Hủy đơn (kế hoạch M2, Task M2-21). Chạy trong tenancy.WithTenant, trong tx của bên gọi; đơn đã khóa bằng LockOrder
-- (ADR-46 nhóm 7) và version là version sau lần đổi trạng thái vừa xong trong cùng tx (applyTransition). Không gán
-- status (đổi trạng thái chỉ ở transition.sql) và không tăng version (cùng một lần đổi của đơn).

-- name: SetCancelReason :execrows
-- Ghi kiểu hủy, lý do, ghi chú hủy (yêu cầu hủy, hủy) hoặc bỏ cả ba (NULL: hãng từ chối hủy, đơn về confirmed).
-- Kiểu hủy NULL khi lệnh hủy không kèm kiểu (đơn đã gửi hãng, hệ thống hủy): loại hủy suy từ lý do (0801).
UPDATE ord.orders
SET cancel_reason = sqlc.narg(reason)::text,
    cancel_note   = sqlc.narg(note)::text,
    cancel_kind   = sqlc.narg(kind)::text
WHERE seller_id = @seller_id AND id = @id AND version = @version;

-- name: ClearShipmentOfCancelled :execrows
-- Đơn vừa sang cancelled thì không còn vận đơn hiện hành (WB12: không có đơn cancelled còn vận đơn). Đơn hủy lúc còn
-- vận đơn là đơn hủy qua hãng (cancel_requested → cancelled, Task 593: "HVC hủy").
UPDATE ord.orders
SET current_shipment_id = NULL,
    cancelled_via_carrier = true
WHERE seller_id = @seller_id AND id = @id AND version = @version AND status = 'cancelled'
  AND current_shipment_id IS NOT NULL;

-- name: ClearCancelOfReopened :execrows
-- Đơn vừa mở lại (cancelled → confirmed, ADR-51): bỏ kiểu hủy, lý do, ghi chú, cờ hãng hủy; đóng gói làm lại từ đầu vì
-- hàng đã xếp lại kệ. Lần hủy cũ còn ở lịch sử trạng thái.
UPDATE ord.orders
SET cancel_reason         = NULL,
    cancel_note           = NULL,
    cancel_kind           = NULL,
    cancelled_via_carrier = false,
    packing_status        = 'none'
WHERE seller_id = @seller_id AND id = @id AND version = @version AND status = 'confirmed';
