-- ord.orders_v nối deleted_at vào cuối (plan docs/plan/ky-thuat/don-hang-may-chu.md, PR 3): mọi nơi đọc đơn qua view
-- (danh sách, số đếm, báo cáo, thống kê khách, hoa hồng CTV) lọc deleted_at IS NULL. CREATE OR REPLACE VIEW giữ tên,
-- thứ tự, kiểu mọi cột cũ, GRANT và security_invoker (chép định nghĩa ở 0802). Cập nhật docs/views.md cùng commit.

-- +goose Up
CREATE OR REPLACE VIEW ord.orders_v WITH (security_invoker = true) AS
SELECT id, tenant_id, code, seller_id, customer_id, status, channel, grand_total, cod_amount, current_shipment_id,
       created_at,
       pending_reason, packing_status, payment_status, channel_account_id, traffic_source_id, conversation_id,
       external_ref, order_type, warehouse_id, ship_phone, address_complete, subtotal, line_discount_total,
       order_discount, coupon_discount, discount_total, shipping_fee_charged, prepaid_total, created_by, care_by,
       confirmed_at, cancelled_at, cancel_reason, draft_expires_at, duplicate_suspect, version,
       ship_phone_reversed, updated_at, cancelled_via_carrier, referral_ref, cancel_kind, deleted_at
FROM ord.orders;
