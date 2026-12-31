-- Lý do đóng lượt thanh toán (TT-8, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md): shipped là link hệ thống tự hủy vì
-- đơn đã gửi hãng; trang của khách còn mở được để báo điều đó. NULL: các lý do khác, nhìn status là đủ. Pha mở rộng: thêm một
-- cột cho phép rỗng.

-- +goose Up
ALTER TABLE cash.payment_attempts
    ADD COLUMN close_reason text,
    ADD CONSTRAINT payment_attempts_close_reason_check
        CHECK (close_reason IS NULL OR (close_reason = 'shipped' AND status = 'cancelled'));
