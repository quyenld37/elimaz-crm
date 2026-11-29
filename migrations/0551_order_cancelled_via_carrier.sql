-- Đơn hủy qua hãng ("HVC hủy", Task 593; chủ shop 29/11 đối chiếu Nhanh, quyết định 3: hủy do hãng / qua
-- cancel_requested). Pha mở rộng: ADD COLUMN có mặc định hằng (không viết lại bảng), GRANT UPDATE cột mới,
-- CREATE OR REPLACE VIEW nối cột vào cuối ord.orders_v (giữ tên, thứ tự, kiểu mọi cột cũ, GRANT, security_invoker).
-- - ord.orders.cancelled_via_carrier: true khi đơn sang cancelled lúc còn vận đơn hiện hành, tức đơn cancel_requested
--   mà hãng xác nhận hủy hay lệnh tạo vận đơn chết chắc chắn chưa có kiện (order.Writer: ClearShipmentOfCancelled).
--   cancel_reason của nhân viên giữ nguyên. Hãng tự hủy vận đơn của đơn confirmed không hủy đơn (05 mục 2, B1).
-- - Đơn hủy trước migration: false (CRM chưa chạy dữ liệu thật, như 0509, 0547).
-- - Thứ tự khóa: không bảng mới (ADR-46 không đổi).

-- +goose Up
ALTER TABLE ord.orders ADD COLUMN cancelled_via_carrier boolean NOT NULL DEFAULT false;
GRANT UPDATE (cancelled_via_carrier) ON ord.orders TO crm_app;

CREATE OR REPLACE VIEW ord.orders_v WITH (security_invoker = true) AS
SELECT id, tenant_id, code, seller_id, customer_id, status, channel, grand_total, cod_amount, current_shipment_id,
       created_at,
       pending_reason, packing_status, payment_status, channel_account_id, traffic_source_id, conversation_id,
       external_ref, order_type, warehouse_id, ship_phone, address_complete, subtotal, line_discount_total,
       order_discount, coupon_discount, discount_total, shipping_fee_charged, prepaid_total, created_by, care_by,
       confirmed_at, cancelled_at, cancel_reason, draft_expires_at, duplicate_suspect, version,
       ship_phone_reversed, updated_at, cancelled_via_carrier
FROM ord.orders;
