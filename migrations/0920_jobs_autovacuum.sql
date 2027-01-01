-- Bảng hàng đợi đổi dòng liên tục: dọn khi khoảng 5% dòng đã chết, không chờ 20% mặc định. Trên máy thử 01/01/2027 bảng có
-- 375.000 dòng nên mức mặc định là 75.000 dòng chết, cao hơn ngưỡng cảnh báo jobs-dead-tuples (50.000): cảnh báo kêu mỗi kỳ
-- trước khi autovacuum chạy. Chỉ đổi cài đặt của bảng, không ghi lại bảng; bản cũ chạy được cùng.

-- +goose Up
ALTER TABLE platform.jobs SET (autovacuum_vacuum_scale_factor = 0.05);

-- +goose Down
ALTER TABLE platform.jobs RESET (autovacuum_vacuum_scale_factor);
