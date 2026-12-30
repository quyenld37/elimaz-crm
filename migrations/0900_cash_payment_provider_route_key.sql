-- Sửa ràng buộc của 0899 cho đúng luật schema: mọi unique bắt đầu bằng tenant_id. route_key vẫn duy nhất giữa các tenant
-- nhờ khóa chính (kind, external_key) của platform.tenant_routes. Bảng vừa tạo ở 0899, chưa có dòng nào.

-- +goose Up
ALTER TABLE cash.payment_provider_accounts
    DROP CONSTRAINT payment_provider_accounts_route_key_key,
    ADD CONSTRAINT payment_provider_accounts_route_key_key UNIQUE (tenant_id, route_key);
