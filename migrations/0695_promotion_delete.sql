-- Task 637 (UI ux-2911 SV-C): xóa đợt flash sale nháp và mã giảm giá chưa ai dùng. Mã lệnh kiểm trạng thái, lượt dùng
-- trước khi xóa; quyền chỉ mở cho hai bảng này, chưa mở cho bảng lượt dùng.

-- +goose Up
GRANT DELETE ON promotion.flash_sales TO crm_app;
GRANT DELETE ON promotion.coupons TO crm_app;
