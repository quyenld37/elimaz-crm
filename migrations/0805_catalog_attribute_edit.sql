-- Sửa, xóa thuộc tính và giá trị (SP-4). Pha mở rộng: thêm cột version và quyền sửa, xóa; không đổi view công bố.

-- +goose Up
ALTER TABLE catalog.attributes ADD COLUMN version bigint NOT NULL DEFAULT 1;
ALTER TABLE catalog.attribute_values ADD COLUMN version bigint NOT NULL DEFAULT 1;

GRANT UPDATE (name, position, version) ON catalog.attributes TO crm_app;
GRANT UPDATE (value, position, version) ON catalog.attribute_values TO crm_app;
GRANT DELETE ON catalog.attributes, catalog.attribute_values TO crm_app;
