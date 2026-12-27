-- Đăng nhập bằng tên đăng nhập và mật khẩu (PQ-7, docs/adr/0053-dang-nhap-ten-mat-khau.md). Pha mở rộng: bốn bảng mới, cột
-- users.username cho phép trống, bỏ NOT NULL của users.email, thêm loại tuyến staff_username. Chế độ access (mặc định)
-- không đọc bảng nào ở đây. Khóa: ADR-46 nhóm 2 (users → user_credentials → user_devices → user_sessions).

-- +goose Up
-- Tên đăng nhập duy nhất trong cả hệ thống nhờ tuyến staff_username (khóa chính của platform.tenant_routes); không đổi,
-- không dùng lại nên crm_app không có UPDATE trên cột này.
ALTER TABLE identity.users
    ADD COLUMN username citext CHECK (username::text ~ '^[a-z0-9._-]{3,50}$'),
    ADD CONSTRAINT users_tenant_id_username_key UNIQUE (tenant_id, username),
    ALTER COLUMN email DROP NOT NULL,
    ADD CONSTRAINT users_email_or_username CHECK (email IS NOT NULL OR username IS NOT NULL);

-- Mật khẩu (chuỗi PHC argon2id) và bộ đếm khóa tạm dùng chung cho mọi máy lạ.
CREATE TABLE identity.user_credentials (
    tenant_id       uuid NOT NULL,
    user_id         uuid NOT NULL,
    password_hash   text NOT NULL CHECK (password_hash <> ''),
    failed_count    integer NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
    first_failed_at timestamptz,
    locked_until    timestamptz,
    -- PQ-8 chốt ai đặt và màn hiện gì; PQ-7 chưa đọc.
    must_change     boolean NOT NULL DEFAULT false,
    updated_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id),
    FOREIGN KEY (tenant_id, user_id) REFERENCES identity.users (tenant_id, id) ON DELETE CASCADE
);
SELECT platform.enable_tenant_rls('identity.user_credentials');
GRANT SELECT, INSERT, UPDATE ON identity.user_credentials TO crm_app;

-- Máy quen: một dòng cho mỗi cặp máy và người, bộ đếm riêng. code_hash là sha256 của mã trong cookie, không gồm HMAC.
CREATE TABLE identity.user_devices (
    id              uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id       uuid NOT NULL,
    user_id         uuid NOT NULL,
    code_hash       bytea NOT NULL CHECK (octet_length(code_hash) = 32),
    failed_count    integer NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
    first_failed_at timestamptz,
    locked_until    timestamptz,
    created_at      timestamptz NOT NULL,
    last_used_at    timestamptz NOT NULL,
    expires_at      timestamptz NOT NULL,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, code_hash, user_id),
    FOREIGN KEY (tenant_id, user_id) REFERENCES identity.users (tenant_id, id) ON DELETE CASCADE
);
SELECT platform.enable_tenant_rls('identity.user_devices');
CREATE INDEX user_devices_user ON identity.user_devices (tenant_id, user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.user_devices TO crm_app;

-- Phiên đăng nhập. token_hash là sha256 của cả chuỗi cookie; mã thật không lưu ở đâu.
CREATE TABLE identity.user_sessions (
    id            uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id     uuid NOT NULL,
    user_id       uuid NOT NULL,
    token_hash    bytea NOT NULL CHECK (octet_length(token_hash) = 32),
    ip            inet,
    created_at    timestamptz NOT NULL,
    last_seen_at  timestamptz NOT NULL,
    expires_at    timestamptz NOT NULL,
    revoked_at    timestamptz,
    revoke_reason text,
    CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL)),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, token_hash),
    FOREIGN KEY (tenant_id, user_id) REFERENCES identity.users (tenant_id, id) ON DELETE CASCADE
);
SELECT platform.enable_tenant_rls('identity.user_sessions');
CREATE INDEX user_sessions_user ON identity.user_sessions (tenant_id, user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.user_sessions TO crm_app;

-- Nhật ký các lần thử của người có thật, chỉ ghi thêm. Không có cột tên đăng nhập: hay có người gõ nhầm mật khẩu vào ô tên.
CREATE TABLE identity.login_attempts (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id    uuid NOT NULL,
    user_id      uuid NOT NULL,
    outcome      text NOT NULL CHECK (outcome IN ('success', 'wrong_password', 'no_password', 'user_locked')),
    known_device boolean NOT NULL,
    ip           inet,
    created_at   timestamptz NOT NULL,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, user_id) REFERENCES identity.users (tenant_id, id)
);
SELECT platform.enable_tenant_rls('identity.login_attempts');
CREATE INDEX login_attempts_user ON identity.login_attempts (tenant_id, user_id, created_at DESC);

-- +goose StatementBegin
CREATE FUNCTION identity.login_attempts_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
    RAISE EXCEPTION 'login_attempts is append-only (% bị chặn)', TG_OP
        USING ERRCODE = 'insufficient_privilege';
END
$fn$;
-- +goose StatementEnd

CREATE TRIGGER login_attempts_append_only
    BEFORE UPDATE OR DELETE OR TRUNCATE ON identity.login_attempts
    FOR EACH STATEMENT EXECUTE FUNCTION identity.login_attempts_append_only();
REVOKE ALL ON identity.login_attempts FROM PUBLIC;
GRANT SELECT, INSERT ON identity.login_attempts TO crm_app;

-- Bản 0754 thêm loại staff_username; phần còn lại giữ nguyên từng dòng.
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
    IF p_kind IS NULL OR p_kind NOT IN ('carrier_account', 'fb_page', 'fakechat_page', 'service_key', 'zalo_oa', 'pancake_page', 'staff_username') THEN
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
