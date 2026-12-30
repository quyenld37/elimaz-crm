-- Tích điểm TD-3 (docs/plan/ky-thuat/tich-diem-may-chu.md): số dư điểm mỗi hồ sơ khách và sổ điểm chỉ ghi thêm.
-- Pha mở rộng: chỉ CREATE, GRANT.
-- - Điểm của một khách là tổng số dư các hồ sơ cùng gốc: gộp, bỏ gộp khách không dời dòng nào.
-- - Số dư đổi thật của một dòng sổ là points + shortfall; points là phần định ghi, shortfall là phần trừ không thực hiện
--   được vì khách hết điểm.
-- - Sổ xếp theo id (uuidv7, giờ ghi thật). created_at cũng là giờ ghi thật (clock_timestamp), không phải giờ mở
--   transaction: transaction chờ khóa khách rồi mới ghi thì đứng sau, số dư chạy của sổ đúng thứ tự.
-- - Thứ tự khóa: cuối nhóm 10 ADR-46 (point_accounts → point_entries).

-- +goose Up
CREATE TABLE promotion.point_accounts (
    tenant_id   uuid NOT NULL REFERENCES platform.tenants (id),
    customer_id uuid NOT NULL,
    balance     int NOT NULL DEFAULT 0 CHECK (balance >= 0),
    updated_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (tenant_id, customer_id),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customer.customers (tenant_id, id)
);
SELECT platform.enable_tenant_rls('promotion.point_accounts');

CREATE TABLE promotion.point_entries (
    id             uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id      uuid NOT NULL REFERENCES platform.tenants (id),
    customer_id    uuid NOT NULL,
    order_id       uuid,
    kind           text NOT NULL CHECK (kind IN ('earn', 'earn_reversal', 'redeem', 'redeem_release', 'adjust')),
    points         int NOT NULL CHECK (points <> 0),
    shortfall      int NOT NULL DEFAULT 0 CHECK (shortfall >= 0),
    -- Tỷ lệ và hệ số lúc cộng, chụp ở dòng earn đầu tiên của đơn.
    earn_unit      bigint CHECK (earn_unit > 0),
    multiplier_pct int CHECK (multiplier_pct > 0),
    -- Lý do người tặng, trừ gõ (chữ tự do: không vào log).
    reason         text CHECK (length(btrim(reason)) > 0 AND char_length(reason) <= 200),
    actor_id       uuid,
    created_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (tenant_id, id),
    CONSTRAINT point_entries_shortfall_range_check CHECK (shortfall = 0 OR shortfall <= -points),
    CONSTRAINT point_entries_adjust_check CHECK (kind <> 'adjust' OR (reason IS NOT NULL AND actor_id IS NOT NULL)),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customer.customers (tenant_id, id),
    FOREIGN KEY (tenant_id, order_id) REFERENCES ord.orders (tenant_id, id),
    FOREIGN KEY (tenant_id, actor_id) REFERENCES identity.users (tenant_id, id)
);
SELECT platform.enable_tenant_rls('promotion.point_entries');
CREATE INDEX point_entries_customer ON promotion.point_entries (tenant_id, customer_id, id);
CREATE INDEX point_entries_order ON promotion.point_entries (tenant_id, order_id) WHERE order_id IS NOT NULL;

-- Sổ chỉ ghi thêm: trigger theo câu lệnh chặn mọi role, kể cả chủ bảng (như inventory.stock_ledger, 0115).
-- +goose StatementBegin
CREATE FUNCTION promotion.point_entries_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
    RAISE EXCEPTION 'point_entries is append-only (% bị chặn)', TG_OP
        USING ERRCODE = 'insufficient_privilege';
END
$fn$;
-- +goose StatementEnd

CREATE TRIGGER point_entries_append_only
    BEFORE UPDATE OR DELETE OR TRUNCATE ON promotion.point_entries
    FOR EACH STATEMENT EXECUTE FUNCTION promotion.point_entries_append_only();

GRANT SELECT, INSERT ON promotion.point_accounts, promotion.point_entries TO crm_app;
GRANT UPDATE (balance, updated_at) ON promotion.point_accounts TO crm_app;
