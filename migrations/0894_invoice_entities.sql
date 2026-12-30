-- Hóa đơn điện tử (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-1). Pha mở rộng: thêm schema, hai bảng, GRANT.
-- - invoice.entities: pháp nhân xuất hóa đơn kèm tài khoản hãng. Bản 1 mỗi shop một pháp nhân (UNIQUE (tenant_id));
--   nhiều pháp nhân là việc 15. Mật khẩu hãng chỉ nằm ở credential_enc (fieldcrypt, AAD gắn tenant, bảng, cột, mã dòng);
--   username và mật khẩu không vào log, audit.
-- - status: draft (chưa có mật khẩu) | checking (đang chờ lệnh kiểm) | active | auth_failed (hãng không nhận tài khoản).
--   credential_updated_at đổi mỗi lần tài khoản đổi: lệnh kiểm chỉ ghi kết quả khi mốc này chưa đổi từ lúc nó đọc.
-- - invoice.fake_documents: sổ chứng từ của hãng giả (internal/adapters/invoice/fake), để api và worker thấy chung.
--   Chỉ hãng giả ghi, chỉ khi CRM_ENV khác production và INVOICE_FAKE=1. payload là chứng từ đã gửi (không log).
-- - Thứ tự khóa: ADR-46 nhóm 12e.

-- +goose Up
CREATE SCHEMA invoice;
GRANT USAGE ON SCHEMA invoice TO crm_app;

CREATE TABLE invoice.entities (
    id                    uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id             uuid NOT NULL REFERENCES platform.tenants (id),
    kind                  text NOT NULL DEFAULT 'household' CHECK (kind = 'household'),
    name                  text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
    tax_code              text NOT NULL CHECK (tax_code ~ '^([0-9]{10}|[0-9]{13})$'),
    address               text NOT NULL CHECK (char_length(address) BETWEEN 1 AND 500),
    place                 text NOT NULL DEFAULT '' CHECK (char_length(place) <= 200),
    active                boolean NOT NULL DEFAULT true,
    provider              text NOT NULL CHECK (provider ~ '^[a-z0-9_]{1,32}$'),
    username              text NOT NULL CHECK (char_length(username) BETWEEN 1 AND 200),
    credential_enc        bytea,
    credential_key_id     text,
    credential_updated_at timestamptz,
    series                text NOT NULL CHECK (series ~ '^[A-Z0-9]{6,8}$'),
    status                text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'checking', 'active', 'auth_failed')),
    last_check_at         timestamptz,
    version               bigint NOT NULL DEFAULT 1,
    created_at            timestamptz NOT NULL DEFAULT now(),
    updated_at            timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id),
    CONSTRAINT entities_credential_check CHECK (num_nonnulls(credential_enc, credential_key_id, credential_updated_at) IN (0, 3))
);
SELECT platform.enable_tenant_rls('invoice.entities');
GRANT SELECT, INSERT, UPDATE ON invoice.entities TO crm_app;

CREATE TABLE invoice.fake_documents (
    id            uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id     uuid NOT NULL REFERENCES platform.tenants (id),
    ref           text NOT NULL CHECK (char_length(ref) BETWEEN 1 AND 64),
    kind          text NOT NULL CHECK (kind IN ('sale', 'adjust')),
    number        bigint NOT NULL CHECK (number > 0),
    tax_auth_code text,
    issued_at     timestamptz NOT NULL,
    payload       jsonb NOT NULL,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, ref),
    UNIQUE (tenant_id, number)
);
SELECT platform.enable_tenant_rls('invoice.fake_documents');
GRANT SELECT, INSERT ON invoice.fake_documents TO crm_app;
GRANT UPDATE (tax_auth_code) ON invoice.fake_documents TO crm_app;
