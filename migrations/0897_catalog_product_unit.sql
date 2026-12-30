-- Đơn vị tính của sản phẩm (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-2). Pha mở rộng: thêm cột, nối cột
-- vào cuối view.
-- - catalog.products.unit: chữ in trên hóa đơn điện tử, mặc định "Chiếc" (câu 4 của docs/plan/hoa-don-dien-tu.md),
--   sửa được từng sản phẩm; rỗng là chưa có đơn vị tính (luật chặn "chưa có đơn vị tính" của hóa đơn).
-- - catalog.variants_v: nối unit vào cuối (đơn vị tính của sản phẩm chứa biến thể). Các cột cũ giữ nguyên thứ tự.

-- +goose Up
ALTER TABLE catalog.products
    ADD COLUMN unit text NOT NULL DEFAULT 'Chiếc' CHECK (char_length(unit) <= 50);
GRANT UPDATE (unit) ON catalog.products TO crm_app;

CREATE OR REPLACE VIEW catalog.variants_v WITH (security_invoker = true) AS
SELECT v.id AS variant_id, v.seller_id, v.product_id, v.sku, v.barcode, p.code AS product_code, p.name AS product_name,
       v.color, v.color_hex, v.size, v.price, v.cost_price, v.status AS variant_status, p.status AS product_status,
       (p.status = 'active' AND v.status = 'active' AND p.deleted_at IS NULL) AS sellable, v.updated_at,
       v.weight_grams, v.position,
       (p.status IN ('draft', 'active') AND v.status = 'active' AND p.deleted_at IS NULL) AS staff_sellable,
       p.unit
FROM catalog.variants AS v
JOIN catalog.products AS p ON p.tenant_id = v.tenant_id AND p.seller_id = v.seller_id AND p.id = v.product_id;
