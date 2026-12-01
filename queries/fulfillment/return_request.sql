-- Yêu cầu hoàn hàng khi khách hủy sau khi hàng đã đi (Task 622 B2, return_request_command.go).

-- name: ShipmentReturnState :one
-- Yêu cầu hoàn hiện tại của vận đơn (dòng đã khóa bởi LockShipmentForCancel) và mốc của lần yêu cầu đó.
SELECT return_request, return_requested_at FROM fulfillment.shipments WHERE id = @id;

-- name: SetShipmentReturnRequest :one
-- Đổi yêu cầu hoàn của vận đơn (đã khóa): pending ghi mốc yêu cầu mới (clock_timestamp: mỗi lần một mốc, kể cả hai
-- lần trong một transaction); trả mốc hiện hành. Không đổi version (không phải trường nhân viên sửa).
-- to_message (Task 630, chờ nhắn nhóm hãng): cũng ghi mốc yêu cầu, ghi lý do (rỗng → NULL), bỏ người/lúc đã nhắn cũ.
UPDATE fulfillment.shipments
SET return_request = @state::text,
    return_requested_at = CASE WHEN @state::text IN ('pending', 'to_message') THEN clock_timestamp()
                               ELSE return_requested_at END,
    return_reason = CASE WHEN @state::text IN ('pending', 'to_message') THEN NULLIF(@reason::text, '')
                         ELSE return_reason END,
    return_messaged_by = CASE WHEN @state::text IN ('pending', 'to_message') THEN NULL ELSE return_messaged_by END,
    return_messaged_at = CASE WHEN @state::text IN ('pending', 'to_message') THEN NULL ELSE return_messaged_at END,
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
SELECT return_request, return_fee_actual, return_reason, return_messaged_by, return_messaged_at
FROM fulfillment.shipments WHERE id = @id;

-- name: MarkShipmentReturnMessaged :exec
-- Nhân viên đã nhắn nhóm hãng yêu cầu hoàn (Task 630): vận đơn (đã khóa) to_message → messaged, ghi người, lúc.
UPDATE fulfillment.shipments
SET return_request = 'messaged', return_messaged_by = @user_id, return_messaged_at = now(), updated_at = now()
WHERE id = @id AND return_request = 'to_message';

-- name: ResolveOpenAnomalyKind :exec
-- Đóng việc Cần xem loại kind còn mở của vận đơn (cách xử lý, người đóng — NULL khi hệ thống tự đóng) rồi tính lại
-- needs_review theo việc còn mở (Task 630).
WITH closed AS (
    UPDATE fulfillment.shipment_anomalies a
    SET status = 'resolved', resolution = @resolution, resolved_by = sqlc.narg(resolved_by)::uuid, resolved_at = now(),
        updated_at = now()
    WHERE a.shipment_id = @shipment_id AND a.kind = @kind::text AND a.status = 'open'
    RETURNING a.id
)
UPDATE fulfillment.shipments s
SET needs_review = EXISTS (
        SELECT 1 FROM fulfillment.shipment_anomalies x
        WHERE x.shipment_id = s.id AND x.status = 'open' AND x.id NOT IN (SELECT id FROM closed)
    ),
    updated_at = now()
WHERE s.id = @shipment_id AND EXISTS (SELECT 1 FROM closed);
