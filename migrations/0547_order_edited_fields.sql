-- Dữ liệu cho bộ chấm luật tự gửi hãng (đề xuất tự gửi 29/11/2026 mục 8, Task 581). Pha mở rộng: ADD COLUMN có mặc định
-- hằng (không viết lại bảng), GRANT UPDATE cột mới, thêm index. Không CONCURRENTLY: như 0509, CRM chưa chạy dữ liệu thật.
-- - ord.orders.edited_fields: tên các trường nhân viên đã sửa tay sau khi tạo đơn (order.Writer.Edit, tên EditField*:
--   lines, orderDiscount, couponCode, shippingFee, shipAddress, carrierNote, careBy, trafficSourceId), hợp các lần sửa,
--   xếp tăng dần, không trùng. Luật D4 ("đơn đã sửa tay") đọc cột này thay vì quét audit. Đơn có từ trước: '{}' (không
--   biết đã sửa hay chưa — tự gửi chỉ bật sau chạy thử bóng, đơn cũ đã gửi tay).
-- - Index đơn theo xã giao (ship_address->>'wardCode'), created_at: luật K8 tìm đơn của khách khác cùng địa chỉ trong 30
--   ngày (queries/ord/dispatch.sql DispatchSameWardOrders).

-- +goose Up
ALTER TABLE ord.orders ADD COLUMN edited_fields text[] NOT NULL DEFAULT '{}';
GRANT UPDATE (edited_fields) ON ord.orders TO crm_app;

CREATE INDEX orders_ship_ward_created ON ord.orders (tenant_id, (ship_address ->> 'wardCode'), created_at DESC);
