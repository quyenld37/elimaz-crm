-- Kênh Pancake (chủ shop 15/12/2026: mọi kênh chat đi qua Pancake). Pha mở rộng, không thu hẹp gì:
-- (a) channel.channel_accounts.channel nhận thêm 'pancake' (giữ 'facebook', 'fakechat', 'zalo' của 0751).
-- (b) token_kind nhận thêm 'pancake_page' (page_access_token của Pancake; giữ 'page_user', 'system_user', 'zalo_oa' của 0752).
-- (c) platform.put_tenant_route (bản 0751) nhận thêm loại tuyến 'pancake_page': sự kiện của Pancake định tuyến tenant
--     theo mã page trên Pancake. Thân hàm giữ nguyên từng dòng của 0751 trừ danh sách loại.

-- +goose Up
ALTER TABLE channel.channel_accounts
    DROP CONSTRAINT channel_accounts_channel_check,
    ADD CONSTRAINT channel_accounts_channel_check CHECK (channel IN ('facebook', 'fakechat', 'zalo', 'pancake')),
    DROP CONSTRAINT channel_accounts_token_kind_check,
    ADD CONSTRAINT channel_accounts_token_kind_check CHECK (token_kind IN ('page_user', 'system_user', 'zalo_oa', 'pancake_page'));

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
    IF p_kind IS NULL OR p_kind NOT IN ('carrier_account', 'fb_page', 'fakechat_page', 'service_key', 'zalo_oa', 'pancake_page') THEN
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
