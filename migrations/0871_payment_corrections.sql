-- Sửa tiền đặt cọc, chuyển khoản của đơn (PR 15 Đơn hàng, chủ shop duyệt 28/12/2026). cash.payments chỉ ghi thêm, nên giảm
-- tiền là thêm một phiếu âm cùng phương thức, đánh dấu is_correction. Bản cũ không gửi cột này vẫn chạy đúng luật cũ.

-- +goose Up
ALTER TABLE cash.payments
    ADD COLUMN is_correction boolean NOT NULL DEFAULT false,
    DROP CONSTRAINT payments_refund_sign,
    ADD CONSTRAINT payments_refund_sign CHECK ((method = 'refund' OR is_correction) = (amount < 0)) NOT VALID,
    ADD CONSTRAINT payments_correction_method
        CHECK (NOT is_correction OR method IN ('deposit', 'bank_transfer')) NOT VALID;
ALTER TABLE cash.payments VALIDATE CONSTRAINT payments_refund_sign;
ALTER TABLE cash.payments VALIDATE CONSTRAINT payments_correction_method;
