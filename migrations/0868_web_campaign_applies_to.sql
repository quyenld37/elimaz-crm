-- Nơi áp của chiến dịch giảm giá (KM-4, chủ shop duyệt 28/12/2026): 'web' chỉ website (mặc định, mọi chiến dịch cũ),
-- 'all_orders' website và đơn nhân viên lên. Pha mở rộng: chỉ thêm cột.

-- +goose Up
ALTER TABLE promotion.web_campaigns
    ADD COLUMN applies_to text NOT NULL DEFAULT 'web'
        CONSTRAINT web_campaigns_applies_to_check CHECK (applies_to IN ('web', 'all_orders'));
GRANT UPDATE (applies_to) ON promotion.web_campaigns TO crm_app;
