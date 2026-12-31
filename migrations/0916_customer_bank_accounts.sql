-- Tài khoản ngân hàng nhận tiền hoàn của khách (chủ shop duyệt 01/01/2027). Pha mở rộng: một bảng mới, năm cột rỗng được.
-- - customer.customer_bank_accounts: mỗi lần lưu là một dòng mới gắn với hồ sơ gốc; dòng đang dùng có replaced_at NULL (mỗi
--   khách một dòng, index customer_bank_accounts_current). Sửa tài khoản = đánh dấu dòng cũ đã thay rồi chèn dòng mới, nên
--   phiếu chi đã ghi vẫn trỏ đúng tài khoản lúc chuyển. Số tài khoản mã hóa bằng fieldcrypt (AAD: bảng, cột
--   bank_account_enc, id của dòng); chỉ 4 số cuối để hiện che. saved_by là bản ghi lịch sử, không khóa ngoại sang identity.
-- - crm_app: SELECT, INSERT, và UPDATE đúng cột replaced_at. Không DELETE.
-- - cash.payments: ảnh chụp tài khoản đã chuyển của phiếu chi hoàn bằng chuyển khoản (ngân hàng, chủ tài khoản, 4 số cuối)
--   và mã dòng tài khoản bên customer (bản ghi lịch sử, không khóa ngoại sang schema khác). Ghi ngay trong câu INSERT, bảng
--   chỉ ghi thêm. Quyền SELECT, INSERT cả bảng của 0303 đã gồm cột mới. cash.payments_v không đổi.
-- - Thứ tự khóa (ADR-46): khách (nhóm 5) trước đơn (7) trước nghĩa vụ hoàn (9).

-- +goose Up
CREATE TABLE customer.customer_bank_accounts (
    id                 uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id          uuid NOT NULL REFERENCES platform.tenants (id),
    customer_id        uuid NOT NULL,
    bank_bin           text NOT NULL CHECK (bank_bin ~ '^[0-9]{6}$'),
    bank_name          text NOT NULL CHECK (length(bank_name) BETWEEN 1 AND 120),
    bank_account_enc   bytea NOT NULL,
    bank_account_kid   text NOT NULL CHECK (bank_account_kid <> ''),
    bank_account_last4 text NOT NULL CHECK (bank_account_last4 ~ '^[0-9]{4}$'),
    account_holder     text NOT NULL CHECK (length(account_holder) BETWEEN 1 AND 120),
    saved_at           timestamptz NOT NULL,
    saved_by           uuid,
    replaced_at        timestamptz,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customer.customers (tenant_id, id)
);
SELECT platform.enable_tenant_rls('customer.customer_bank_accounts');
CREATE UNIQUE INDEX customer_bank_accounts_current ON customer.customer_bank_accounts (tenant_id, customer_id)
    WHERE replaced_at IS NULL;
REVOKE ALL ON customer.customer_bank_accounts FROM PUBLIC;
GRANT SELECT, INSERT ON customer.customer_bank_accounts TO crm_app;
GRANT UPDATE (replaced_at) ON customer.customer_bank_accounts TO crm_app;

ALTER TABLE cash.payments
    ADD COLUMN refund_account_id     uuid,
    ADD COLUMN refund_bank_bin       text,
    ADD COLUMN refund_bank_name      text,
    ADD COLUMN refund_account_holder text,
    ADD COLUMN refund_account_last4  text,
    ADD CONSTRAINT payments_refund_account_check CHECK (
        (refund_account_id IS NULL AND refund_bank_bin IS NULL AND refund_bank_name IS NULL
            AND refund_account_holder IS NULL AND refund_account_last4 IS NULL)
        OR (method = 'refund' AND refund_account_id IS NOT NULL AND refund_bank_bin IS NOT NULL
            AND refund_bank_name IS NOT NULL AND refund_account_holder IS NOT NULL AND refund_account_last4 IS NOT NULL
            AND refund_bank_bin ~ '^[0-9]{6}$'
            AND length(refund_bank_name) BETWEEN 1 AND 120 AND length(refund_account_holder) BETWEEN 1 AND 120
            AND refund_account_last4 ~ '^[0-9]{4}$')) NOT VALID;
ALTER TABLE cash.payments VALIDATE CONSTRAINT payments_refund_account_check;

