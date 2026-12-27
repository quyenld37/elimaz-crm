-- Mở lại đơn đã hủy (docs/adr/0051-mo-lai-don.md; plan docs/plan/ky-thuat/don-hang-may-chu.md, PR 9).
-- - stock_reservations: khóa duy nhất theo dòng đơn chỉ còn áp cho dòng chưa released, để đơn mở lại giữ hàng bằng dòng
--   mới. Index thường (tenant_id, order_item_id) thay phần tra theo dòng đơn mà khóa cũ đang gánh.
-- - refund_obligations.reopened_at: khoản hoàn do hủy đã khép vì đơn mở lại (NULL: đang có hiệu lực). reopened_paid: phần
--   đã chi cho các lần hủy trước.
-- Bản cũ vẫn ghi được: chỉ nới khóa, cột mới có DEFAULT. Bảng của một shop còn nhỏ nên tạo index trong transaction.

-- +goose Up
CREATE UNIQUE INDEX stock_reservations_live_item_key
    ON inventory.stock_reservations (tenant_id, order_item_id, variant_id, warehouse_id) WHERE state <> 'released';
CREATE INDEX stock_reservations_order_item ON inventory.stock_reservations (tenant_id, order_item_id);
-- contract: chỉ nới (mọi dòng cũ vẫn hợp lệ); không câu ghi nào dùng tên khóa này
ALTER TABLE inventory.stock_reservations DROP CONSTRAINT stock_reservations_item_key;

ALTER TABLE cash.refund_obligations
    ADD COLUMN reopened_at timestamptz NULL,
    ADD COLUMN reopened_paid bigint NOT NULL DEFAULT 0 CHECK (reopened_paid >= 0 AND reopened_paid <= paid_amount);
GRANT UPDATE (amount, reopened_at, reopened_paid) ON cash.refund_obligations TO crm_app;
