-- Hạng khách (plan docs/plan/ky-thuat/tich-diem-may-chu.md, TD-2). Pha mở rộng: một bảng, một cột có mặc định, khóa
-- ngoại cho level_id (cột có từ 0201, chưa ai ghi), GRANT, nối level_id vào cuối customer.customers_v.
-- - Đủ năm hạng mỗi tenant, position 1 thấp nhất; min_spent tăng dần theo position, hạng 1 luôn 0 (module kiểm khi sửa).
-- - spent_12m: tiền hàng 365 ngày gần nhất của cả nhóm hồ sơ; như các chỉ số khác, chỉ đúng ở dòng id = root_id. Khách cũ
--   chưa có số ở đây: việc nền customer.levels_nightly điền ở lượt chạy đầu.
-- - View chép nguyên 24 cột của 0872 (bản mới nhất), giữ tên, thứ tự, kiểu. CREATE OR REPLACE giữ GRANT,
--   security_invoker giữ RLS.
-- - Thứ tự khóa: customer.levels ở cuối nhóm 5 của ADR-46.
-- - Số 0877 dành cho nhánh TD-1 chưa gộp.

-- +goose Up
CREATE TABLE customer.levels (
    id             uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id      uuid NOT NULL REFERENCES platform.tenants (id),
    position       smallint NOT NULL CHECK (position BETWEEN 1 AND 5),
    name           text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 50),
    min_spent      bigint NOT NULL CHECK (min_spent >= 0),
    multiplier_pct int NOT NULL CHECK (multiplier_pct BETWEEN 100 AND 1000),
    version        bigint NOT NULL DEFAULT 1,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, position),
    CHECK (position > 1 OR min_spent = 0)
);
SELECT platform.enable_tenant_rls('customer.levels');
GRANT SELECT, INSERT ON customer.levels TO crm_app;
GRANT UPDATE (name, min_spent, multiplier_pct, version, updated_at) ON customer.levels TO crm_app;

ALTER TABLE customer.customers ADD COLUMN spent_12m bigint NOT NULL DEFAULT 0 CHECK (spent_12m >= 0);
GRANT UPDATE (spent_12m) ON customer.customers TO crm_app;
ALTER TABLE customer.customers
    ADD CONSTRAINT customers_level_fkey FOREIGN KEY (tenant_id, level_id) REFERENCES customer.levels (tenant_id, id) NOT VALID;
ALTER TABLE customer.customers VALIDATE CONSTRAINT customers_level_fkey;

CREATE OR REPLACE VIEW customer.customers_v WITH (security_invoker = true) AS
SELECT id, root_id, full_name, created_at, tenant_id, code, lifecycle, birthday, order_count, delivered_count,
       returned_count, total_spent, last_order_at, updated_at, version, do_not_contact, name_source,
       (CASE WHEN delivered_count + returned_count > 0
             THEN returned_count * 10000 / (delivered_count + returned_count) END)::int AS return_rate_bp,
       deleted_at,
       purged_at,
       first_purchase_at,
       last_purchase_at,
       name_search,
       no_ads,
       level_id
FROM customer.customers;

-- Năm hạng mặc định của tenant trong ngữ cảnh (app.tenant_id); hạng đã có thì giữ nguyên. Mức tiền là số tạm, shop sửa ở
-- màn Cấp độ khách hàng. crm_app gọi được: tenant tạo sau migration được điền ở lần ghi đầu.
-- +goose StatementBegin
CREATE FUNCTION customer.seed_levels() RETURNS void
    LANGUAGE sql
    SET search_path = pg_catalog, pg_temp
AS $$
    INSERT INTO customer.levels (tenant_id, position, name, min_spent, multiplier_pct)
    SELECT current_setting('app.tenant_id')::uuid, v.position, v.name, v.min_spent, v.multiplier_pct
    FROM (VALUES
        (1::smallint, 'Phổ thông', 0::bigint, 100),
        (2::smallint, 'Bạc', 2000000, 150),
        (3::smallint, 'Vàng', 5000000, 200),
        (4::smallint, 'Kim cương', 10000000, 250),
        (5::smallint, 'Private', 20000000, 300)
    ) AS v (position, name, min_spent, multiplier_pct)
    ON CONFLICT (tenant_id, position) DO NOTHING;
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION customer.seed_levels() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer.seed_levels() TO crm_app;

-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        PERFORM customer.seed_levels();
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
