-- Tên xuất hóa đơn và ghép sản phẩm (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-2). Pha mở rộng: thêm hai bảng.
-- - invoice.names: tên sản phẩm in trên hóa đơn. name_fold là tên viết thường, gộp khoảng trắng, giữ dấu
--   (invoice.foldName): hai tên chỉ khác hoa thường hay khoảng trắng là trùng, khác dấu là hai tên. Tắt tên
--   (active = false) thì gỡ mọi ghép của tên đó trong cùng transaction.
-- - invoice.variant_names: mỗi sản phẩm (màu, size) ghép tối đa một tên. variant_id là mã biến thể của catalog, không
--   có khóa ngoại sang schema khác: danh sách đọc từ catalog.variants_v nên dòng ghép của biến thể đã mất không hiện.
-- - Thứ tự khóa: ADR-46 nhóm 12e, invoice.names trước invoice.variant_names.

-- +goose Up
CREATE TABLE invoice.names (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id  uuid NOT NULL REFERENCES platform.tenants (id),
    name       text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
    name_fold  text NOT NULL CHECK (name_fold <> ''),
    active     boolean NOT NULL DEFAULT true,
    version    bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, name_fold)
);
SELECT platform.enable_tenant_rls('invoice.names');
GRANT SELECT, INSERT, UPDATE ON invoice.names TO crm_app;

CREATE TABLE invoice.variant_names (
    tenant_id  uuid NOT NULL REFERENCES platform.tenants (id),
    variant_id uuid NOT NULL,
    name_id    uuid NOT NULL,
    matched_at timestamptz NOT NULL DEFAULT now(),
    matched_by uuid,
    PRIMARY KEY (tenant_id, variant_id),
    FOREIGN KEY (tenant_id, name_id) REFERENCES invoice.names (tenant_id, id)
);
CREATE INDEX variant_names_name ON invoice.variant_names (tenant_id, name_id);
SELECT platform.enable_tenant_rls('invoice.variant_names');
GRANT SELECT, INSERT, UPDATE, DELETE ON invoice.variant_names TO crm_app;
