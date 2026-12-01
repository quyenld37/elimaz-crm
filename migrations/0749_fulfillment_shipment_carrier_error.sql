-- Lỗi hãng gần nhất của vận đơn (Task 628): lệnh ghi (tạo, hủy, sửa địa chỉ, giao lại, hoàn) gặp lỗi của hãng thì ghi
-- mã lỗi kèm thông điệp của hãng (đã che SĐT, khóa bằng logging.ScrubText, tối đa 300 ký tự) để nhân viên đọc trong
-- "Cần xem". Chủ dữ liệu: module fulfillment. Không phải dữ liệu cá nhân. Pha mở rộng: chỉ thêm cột rỗng được.

-- +goose Up
ALTER TABLE fulfillment.shipments
    ADD COLUMN last_carrier_error    text CHECK (char_length(last_carrier_error) BETWEEN 1 AND 300),
    ADD COLUMN last_carrier_error_at timestamptz;

GRANT UPDATE (last_carrier_error, last_carrier_error_at) ON fulfillment.shipments TO crm_app;

