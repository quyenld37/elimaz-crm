-- Ước tính phí đổi địa chỉ (Task 624, address_fee.go): dòng pending + lệnh command.shipment.address_fee.

-- name: AddressFeeShipment :one
-- Vận đơn cho ước tính phí đổi địa chỉ (đọc không khóa: ước tính không đổi gì của vận đơn): trạng thái, hãng, mã hãng,
-- tài khoản, chế độ và kho của tài khoản (phạm vi quyền).
SELECT s.id, s.status, s.carrier_key, s.carrier_account_id, s.tracking_code, a.mode, a.warehouse_id
FROM fulfillment.shipments s
JOIN fulfillment.carrier_accounts a ON a.tenant_id = s.tenant_id AND a.id = s.carrier_account_id
WHERE s.id = @id;

-- name: InsertAddressFeeEstimate :one
INSERT INTO fulfillment.address_fee_estimates (tenant_id, shipment_id, province_code, ward_code, requested_by)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @shipment_id, @province_code, @ward_code, @requested_by)
RETURNING id, status, created_at;

-- name: GetAddressFeeEstimate :one
-- Một lần ước tính của vận đơn shipment_id (khác vận đơn → không có dòng).
SELECT id, shipment_id, province_code, ward_code, status, shipping_fee, adjustment_fee, error_code, created_at
FROM fulfillment.address_fee_estimates
WHERE id = @id AND shipment_id = @shipment_id;

-- name: FinishAddressFeeEstimate :execrows
-- Ghi kết quả lần ước tính id khi còn pending (lệnh chạy lại, ghi hai lần không đổi gì): ok kèm hai số phí, hay error
-- kèm mã.
UPDATE fulfillment.address_fee_estimates
SET status = @status, shipping_fee = sqlc.narg(shipping_fee), adjustment_fee = sqlc.narg(adjustment_fee),
    error_code = sqlc.narg(error_code), updated_at = now()
WHERE id = @id AND status = 'pending';

-- name: DeleteOldAddressFeeEstimates :execrows
-- Dọn lần ước tính tạo trước @before (lô tối đa @max_rows).
DELETE FROM fulfillment.address_fee_estimates
WHERE id IN (
    SELECT e.id FROM fulfillment.address_fee_estimates e
    WHERE e.created_at < @before
    ORDER BY e.created_at
    LIMIT @max_rows
    FOR UPDATE SKIP LOCKED);
