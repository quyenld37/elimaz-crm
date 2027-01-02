-- Thông tin sản phẩm còn thiếu so với Nhanh (chủ shop duyệt 02/01/2027, docs/plan/san-pham.md việc 15). Pha mở rộng: thêm
-- bảng, thêm cột cho phép rỗng hay có mặc định.
-- - catalog.brands: thương hiệu dùng chung cả shop (không theo người bán, như danh mục). status hidden: ẩn khỏi ô chọn của
--   form sản phẩm, sản phẩm đang gắn vẫn giữ.
-- - catalog.products: brand_id, supplier_id (danh bạ inventory.suppliers), barcode (mã vạch của sản phẩm cha, rỗng là chưa
--   có), wholesale_price (giá sỉ, NULL là chưa có; đọc và ghi cần catalog.wholesale.read).
-- Thứ tự khóa: docs/adr/0046-thu-tu-khoa.md nhóm 4, catalog.brands trước catalog.products.

-- +goose Up
CREATE TABLE catalog.brands (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id  uuid NOT NULL REFERENCES platform.tenants (id),
    name       text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    code       text NOT NULL DEFAULT '' CHECK (char_length(code) <= 64),
    note       text NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
    position   int NOT NULL DEFAULT 0,
    status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden')),
    version    bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    CONSTRAINT brands_name_key UNIQUE (tenant_id, name)
);
SELECT platform.enable_tenant_rls('catalog.brands');
CREATE UNIQUE INDEX brands_code_key ON catalog.brands (tenant_id, code) WHERE code <> '';
GRANT SELECT, INSERT, DELETE ON catalog.brands TO crm_app;
GRANT UPDATE (name, code, note, position, status, version, updated_at) ON catalog.brands TO crm_app;

ALTER TABLE catalog.products
    ADD COLUMN brand_id uuid NULL,
    ADD COLUMN supplier_id uuid NULL,
    ADD COLUMN barcode text NOT NULL DEFAULT '' CHECK (barcode = '' OR barcode ~ '^[0-9A-Za-z-]{4,32}$'),
    ADD COLUMN wholesale_price bigint NULL CHECK (wholesale_price BETWEEN 0 AND 9007199254740991),
    ADD CONSTRAINT products_brand_fkey FOREIGN KEY (tenant_id, brand_id) REFERENCES catalog.brands (tenant_id, id),
    ADD CONSTRAINT products_supplier_fkey FOREIGN KEY (tenant_id, supplier_id)
        REFERENCES inventory.suppliers (tenant_id, id);
CREATE INDEX products_brand_idx ON catalog.products (tenant_id, brand_id) WHERE brand_id IS NOT NULL;
CREATE INDEX products_supplier_idx ON catalog.products (tenant_id, supplier_id) WHERE supplier_id IS NOT NULL;
CREATE UNIQUE INDEX products_barcode_key ON catalog.products (tenant_id, seller_id, barcode) WHERE barcode <> '';
GRANT UPDATE (brand_id, supplier_id, barcode, wholesale_price) ON catalog.products TO crm_app;
