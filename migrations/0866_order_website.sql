-- Đơn ghi website khách đặt (WS-3, docs/plan/ky-thuat/website-may-chu.md).
-- - ord.orders.website_id: website của khóa kết nối đã tạo đơn (đơn web thường và đơn flash sale). NULL với mọi đơn nhân
--   viên lập, kể cả đơn trả, đơn đổi của một đơn web. Ghi một lần lúc tạo: crm_app không có quyền UPDATE cột này.
-- - Đơn web cũ (order_type ship) nhận website mặc định của shop; updated_at, version giữ nguyên để website không đọc lại
--   mọi đơn cũ như đơn vừa đổi.
-- - RLS bị ép cả với chủ bảng (FORCE): tạm bỏ ép trong transaction của migration rồi ép lại (như 0852). Trigger kiểm tổng
--   tiền (hoãn tới lúc commit) tắt đúng lúc điền: câu điền không đổi tiền, mà để sự kiện treo thì ALTER TABLE phía sau
--   báo lỗi.
-- - ord.orders_v nối website_id vào cuối (chép định nghĩa ở 0804); cập nhật docs/views.md cùng commit.
-- - Thứ tự khóa: không bảng mới (ADR-46 không đổi); chèn đơn chỉ tham chiếu dòng website.
--
-- Đường lùi: bản ứng dụng cũ chạy được trên schema này, đơn nó tạo để trống website_id.

-- +goose Up
ALTER TABLE platform.websites NO FORCE ROW LEVEL SECURITY;
ALTER TABLE ord.orders NO FORCE ROW LEVEL SECURITY;

ALTER TABLE ord.orders ADD COLUMN website_id uuid NULL;
ALTER TABLE ord.orders DISABLE TRIGGER orders_check_totals;
UPDATE ord.orders AS o
SET website_id = w.id
FROM platform.websites AS w
WHERE w.tenant_id = o.tenant_id AND w.is_default AND o.channel = 'web' AND o.order_type = 'ship';
ALTER TABLE ord.orders ENABLE TRIGGER orders_check_totals;
ALTER TABLE ord.orders
    ADD CONSTRAINT orders_website_fkey FOREIGN KEY (tenant_id, website_id)
        REFERENCES platform.websites (tenant_id, id) NOT VALID;
ALTER TABLE ord.orders VALIDATE CONSTRAINT orders_website_fkey;

ALTER TABLE ord.orders FORCE ROW LEVEL SECURITY;
ALTER TABLE platform.websites FORCE ROW LEVEL SECURITY;

CREATE OR REPLACE VIEW ord.orders_v WITH (security_invoker = true) AS
SELECT id, tenant_id, code, seller_id, customer_id, status, channel, grand_total, cod_amount, current_shipment_id,
       created_at,
       pending_reason, packing_status, payment_status, channel_account_id, traffic_source_id, conversation_id,
       external_ref, order_type, warehouse_id, ship_phone, address_complete, subtotal, line_discount_total,
       order_discount, coupon_discount, discount_total, shipping_fee_charged, prepaid_total, created_by, care_by,
       confirmed_at, cancelled_at, cancel_reason, draft_expires_at, duplicate_suspect, version,
       ship_phone_reversed, updated_at, cancelled_via_carrier, referral_ref, cancel_kind, deleted_at, website_id
FROM ord.orders;
