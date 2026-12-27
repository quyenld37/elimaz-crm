-- crm_app sửa customer_addresses theo quyền từng cột (0201): thêm cột xã cũ của 0844.

-- +goose Up

GRANT UPDATE (old_ward_code) ON customer.customer_addresses TO crm_app;
