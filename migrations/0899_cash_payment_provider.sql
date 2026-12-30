-- Tài khoản ngân hàng nhận tiền nối qua nhà cung cấp (TT-3, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md). Pha mở
-- rộng: thêm một bảng và một loại tuyến.
-- - cash.payment_provider_accounts: đợt này mỗi shop một tài khoản mỗi nhà cung cấp. Khóa API, khóa webhook chỉ nằm ở
--   *_enc (fieldcrypt, AAD gắn tenant, bảng, cột, mã dòng); khóa và số tài khoản không vào log, audit.
-- - route_key: đoạn cuối của /hooks/sepay/<route_key>, đăng ký ở platform.tenant_routes loại payment_account.
-- - last_check_*, last_webhook_at: TT-6, TT-5 ghi. Thứ tự khóa: ADR-46 nhóm 9.

-- +goose Up
CREATE TABLE cash.payment_provider_accounts (
    id                uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id         uuid NOT NULL REFERENCES platform.tenants (id),
    provider          text NOT NULL CHECK (provider IN ('sepay')),
    bank_bin          text NOT NULL CHECK (bank_bin ~ '^[0-9]{6}$'),
    bank_name         text NOT NULL CHECK (char_length(bank_name) BETWEEN 1 AND 120),
    account_number    text NOT NULL CHECK (account_number ~ '^[0-9]{6,19}$'),
    account_name      text NOT NULL CHECK (char_length(account_name) BETWEEN 1 AND 120),
    api_key_enc       bytea,
    api_key_kid       text,
    webhook_key_enc   bytea,
    webhook_key_kid   text,
    route_key         text NOT NULL CHECK (route_key ~ '^[A-Za-z0-9]{32}$'),
    status            text NOT NULL CHECK (status IN ('active', 'paused')),
    last_check_at     timestamptz,
    last_check_result text,
    last_webhook_at   timestamptz,
    version           bigint NOT NULL DEFAULT 1,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, provider),
    UNIQUE (route_key),
    CONSTRAINT payment_provider_accounts_api_key_check CHECK ((api_key_enc IS NULL) = (api_key_kid IS NULL)),
    CONSTRAINT payment_provider_accounts_webhook_key_check CHECK ((webhook_key_enc IS NULL) = (webhook_key_kid IS NULL))
);
SELECT platform.enable_tenant_rls('cash.payment_provider_accounts');
GRANT SELECT, INSERT, UPDATE ON cash.payment_provider_accounts TO crm_app;

-- Bản 0837 thêm loại payment_account; phần còn lại giữ nguyên từng dòng.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION platform.put_tenant_route(p_kind text, p_key text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
    tid   uuid := NULLIF(pg_catalog.current_setting('app.tenant_id', true), '')::uuid;
    owner uuid;
BEGIN
    IF tid IS NULL THEN
        RAISE EXCEPTION 'put_tenant_route: thiếu ngữ cảnh tenant' USING ERRCODE = '42501';
    END IF;
    IF p_kind IS NULL OR p_kind NOT IN ('carrier_account', 'fb_page', 'fakechat_page', 'service_key', 'zalo_oa', 'pancake_page', 'staff_username', 'payment_account') THEN
        RAISE EXCEPTION 'put_tenant_route: loại tuyến không được phép' USING ERRCODE = '22023';
    END IF;
    IF p_key IS NULL OR pg_catalog.btrim(p_key) = '' THEN
        RAISE EXCEPTION 'put_tenant_route: khóa rỗng' USING ERRCODE = '22023';
    END IF;
    INSERT INTO platform.tenant_routes (kind, external_key, tenant_id)
    VALUES (p_kind, p_key, tid)
    ON CONFLICT (kind, external_key) DO NOTHING;
    IF NOT FOUND THEN
        SELECT r.tenant_id INTO owner FROM platform.tenant_routes AS r
        WHERE r.kind = p_kind AND r.external_key = p_key;
        IF owner IS DISTINCT FROM tid THEN
            RAISE EXCEPTION 'put_tenant_route: khóa đã thuộc tenant khác' USING ERRCODE = '23505';
        END IF;
    END IF;
END
$fn$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION platform.put_tenant_route(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.put_tenant_route(text, text) TO crm_app;
