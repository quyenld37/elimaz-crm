-- Giao dịch ngân hàng báo có (TT-5, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md). Pha mở rộng: thêm một bảng.
-- - cash.bank_transactions: mỗi giao dịch tiền vào một dòng, ghi trước rồi mới quyết; không khớp đơn nào vẫn có dòng.
-- - Chống ghi hai lần theo (tài khoản nhận, mã giao dịch của nhà cung cấp): mã đó không chắc duy nhất giữa hai tài khoản.
-- - content, payer_*, provider_code là dữ liệu cá nhân: không vào log, audit, view.
-- - review_reason giữ lại sau khi xử lý xong; old_code: trả đủ tiền nhưng theo mã đã bị thay hay link đã hủy.
-- - Thứ tự khóa: ADR-46 nhóm 9.

-- +goose Up
CREATE TABLE cash.bank_transactions (
    id              uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id       uuid NOT NULL REFERENCES platform.tenants (id),
    account_id      uuid NOT NULL,
    provider        text NOT NULL,
    provider_txn_id text NOT NULL,
    amount          bigint NOT NULL CHECK (amount > 0),
    occurred_at     timestamptz NOT NULL,
    content         text NOT NULL,
    payer_account   text NOT NULL DEFAULT '',
    payer_name      text NOT NULL DEFAULT '',
    bank_ref        text NOT NULL DEFAULT '',
    provider_code   text NOT NULL DEFAULT '',
    transfer_code   text,
    attempt_id      uuid,
    order_id        uuid,
    payment_id      uuid,
    state           text NOT NULL CHECK (state IN ('matched', 'review', 'resolved')),
    review_reason   text CHECK (review_reason IN ('order_cancelled', 'order_shipped', 'underpaid', 'overpaid', 'unmatched', 'old_code')),
    resolution      text CHECK (resolution IN ('attached', 'order_restored', 'refund_opened', 'refunded_manually', 'not_order_money', 'waiting_more', 'to_cod')),
    resolved_by     uuid,
    resolved_at     timestamptz,
    resolve_note    text NOT NULL DEFAULT '',
    source          text NOT NULL CHECK (source IN ('webhook', 'poll', 'pull')),
    created_at      timestamptz NOT NULL,
    version         bigint NOT NULL DEFAULT 1,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, account_id, provider_txn_id),
    FOREIGN KEY (tenant_id, account_id) REFERENCES cash.payment_provider_accounts (tenant_id, id),
    FOREIGN KEY (tenant_id, attempt_id) REFERENCES cash.payment_attempts (tenant_id, id),
    FOREIGN KEY (tenant_id, order_id) REFERENCES ord.orders (tenant_id, id),
    FOREIGN KEY (tenant_id, payment_id) REFERENCES cash.payments (tenant_id, id),
    CONSTRAINT bank_transactions_review_check CHECK (state <> 'review' OR review_reason IS NOT NULL),
    CONSTRAINT bank_transactions_resolved_check CHECK ((state = 'resolved') = (resolution IS NOT NULL)),
    CONSTRAINT bank_transactions_payment_check CHECK (payment_id IS NULL OR order_id IS NOT NULL)
);
CREATE INDEX bank_transactions_occurred ON cash.bank_transactions (tenant_id, occurred_at DESC, id DESC);
CREATE INDEX bank_transactions_review ON cash.bank_transactions (tenant_id, occurred_at DESC, id DESC) WHERE state = 'review';
CREATE INDEX bank_transactions_order ON cash.bank_transactions (tenant_id, order_id) WHERE order_id IS NOT NULL;
SELECT platform.enable_tenant_rls('cash.bank_transactions');
GRANT SELECT, INSERT, UPDATE ON cash.bank_transactions TO crm_app;
