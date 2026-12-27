-- Quyền ghi ba cột mã chia của 0853: crm_app chỉ được UPDATE từng cột của fulfillment.shipments (0118), 0853 thiếu dòng
-- này. Chủ dữ liệu: module fulfillment. Khóa: không đổi thứ tự ở ADR-46.

-- +goose Up
GRANT UPDATE (sort_code, zone_code, return_sort_code) ON fulfillment.shipments TO crm_app;
