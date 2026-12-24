-- Bốn trạng thái bán của mẫu như Nhanh (plan docs/plan/ky-thuat/san-pham-may-chu.md, SP-1; chủ shop 24/12/2026): Mới
-- (draft), Đang bán (active), Hết hàng (out_of_stock, giá trị mới), Ngừng bán (discontinued). Pha mở rộng: chỉ nới danh
-- sách và thay view, thân hàm; không viết lại bảng.
-- - catalog.variants_v: sellable giữ đúng nghĩa cũ (website bán được: chỉ Đang bán), vì migrate chạy trước và lùi bản
--   không lùi database: bản cũ vẫn đọc cột này cho website. staff_sellable (cột mới, nối cuối) là nhân viên lên đơn được
--   (Mới, Đang bán); câu của website không được đọc staff_sellable: đọc là lộ hàng Mới. Các cột cũ giữ thứ tự, kiểu,
--   security_invoker; CREATE OR REPLACE giữ GRANT.
-- - catalog.search_variants (chỉ phục vụ nhân viên): thân như 0129, cột sellable trả về theo nghĩa của nhân viên. Chữ ký,
--   chủ (crm_search), quyền EXECUTE giữ nguyên.
-- - inventory.opening_status_v: như 0704, dòng phải đếm gồm cả mẫu Hết hàng (hàng còn trong kho vẫn phải đếm; cùng điều
--   kiện với câu CountOpeningUncounted của queries/inventory/opening.sql).
-- - Thứ tự khóa: không bảng mới (ADR-46 không đổi). DROP CONSTRAINT giữ ACCESS EXCLUSIVE trên catalog.products tới hết
--   transaction của migration (chặn cả đọc lẫn ghi, kể cả lúc VALIDATE quét bảng); bảng nhỏ nên chấp nhận.

-- +goose Up
-- contract: chỉ mở rộng danh sách (3 giá trị cũ giữ nguyên, thêm 1); bỏ ràng buộc cũ để thêm bản rộng hơn ngay dưới
ALTER TABLE catalog.products DROP CONSTRAINT products_status_check;
ALTER TABLE catalog.products
    ADD CONSTRAINT products_status_check CHECK (status IN ('draft', 'active', 'out_of_stock', 'discontinued')) NOT VALID;
ALTER TABLE catalog.products VALIDATE CONSTRAINT products_status_check;

CREATE OR REPLACE VIEW catalog.variants_v WITH (security_invoker = true) AS
SELECT v.id AS variant_id, v.seller_id, v.product_id, v.sku, v.barcode, p.code AS product_code, p.name AS product_name,
       v.color, v.color_hex, v.size, v.price, v.cost_price, v.status AS variant_status, p.status AS product_status,
       (p.status = 'active' AND v.status = 'active' AND p.deleted_at IS NULL) AS sellable, v.updated_at,
       v.weight_grams, v.position,
       (p.status IN ('draft', 'active') AND v.status = 'active' AND p.deleted_at IS NULL) AS staff_sellable
FROM catalog.variants AS v
JOIN catalog.products AS p ON p.tenant_id = v.tenant_id AND p.seller_id = v.seller_id AND p.id = v.product_id;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION catalog.search_variants(p_seller uuid, q text, raw text, lim int)
RETURNS TABLE (
    variant_id uuid, product_id uuid, sku text, barcode text, product_code text, product_name text, color text,
    size text, price bigint, sellable boolean
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
    WITH hits AS (
        (SELECT v.id, 0 AS rank
        FROM catalog.variants AS v
        WHERE v.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND v.seller_id = p_seller
            AND v.barcode = raw)
        UNION ALL
        (SELECT v.id, 1
        FROM catalog.variants AS v
        JOIN catalog.products AS p ON p.tenant_id = v.tenant_id AND p.seller_id = v.seller_id AND p.id = v.product_id
        WHERE v.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND v.seller_id = p_seller
            AND v.sku ~>=~ upper(q) AND v.sku ~<~ (upper(q) || chr(1114111)) AND p.deleted_at IS NULL
        ORDER BY v.sku USING ~<~
        LIMIT least(greatest(lim, 0), 100))
        UNION ALL
        (SELECT pv.id, 2
        FROM catalog.products AS p
        CROSS JOIN LATERAL (
            SELECT v.id, v.sku
            FROM catalog.variants AS v
            WHERE v.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND v.seller_id = p_seller
                AND v.product_id = p.id
            ORDER BY v.sku
            LIMIT least(greatest(lim, 0), 100)
        ) AS pv
        WHERE p.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND p.seller_id = p_seller
            AND p.code ~>=~ upper(q) AND p.code ~<~ (upper(q) || chr(1114111)) AND p.deleted_at IS NULL
        ORDER BY p.code USING ~<~, pv.sku
        LIMIT least(greatest(lim, 0), 100))
        UNION ALL
        (SELECT pv.id, 3
        FROM (
            SELECT p.id, length(p.name_search) AS len, p.code
            FROM catalog.products AS p
            WHERE p.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND p.seller_id = p_seller
                AND p.name_search LIKE '%' || replace(replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_'), ' ', '%') || '%'
                AND p.deleted_at IS NULL
            ORDER BY length(p.name_search), p.code
        ) AS p
        CROSS JOIN LATERAL (
            SELECT v.id, v.sku
            FROM catalog.variants AS v
            WHERE v.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND v.seller_id = p_seller
                AND v.product_id = p.id
            ORDER BY v.sku
            LIMIT least(greatest(lim, 0), 100)
        ) AS pv
        ORDER BY p.len, p.code, pv.sku
        LIMIT least(greatest(lim, 0), 100))
    )
    SELECT v.id, v.product_id, v.sku, v.barcode, p.code, p.name, v.color, v.size, v.price,
           (p.status IN ('draft', 'active') AND v.status = 'active')
    FROM (SELECT hits.id, min(hits.rank) AS rank FROM hits GROUP BY hits.id) AS h
    JOIN catalog.variants AS v ON v.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND v.seller_id = p_seller AND v.id = h.id
    JOIN catalog.products AS p ON p.tenant_id = v.tenant_id AND p.seller_id = v.seller_id AND p.id = v.product_id
    WHERE q <> '' AND p.deleted_at IS NULL
    ORDER BY h.rank, v.sku
    LIMIT least(greatest(lim, 0), 100)
$fn$;
-- +goose StatementEnd

CREATE OR REPLACE VIEW inventory.opening_status_v WITH (security_invoker = true) AS
SELECT s.warehouse_id, s.id AS stocktake_id, s.status,
       (SELECT count(*)
        FROM catalog.variants_v AS v
        JOIN catalog.products_v AS p ON p.seller_id = v.seller_id AND p.product_id = v.product_id
        WHERE v.variant_status = 'active' AND v.product_status IN ('draft', 'active', 'out_of_stock') AND p.deleted_at IS NULL)::int
           AS lines_expected,
       (SELECT count(*) FROM inventory.stocktake_lines AS l
        WHERE l.tenant_id = s.tenant_id AND l.stocktake_id = s.id)::int AS lines_counted,
       (SELECT coalesce(sum(l.counted), 0) FROM inventory.stocktake_lines AS l
        WHERE l.tenant_id = s.tenant_id AND l.stocktake_id = s.id)::bigint AS units_counted,
       s.applied_at
FROM inventory.stocktakes AS s
WHERE s.kind = 'opening';
