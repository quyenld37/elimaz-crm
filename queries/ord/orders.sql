-- Đơn tối thiểu (kế hoạch M1, Task M1-30; 05 mục 2). Chạy trong tenancy.WithTenant. Thứ tự khóa ADR-46 nhóm 7.
-- Khóa đơn: Task M1-30b (333); gắn, gỡ vận đơn và tổng thanh toán ở shiphooks.sql (Task M2-18). Chèn đơn ở
-- create.sql, đổi trạng thái ở transition.sql (Task M2-16).

-- name: LockOrder :one
-- Khóa đơn trước mọi dòng nhóm sau (ADR-46 nhóm 7, dòng "khóa đơn trước"). Bên gọi (fulfillment) truyền người bán
-- của tài khoản hãng (ADR-29, Task M1-37). Không lọc đơn đã xóa (consumer tiền, vận đơn, nghi trùng phải khóa được);
-- đường ghi của nhân viên dùng lockLiveOrder, từ chối đơn có deleted_at.
SELECT id, tenant_id, seller_id, customer_id, status, pending_reason, current_shipment_id, address_complete, version,
       grand_total, prepaid_total, cod_amount, payment_status, packing_status, order_type, warehouse_id, channel,
       subtotal, discount_total, deleted_at
FROM ord.orders
WHERE seller_id = @seller_id AND id = @id
FOR UPDATE;

-- name: HoldOrder :exec
-- Giữ dòng đơn FOR KEY SHARE trước khi ghi dòng ở nhóm sau trỏ tới đơn qua khóa ngoại (sổ điểm, ADR-46 nhóm 7 trước nhóm
-- 10): chờ lệnh đang khóa đơn FOR UPDATE xong, không chặn lệnh cập nhật cột thường. Việc hệ thống, tra theo khóa chính.
SELECT id FROM ord.orders WHERE id = @id FOR KEY SHARE;

-- name: LockOrdersSkipBusy :many
-- Lịch cash.expire_attempts (TT-4): khóa các đơn ids theo id tăng dần (ADR-46 nhóm 7); đơn đang bị khóa (nhân viên đang sửa, tiền đang về) bỏ qua tới kỳ
-- sau. Việc hệ thống, mọi người bán; không lọc đơn đã xóa (lượt của đơn đã xóa vẫn phải đóng).
SELECT id, seller_id
FROM ord.orders
WHERE id = ANY(@ids::uuid[])
ORDER BY id
FOR UPDATE SKIP LOCKED;
