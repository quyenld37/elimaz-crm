-- Cách đóng mới của giao dịch ngân hàng (TT-7, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md). Pha mở rộng: chỉ nới
-- danh sách giá trị, không viết lại bảng (bảng tạo ở 0908, còn rất ít dòng).
-- - refunded: bấm Hoàn tiền khách khi khoản hoàn của đơn đã được ghi trả từ trước; chỉ đóng giao dịch (chủ shop 30/12/2026).
-- - duplicate: dòng nghi trùng (possible_duplicate) được nhân viên xác nhận là khoản trùng; không ghi tiền.
-- - acknowledged: dòng trả theo mã cũ (old_code) nhân viên đã xem; tiền đã nằm trong đơn từ lúc về.
-- - Thứ tự khóa: không bảng mới (ADR-46 không đổi). CHECK mới thêm NOT VALID rồi VALIDATE.

-- +goose Up
-- contract: chỉ mở rộng danh sách (7 giá trị cũ giữ nguyên, thêm refunded, duplicate, acknowledged); bỏ ràng buộc cũ để thêm bản rộng hơn ngay dưới
ALTER TABLE cash.bank_transactions DROP CONSTRAINT bank_transactions_resolution_check;
ALTER TABLE cash.bank_transactions
    ADD CONSTRAINT bank_transactions_resolution_check CHECK (resolution IN
        ('attached', 'order_restored', 'refund_opened', 'refunded_manually', 'not_order_money', 'waiting_more', 'to_cod',
         'refunded', 'duplicate', 'acknowledged')) NOT VALID;
ALTER TABLE cash.bank_transactions VALIDATE CONSTRAINT bank_transactions_resolution_check;
