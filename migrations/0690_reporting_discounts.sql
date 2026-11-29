-- Báo cáo chiết khấu (Task 578 = N5, rà UI 29/11 đối chiếu Nhanh: có trước ngày mở). Pha mở rộng: hai view chỉ đọc,
-- nới một CHECK (giữ đủ giá trị cũ).
-- - promotion.coupon_redemptions_v: lượt dùng mã của đơn (mã, đơn, số giảm, trạng thái active/released), không có
--   customer_id, release_reason. Báo cáo chỉ tính lượt active (đơn đã trả lượt thì không còn giảm theo mã).
-- - ord.order_campaign_lines_v: dòng đơn có chiến dịch web (chiến dịch, số giảm của dòng lúc tạo đơn).
-- - reporting.report_runs.report: thêm khóa discounts (CHECK cũ giữ đủ chín khóa của 0601).
-- security_invoker: RLS của bảng gốc áp cho người đọc (crm_app trong tenancy.WithTenant).

-- +goose Up
CREATE VIEW promotion.coupon_redemptions_v WITH (security_invoker = true) AS
SELECT id, tenant_id, coupon_id, order_id, discount, status, created_at
FROM promotion.coupon_redemptions;

CREATE VIEW ord.order_campaign_lines_v WITH (security_invoker = true) AS
SELECT id, tenant_id, seller_id, order_id, web_campaign_id, web_campaign_discount
FROM ord.order_items
WHERE web_campaign_id IS NOT NULL;

GRANT SELECT ON promotion.coupon_redemptions_v, ord.order_campaign_lines_v TO crm_app;

ALTER TABLE reporting.report_runs
    DROP CONSTRAINT report_runs_report_check,
    ADD CONSTRAINT report_runs_report_check CHECK (report IN ('dashboard', 'orders', 'order_drilldown', 'carriers',
        'best_sellers', 'stock', 'stock_movements', 'products', 'customers', 'discounts'));
