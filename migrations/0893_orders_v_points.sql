-- ord.orders_v nối points_discount vào cuối (TD-6, docs/plan/ky-thuat/tich-diem-may-chu.md): Báo cáo doanh thu tách tiền giảm do
-- tiêu điểm khỏi Chiết khấu. CREATE OR REPLACE VIEW giữ tên, thứ tự, kiểu mọi cột cũ, GRANT và security_invoker (chép định
-- nghĩa ở 0866). Cập nhật docs/views.md cùng commit.

-- +goose Up
CREATE OR REPLACE VIEW ord.orders_v WITH (security_invoker = true) AS
SELECT id, tenant_id, code, seller_id, customer_id, status, channel, grand_total, cod_amount, current_shipment_id,
       created_at,
       pending_reason, packing_status, payment_status, channel_account_id, traffic_source_id, conversation_id,
       external_ref, order_type, warehouse_id, ship_phone, address_complete, subtotal, line_discount_total,
       order_discount, coupon_discount, discount_total, shipping_fee_charged, prepaid_total, created_by, care_by,
       confirmed_at, cancelled_at, cancel_reason, draft_expires_at, duplicate_suspect, version,
       ship_phone_reversed, updated_at, cancelled_via_carrier, referral_ref, cancel_kind, deleted_at, website_id,
       points_discount
FROM ord.orders;
