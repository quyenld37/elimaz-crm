-- Chỉ mục phiếu trả theo ngày tạo: cột Đơn đặt của Doanh thu và cột Doanh thu của Kênh bán trừ hàng trả theo ngày tạo phiếu
-- như Nhanh (chủ shop 28/12/2026). Không CONCURRENTLY: như 0603, CRM chưa chạy dữ liệu thật, bảng còn nhỏ.
--
-- Đường lùi: bản ứng dụng cũ không cần chỉ mục này, chạy bình thường.

-- +goose Up
CREATE INDEX IF NOT EXISTS returns_created ON ord.returns (tenant_id, created_at);
