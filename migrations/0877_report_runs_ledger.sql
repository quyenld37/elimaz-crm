-- Sổ doanh thu của Sổ kế toán chạy nền (docs/plan/ke-toan.md việc 3): thêm khóa ledger vào CHECK của
-- reporting.report_runs.report. Pha mở rộng: giữ đủ mười một khóa cũ (0826), bản cũ vẫn ghi được.

-- +goose Up
ALTER TABLE reporting.report_runs
    DROP CONSTRAINT report_runs_report_check,
    ADD CONSTRAINT report_runs_report_check CHECK (report IN ('dashboard', 'orders', 'order_drilldown', 'carriers',
        'best_sellers', 'stock', 'stock_movements', 'products', 'customers', 'discounts', 'revenue', 'ledger'));
