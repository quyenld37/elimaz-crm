-- Lượt thanh toán chuyển khoản (TT-4, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md). Pha mở rộng: thêm một bảng.
-- - cash.payment_attempts: mỗi lượt một mã chuyển khoản, một số tiền, một hạn; mỗi đơn tối đa một lượt đang chờ. Đổi số
--   còn phải thu thì lượt cũ cancelled, lượt mới giữ hạn cũ.
-- - transfer_code: ELZ + 8 ký tự, không có 0 O 1 I. link_token_sha256: chỉ lượt của link trên đơn (TT-8 ghi).
-- - Thứ tự khóa: đơn (ADR-46 nhóm 7) trước, lượt (nhóm 9) sau.

-- +goose Up
CREATE TABLE cash.payment_attempts (
    id                uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id         uuid NOT NULL REFERENCES platform.tenants (id),
    order_id          uuid NOT NULL,
    account_id        uuid NOT NULL,
    origin            text NOT NULL CHECK (origin IN ('web_checkout', 'order_link')),
    amount            bigint NOT NULL CHECK (amount > 0),
    transfer_code     text NOT NULL CHECK (transfer_code ~ '^ELZ[2-9A-HJ-NP-Z]{8}$'),
    link_token_sha256 bytea,
    status            text NOT NULL CHECK (status IN ('pending', 'paid', 'expired', 'cancelled')),
    expires_at        timestamptz NOT NULL,
    paid_at           timestamptz,
    closed_at         timestamptz,
    created_by        uuid,
    created_at        timestamptz NOT NULL,
    version           bigint NOT NULL DEFAULT 1,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, transfer_code),
    FOREIGN KEY (tenant_id, order_id) REFERENCES ord.orders (tenant_id, id),
    FOREIGN KEY (tenant_id, account_id) REFERENCES cash.payment_provider_accounts (tenant_id, id),
    CONSTRAINT payment_attempts_link_token_check CHECK (link_token_sha256 IS NULL OR origin = 'order_link')
);
CREATE UNIQUE INDEX payment_attempts_one_pending ON cash.payment_attempts (tenant_id, order_id) WHERE status = 'pending';
CREATE INDEX payment_attempts_order ON cash.payment_attempts (tenant_id, order_id, id DESC);
CREATE INDEX payment_attempts_due ON cash.payment_attempts (tenant_id, expires_at) WHERE status = 'pending';
CREATE INDEX payment_attempts_account ON cash.payment_attempts (tenant_id, account_id);
SELECT platform.enable_tenant_rls('cash.payment_attempts');
GRANT SELECT, INSERT, UPDATE ON cash.payment_attempts TO crm_app;
