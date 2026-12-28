-- SP-6 (docs/plan/san-pham.md việc 13): bỏ lý do no_tag khỏi điều kiện lên kệ. Shop không dùng nhãn thì mọi sản phẩm đều
-- bị chặn. Còn lại giữ nguyên như 0703: cột, thứ tự lý do, quyền đọc của crm_app (CREATE OR REPLACE giữ GRANT).

-- +goose Up
CREATE OR REPLACE VIEW catalog.product_readiness_v WITH (security_invoker = true) AS
SELECT p.id AS product_id, p.status, cardinality(r.reasons) = 0 AS ready, r.reasons
FROM catalog.products AS p
CROSS JOIN LATERAL (
    SELECT array_remove(ARRAY[
        CASE WHEN NOT EXISTS (
            SELECT 1 FROM catalog.variants AS v
            WHERE v.tenant_id = p.tenant_id AND v.seller_id = p.seller_id AND v.product_id = p.id AND v.status = 'active'
        ) THEN 'no_variant' END,
        CASE WHEN EXISTS (
            SELECT 1 FROM catalog.variants AS v
            WHERE v.tenant_id = p.tenant_id AND v.seller_id = p.seller_id AND v.product_id = p.id AND v.status = 'active'
              AND v.price <= 0
        ) THEN 'no_price' END,
        CASE
            WHEN NOT EXISTS (
                SELECT 1 FROM catalog.product_images AS i
                WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id AND i.deleted_at IS NULL
            ) THEN 'no_image'
            WHEN NOT EXISTS (
                SELECT 1 FROM catalog.product_images AS i
                JOIN platform.files AS f ON f.tenant_id = i.tenant_id AND f.id = i.file_id
                WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id AND i.deleted_at IS NULL
                  AND f.status = 'ready' AND f.deleted_at IS NULL
            ) THEN 'image_processing'
        END,
        CASE WHEN p.category_id IS NULL THEN 'no_category' END
    ]::text[], NULL)
    || coalesce((
        SELECT array_agg('missing_attr:' || a.code ORDER BY a.position, a.code)
        FROM catalog.attributes AS a
        WHERE a.tenant_id = p.tenant_id AND a.required_for_shelf
          AND NOT EXISTS (
              SELECT 1 FROM catalog.product_attribute_values AS pav
              JOIN catalog.attribute_values AS av ON av.tenant_id = pav.tenant_id AND av.id = pav.attribute_value_id
              WHERE pav.tenant_id = p.tenant_id AND pav.product_id = p.id AND av.attribute_id = a.id
          )
    ), '{}'::text[]) AS reasons
) AS r
WHERE p.status IN ('draft', 'active') AND p.deleted_at IS NULL;
