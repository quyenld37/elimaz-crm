-- Màu sắc và Kích thước là hai thuộc tính mã color, size: form sản phẩm chọn màu, size từ đây (docs/plan/san-pham.md).
-- Shop đang chạy chưa có hai dòng này nên không thêm được sản phẩm. Tạo dòng còn thiếu và điền các màu, size đang có ở
-- variants. Tên khác nhau ở hoa thường, khoảng trắng, dạng Unicode là một (sameValueName): giữ cách viết nhiều biến thể
-- dùng nhất. Không đụng variants. Shop mới: catalog.EnsureOptionAttributes.
-- RLS ép cả chủ bảng nên điền từng tenant như 0832. Chạy lại không đổi.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);

        INSERT INTO catalog.attributes (tenant_id, code, name, position)
        VALUES (t, 'color', 'Màu sắc', 0), (t, 'size', 'Kích thước', 0)
        ON CONFLICT (tenant_id, code) DO NOTHING;

        INSERT INTO catalog.attribute_values (tenant_id, attribute_id, value, position)
        SELECT t, a.id, w.value,
               CASE WHEN a.code = 'size' THEN coalesce(
                   array_position(ARRAY['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL'],
                                  upper(w.value)), 100) ELSE 0 END
        FROM (
            SELECT DISTINCT ON (u.code, u.same) u.code, u.same, u.value
            FROM (
                SELECT o.code, o.value, lower(o.value) AS same, count(*) AS used
                FROM catalog.variants AS v
                CROSS JOIN LATERAL (VALUES
                    ('color', btrim(regexp_replace(normalize(v.color, NFC), '\s+', ' ', 'g'))),
                    ('size', btrim(regexp_replace(normalize(v.size, NFC), '\s+', ' ', 'g')))
                ) AS o (code, value)
                WHERE v.tenant_id = t AND o.value <> '' AND o.value !~ '[;[:cntrl:]]'
                GROUP BY o.code, o.value
            ) AS u
            ORDER BY u.code, u.same, u.used DESC, u.value COLLATE "C"
        ) AS w
        JOIN catalog.attributes AS a ON a.tenant_id = t AND a.code = w.code
        WHERE NOT EXISTS (
            SELECT 1 FROM catalog.attribute_values AS x
            WHERE x.tenant_id = t AND x.attribute_id = a.id
              AND lower(btrim(regexp_replace(normalize(x.value, NFC), '\s+', ' ', 'g'))) = w.same
        )
        ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
