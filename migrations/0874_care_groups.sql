-- Chăm sóc khách, đợt 2 (docs/plan/cham-soc-khach.md, việc 6, 7): Nhóm khách là nhãn có quy tắc, thêm mức giảm mặc định khi
-- tặng mã; đợt mã tặng nhóm nhớ nhóm của nó. Pha mở rộng: chỉ thêm cột có mặc định, hàm, GRANT.
-- - customer_tag_rules.care_key: nhóm kịch bản nào dùng ('vip': kịch bản VIP lâu chưa mua); mỗi tenant một nhóm mỗi khóa.
-- - coupon_batches.care_tag_id: đợt tạo bằng nút Tặng mã; tham chiếu mềm vì nhóm xóa được mà mã đã tặng vẫn còn. Mã của các
--   đợt này là "mã chăm sóc": khách còn giữ một mã chưa dùng thì lần tặng sau bỏ qua.
-- - Thứ tự khóa không đổi: customer_tag_rules (nhóm 5), coupon_batches → coupons (nhóm 10).

-- +goose Up
ALTER TABLE customer.customer_tag_rules
    ADD COLUMN gift_kind  text NOT NULL DEFAULT 'percent' CHECK (gift_kind IN ('percent', 'amount')),
    ADD COLUMN gift_value bigint NOT NULL DEFAULT 5 CHECK (gift_value > 0),
    ADD COLUMN no_gift    boolean NOT NULL DEFAULT false,
    ADD COLUMN care_key   text CHECK (care_key IN ('vip'));
CREATE UNIQUE INDEX customer_tag_rules_care_key ON customer.customer_tag_rules (tenant_id, care_key)
    WHERE care_key IS NOT NULL;
GRANT UPDATE (gift_kind, gift_value, care_key) ON customer.customer_tag_rules TO crm_app;

ALTER TABLE promotion.coupon_batches ADD COLUMN care_tag_id uuid;
CREATE INDEX coupon_batches_care ON promotion.coupon_batches (tenant_id, id) WHERE care_tag_id IS NOT NULL;
GRANT UPDATE (care_tag_id) ON promotion.coupon_batches TO crm_app;

-- Năm nhóm gợi ý, tắt sẵn để chủ shop xem lại số rồi mới bật. Nhãn trùng tên thì dùng nhãn đó; đã có quy tắc thì giữ nguyên.
-- Chạy trong ngữ cảnh tenant (app.tenant_id); seed của tenant mới gọi lại hàm này.
-- +goose StatementBegin
CREATE FUNCTION customer.seed_care_groups() RETURNS void
    LANGUAGE sql
    SET search_path = pg_catalog, pg_temp
AS $$
    INSERT INTO customer.customer_tags (tenant_id, name, color)
    SELECT current_setting('app.tenant_id')::uuid, v.name, v.color
    FROM (VALUES ('Mới', 'blue'), ('Quen', 'green'), ('VIP', 'purple'), ('Sắp mất', 'orange'), ('Hay hoàn', 'red')) AS v (name, color)
    ON CONFLICT (tenant_id, name) DO NOTHING;

    INSERT INTO customer.customer_tag_rules (tenant_id, tag_id, conditions, enabled, gift_kind, gift_value, no_gift, care_key)
    SELECT t.tenant_id, t.id, v.conditions::jsonb, false, v.gift_kind, v.gift_value, v.no_gift, v.care_key
    FROM (VALUES
        ('Mới', '[{"field":"delivered_count","op":"gte","value":1},{"field":"delivered_count","op":"lte","value":1},{"field":"days_since_last_order","op":"lte","value":30}]',
         'percent', 5::bigint, false, NULL),
        ('Quen', '[{"field":"delivered_count","op":"gte","value":2},{"field":"days_since_last_order","op":"lte","value":90}]',
         'percent', 8, false, NULL),
        ('VIP', '[{"field":"total_spent","op":"gte","value":5000000}]', 'percent', 10, false, 'vip'),
        ('Sắp mất', '[{"field":"delivered_count","op":"gte","value":2},{"field":"days_since_last_order","op":"gte","value":90}]',
         'amount', 50000, false, NULL),
        ('Hay hoàn', '[{"field":"returned_count","op":"gte","value":2}]', 'percent', 5, true, NULL)
    ) AS v (name, conditions, gift_kind, gift_value, no_gift, care_key)
    JOIN customer.customer_tags AS t ON t.name = v.name AND t.tenant_id = current_setting('app.tenant_id')::uuid
    ON CONFLICT DO NOTHING;

    -- Nhãn VIP đã có quy tắc từ trước: vẫn là nhóm của kịch bản VIP.
    UPDATE customer.customer_tag_rules AS r
    SET care_key = 'vip'
    FROM customer.customer_tags AS t
    WHERE t.tenant_id = r.tenant_id AND t.id = r.tag_id AND t.name = 'VIP'
      AND r.tenant_id = current_setting('app.tenant_id')::uuid
      AND NOT EXISTS (SELECT 1 FROM customer.customer_tag_rules AS k WHERE k.tenant_id = r.tenant_id AND k.care_key = 'vip');
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION customer.seed_care_groups() FROM PUBLIC;

-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        PERFORM customer.seed_care_groups();
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
