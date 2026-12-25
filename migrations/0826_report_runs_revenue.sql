-- Báo cáo Doanh thu theo thời gian chạy nền (plan docs/plan/ky-thuat/bao-cao-may-chu.md, BC-2): thêm khóa revenue vào CHECK của
-- reporting.report_runs.report. Pha mở rộng: giữ đủ mười khóa cũ (0690), bản cũ vẫn ghi được.

-- +goose Up
ALTER TABLE reporting.report_runs
    DROP CONSTRAINT report_runs_report_check,
    ADD CONSTRAINT report_runs_report_check CHECK (report IN ('dashboard', 'orders', 'order_drilldown', 'carriers',
        'best_sellers', 'stock', 'stock_movements', 'products', 'customers', 'discounts', 'revenue'));
