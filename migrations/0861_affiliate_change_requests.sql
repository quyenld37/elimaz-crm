-- Đề nghị và người thứ hai của CTV (docs/plan/ky-thuat/ctv-chong-gian-lan.md, PR CTV-8).
--   - change_requests: đề nghị gắn, đổi CTV của đơn hay cộng số dư; chỉ khi được duyệt mới đổi ghi nhận, sổ. Lý do, ghi chú
--     là chữ tự do, có thể có dữ liệu cá nhân: chỉ ở đây, không vào audit, log.
--   - attribution_version: version ghi nhận của đơn lúc đề nghị, 0 là đơn chưa có ghi nhận. current_affiliate_id: CTV của
--     đơn lúc đó.
--   - affiliate_payout_profiles.entered_by: nhân viên nhập hồ sơ nhận tiền; rỗng là CTV tự nhập, hay dòng có trước bản này.
-- Thứ tự khóa: docs/adr/0046-thu-tu-khoa.md nhóm 12.

-- +goose Up
CREATE TABLE affiliate.change_requests (
    id                   uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id            uuid NOT NULL REFERENCES platform.tenants (id),
    kind                 text NOT NULL CHECK (kind IN ('attribution', 'adjustment')),
    status               text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'rejected', 'cancelled')),
    affiliate_id         uuid NOT NULL,
    order_id             uuid,
    current_affiliate_id uuid,
    attribution_version  bigint CHECK (attribution_version >= 0),
    amount               bigint CHECK (amount BETWEEN 1 AND 50000000),
    reason               text NOT NULL CHECK (length(reason) BETWEEN 10 AND 500),
    requested_by         uuid NOT NULL,
    requested_at         timestamptz NOT NULL,
    decided_by           uuid,
    decided_at           timestamptz,
    decision_note        text NOT NULL DEFAULT '' CHECK (length(decision_note) <= 500),
    version              bigint NOT NULL DEFAULT 1,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id),
    FOREIGN KEY (tenant_id, current_affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id),
    CHECK ((kind = 'attribution') = (order_id IS NOT NULL)),
    CHECK ((kind = 'attribution') = (attribution_version IS NOT NULL)),
    CHECK ((kind = 'adjustment') = (amount IS NOT NULL)),
    CHECK (kind = 'attribution' OR current_affiliate_id IS NULL),
    CHECK ((status = 'open') = (decided_at IS NULL)),
    CHECK ((decided_at IS NULL) = (decided_by IS NULL))
);
SELECT platform.enable_tenant_rls('affiliate.change_requests');
CREATE UNIQUE INDEX change_requests_open_order_key ON affiliate.change_requests (tenant_id, order_id)
    WHERE status = 'open' AND order_id IS NOT NULL;
CREATE INDEX change_requests_status ON affiliate.change_requests (tenant_id, status, id);
CREATE INDEX change_requests_affiliate ON affiliate.change_requests (tenant_id, affiliate_id, id);
CREATE INDEX change_requests_order ON affiliate.change_requests (tenant_id, order_id) WHERE order_id IS NOT NULL;
GRANT SELECT, INSERT ON affiliate.change_requests TO crm_app;
GRANT UPDATE (status, decided_by, decided_at, decision_note, version) ON affiliate.change_requests TO crm_app;

ALTER TABLE affiliate.affiliate_payout_profiles ADD COLUMN entered_by uuid;
