-- Quyền ghi cột no_ads cho crm_app: 0872 thêm cột mà customer.customers chỉ cho ghi theo từng cột (như 0403, 0809).
-- Pha mở rộng: chỉ thêm GRANT.

-- +goose Up
GRANT UPDATE (no_ads) ON customer.customers TO crm_app;
