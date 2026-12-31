-- Mã thứ hai của một giao dịch ngân hàng (TT-6, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md). Pha mở rộng: thêm một
-- cột cho phép rỗng và hai index trên bảng mới tạo ở 0908 (còn rất ít dòng).
-- - SePay đặt hai mã khác nhau cho cùng một khoản tiền: webhook mang mã số nguyên, API tra giao dịch mang UUID. Dòng ghi
--   theo đường này giữ mã của đường kia ở twin_txn_id, để lần hỏi lại sau nhận ra ngay và mỗi dòng chỉ ghép với một mã.
-- - bank_transactions_match: tìm dòng cùng tài khoản, cùng số tiền, gần giờ để ghép hai mã (cash.Ingest).

-- +goose Up
ALTER TABLE cash.bank_transactions ADD COLUMN twin_txn_id text;
CREATE UNIQUE INDEX bank_transactions_twin ON cash.bank_transactions (tenant_id, account_id, twin_txn_id)
    WHERE twin_txn_id IS NOT NULL;
CREATE INDEX bank_transactions_match ON cash.bank_transactions (tenant_id, account_id, amount, occurred_at);
