-- Mục tiêu doanh số ngày của shop (Task 700, mockup ux-1612 Tổng quan, chủ shop chốt 16/12/2026): một số cho mọi ngày,
-- đồng, 0 = chưa đặt (Tổng quan không vẽ thanh mục tiêu). Khoảng 0–100 tỷ kiểm ở order.Writer.UpdateSettings, CHECK
-- giữ cùng khoảng.
-- Pha mở rộng: thêm cột có mặc định và quyền ghi; không đổi cột cũ. CHECK thêm NOT VALID rồi VALIDATE ngay (như 0504:
-- một dòng mỗi tenant).

-- +goose Up
ALTER TABLE ord.order_settings ADD COLUMN daily_revenue_target bigint NOT NULL DEFAULT 0;
ALTER TABLE ord.order_settings
    ADD CONSTRAINT order_settings_daily_revenue_target_check
        CHECK (daily_revenue_target BETWEEN 0 AND 100000000000) NOT VALID;
ALTER TABLE ord.order_settings VALIDATE CONSTRAINT order_settings_daily_revenue_target_check;

GRANT UPDATE (daily_revenue_target) ON ord.order_settings TO crm_app;
