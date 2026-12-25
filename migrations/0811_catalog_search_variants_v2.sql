-- Ô tìm của phiếu nhập, xuất bỏ hàng không còn bán (plan docs/plan/ky-thuat/kho-hang-may-chu.md, KHO-1). Hàm mới
-- catalog.search_variants_v2: thân như catalog.search_variants (0806), thêm tham số active_only và cột product_status.
-- active_only: bỏ mẫu Ngừng bán, Hết hàng và biến thể Ngừng bán, TRỪ khi chữ tìm khớp đúng cả SKU (nhóm SKU) hay mã
-- vạch (nhóm barcode), để màn báo được vì sao không nhập được. Lọc trong từng nhóm khớp, TRƯỚC khi cắt lim: lọc ngoài
-- hàm thì hàng Ngừng bán chiếm hết chỗ, che mất hàng đang bán. Pha mở rộng: hàm cũ giữ nguyên (bản cũ và danh sách tồn
-- còn gọi).
--
-- Hàm SECURITY DEFINER chạy bằng crm_search (BYPASSRLS): MỌI câu đọc bảng, kể cả câu con LATERAL, tự lọc tenant_id theo
-- app.tenant_id (ngoài ngữ cảnh: NULL, 0 dòng) và seller_id theo p_seller (ADR-29).

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION catalog.search_variants_v2(p_seller uuid, q text, raw text, lim int, active_only boolean)
RETURNS TABLE (
    variant_id uuid, product_id uuid, sku text, barcode text, product_code text, product_name text, color text,
    size text, price bigint, sellable boolean, product_status text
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
            AND (NOT active_only OR v.sku = upper(q) OR (p.status IN ('draft', 'active') AND v.status = 'active'))
        ORDER BY v.sku USING ~<~
        LIMIT least(greatest(lim, 0), 100))
        UNION ALL
        (SELECT pv.id, 2
        FROM catalog.products AS p
        CROSS JOIN LATERAL (
            SELECT v.id, v.sku
            FROM catalog.variants AS v
            WHERE v.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND v.seller_id = p_seller
                AND v.product_id = p.id AND (NOT active_only OR v.status = 'active')
            ORDER BY v.sku
            LIMIT least(greatest(lim, 0), 100)
        ) AS pv
        WHERE p.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND p.seller_id = p_seller
            AND p.code ~>=~ upper(q) AND p.code ~<~ (upper(q) || chr(1114111)) AND p.deleted_at IS NULL
            AND (NOT active_only OR p.status IN ('draft', 'active'))
        ORDER BY p.code USING ~<~, pv.sku
        LIMIT least(greatest(lim, 0), 100))
        UNION ALL
        (SELECT pv.id, 3
        FROM (
            SELECT p.id, length(p.name_search) AS len, p.code
            FROM catalog.products AS p
            WHERE p.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND p.seller_id = p_seller
                AND p.name_search LIKE '%' || replace(replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_'), ' ', '%') || '%'
                AND p.deleted_at IS NULL AND (NOT active_only OR p.status IN ('draft', 'active'))
            ORDER BY length(p.name_search), p.code
        ) AS p
        CROSS JOIN LATERAL (
            SELECT v.id, v.sku
            FROM catalog.variants AS v
            WHERE v.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND v.seller_id = p_seller
                AND v.product_id = p.id AND (NOT active_only OR v.status = 'active')
            ORDER BY v.sku
            LIMIT least(greatest(lim, 0), 100)
        ) AS pv
        ORDER BY p.len, p.code, pv.sku
        LIMIT least(greatest(lim, 0), 100))
    )
    SELECT v.id, v.product_id, v.sku, v.barcode, p.code, p.name, v.color, v.size, v.price,
           (p.status IN ('draft', 'active') AND v.status = 'active'), p.status
    FROM (SELECT hits.id, min(hits.rank) AS rank FROM hits GROUP BY hits.id) AS h
    JOIN catalog.variants AS v ON v.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND v.seller_id = p_seller AND v.id = h.id
    JOIN catalog.products AS p ON p.tenant_id = v.tenant_id AND p.seller_id = v.seller_id AND p.id = v.product_id
    WHERE q <> '' AND p.deleted_at IS NULL
    ORDER BY h.rank, v.sku
    LIMIT least(greatest(lim, 0), 100)
$fn$;
-- +goose StatementEnd

-- Chủ, quyền như hai hàm tìm của 0123.
GRANT CREATE ON SCHEMA catalog TO crm_search;
ALTER FUNCTION catalog.search_variants_v2(uuid, text, text, int, boolean) OWNER TO crm_search;
REVOKE CREATE ON SCHEMA catalog FROM crm_search;
REVOKE EXECUTE ON FUNCTION catalog.search_variants_v2(uuid, text, text, int, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION catalog.search_variants_v2(uuid, text, text, int, boolean) TO crm_app;
