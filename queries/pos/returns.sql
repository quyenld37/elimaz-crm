-- Phiếu trả tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-4). Chạy trong tenancy.WithTenant (RLS của pos.*).
-- Danh sách phiếu trả đọc ở internal/queries.

-- name: InsertReturn :exec
-- Phần tiền của phiếu trả, chèn cuối cùng trong transaction của lệnh trả.
INSERT INTO pos.returns (return_id, tenant_id, shift_id, cashier_id, returned_at, method, refund_amount)
VALUES (@return_id, @tenant_id, @shift_id, @cashier_id, @returned_at, @method, @refund_amount);

-- name: LockReturn :one
-- Khóa phiếu trả (ADR-46 nhóm 4a, sau dòng ca) để trừ tiền vào hóa đơn mới.
SELECT r.shift_id, r.refund_amount, r.credit_used_by, t.code
FROM pos.returns AS r
JOIN ord.returns_v AS t ON t.id = r.return_id
WHERE r.return_id = @return_id
FOR UPDATE OF r;

-- name: UseReturnCredit :execrows
-- Ghi hóa đơn đã trừ tiền từ phiếu; phiếu đã dùng → 0 dòng.
UPDATE pos.returns SET credit_used_by = @order_id::uuid
WHERE return_id = @return_id AND credit_used_by IS NULL;
