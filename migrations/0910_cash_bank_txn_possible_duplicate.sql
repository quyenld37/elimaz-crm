-- Lý do Cần xử lý mới của giao dịch ngân hàng (TT-6, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md). Pha mở rộng: chỉ
-- nới danh sách giá trị, không viết lại bảng (bảng tạo ở 0908, còn rất ít dòng).
-- - possible_duplicate: đường kia (webhook ↔ API tra giao dịch) đã ghi một dòng cùng tài khoản, cùng số tiền, cùng mã chuyển
--   khoản mà không ghép chắc được (mã tham chiếu ngân hàng và giờ đều lệch). Không biết là một khoản tiền tới hai lần hay khách
--   chuyển thêm, nên dòng này không tự ghi tiền vào đơn; người xem đối chiếu sao kê rồi xử lý.
-- - Thứ tự khóa: không bảng mới (ADR-46 không đổi). CHECK mới thêm NOT VALID rồi VALIDATE.

-- +goose Up
-- contract: chỉ mở rộng danh sách (6 giá trị cũ giữ nguyên, thêm possible_duplicate); bỏ ràng buộc cũ để thêm bản rộng hơn ngay dưới
ALTER TABLE cash.bank_transactions DROP CONSTRAINT bank_transactions_review_reason_check;
ALTER TABLE cash.bank_transactions
    ADD CONSTRAINT bank_transactions_review_reason_check CHECK (review_reason IN
        ('order_cancelled', 'order_shipped', 'underpaid', 'overpaid', 'unmatched', 'old_code', 'possible_duplicate')) NOT VALID;
ALTER TABLE cash.bank_transactions VALIDATE CONSTRAINT bank_transactions_review_reason_check;
