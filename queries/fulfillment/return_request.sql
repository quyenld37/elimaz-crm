-- Yêu cầu hoàn hàng khi khách hủy sau khi hàng đã đi (Task 622 B2, return_request_command.go).

-- name: ShipmentReturnState :one
-- Yêu cầu hoàn hiện tại của vận đơn (dòng đã khóa bởi LockShipmentForCancel) và mốc của lần yêu cầu đó.
SELECT return_request, return_requested_at FROM fulfillment.shipments WHERE id = @id;

-- name: SetShipmentReturnRequest :one
-- Đổi yêu cầu hoàn của vận đơn (đã khóa): pending ghi mốc yêu cầu mới (clock_timestamp: mỗi lần một mốc, kể cả hai
-- lần trong một transaction); trả mốc hiện hành. Không đổi version (không phải trường nhân viên sửa).
UPDATE fulfillment.shipments
SET return_request = @state::text,
    return_requested_at = CASE WHEN @state::text = 'pending' THEN clock_timestamp() ELSE return_requested_at END,
    updated_at = now()
WHERE id = @id
RETURNING return_requested_at;

-- name: ReturnRequestTarget :one
-- Vận đơn của lệnh hoàn (đọc không khóa, ngoài transaction của lệnh): trạng thái, chế độ, mã hãng, yêu cầu hoàn.
SELECT s.id, s.carrier_key, s.carrier_account_id, s.tracking_code, s.status, s.return_request, s.return_requested_at,
       a.mode
FROM fulfillment.shipments s
JOIN fulfillment.carrier_accounts a ON a.tenant_id = s.tenant_id AND a.id = s.carrier_account_id
WHERE s.id = @id;

-- name: ShipmentReturnInfo :one
-- Yêu cầu hoàn và phí hoàn của vận đơn cho màn (ShipmentView). Câu riêng, chỉ gọi khi vận đơn đã rời shop: đường tạo
-- vận đơn (Ship) không đọc cột của 0747 — test dữ liệu M1 dựng vận đơn trên schema cũ (shiptest, trước 0303).
SELECT return_request, return_fee_actual FROM fulfillment.shipments WHERE id = @id;
