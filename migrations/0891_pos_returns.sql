-- Phiếu trả tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-4). Pha mở rộng: một bảng, index, GRANT, hai view.
-- - pos.returns: phần tiền của một phiếu khách trả lập ở quầy: ca, thu ngân, hình thức trả tiền, số tiền trả khách. Hàng, phí nằm ở
--   ord.returns. credit_used_by là hóa đơn đã trừ tiền từ phiếu này (đổi hàng), mỗi phiếu một lần, và là cột duy nhất crm_app
--   được sửa. returned_at bằng ord.returns.created_at: danh sách phiếu trả đi theo index returns_recent.
-- - cashier_id là bản ghi lịch sử, không khóa ngoại sang identity (như pos.shifts).
-- - ord.returns_v chép nguyên cột của 0876, nối reason (chữ tự do của nhân viên, không ghi log) vào cuối.
-- - Thứ tự khóa: ADR-46 nhóm 4a, pos.shifts rồi pos.returns.

-- +goose Up
CREATE TABLE pos.returns (
    return_id      uuid PRIMARY KEY,
    tenant_id      uuid NOT NULL REFERENCES platform.tenants (id),
    shift_id       uuid NOT NULL,
    cashier_id     uuid NOT NULL,
    returned_at    timestamptz NOT NULL,
    method         text NOT NULL CHECK (method IN ('cash', 'bank_transfer')),
    refund_amount  bigint NOT NULL CHECK (refund_amount >= 0),
    credit_used_by uuid,
    UNIQUE (tenant_id, return_id),
    FOREIGN KEY (tenant_id, return_id) REFERENCES ord.returns (tenant_id, id),
    FOREIGN KEY (tenant_id, shift_id) REFERENCES pos.shifts (tenant_id, id),
    FOREIGN KEY (tenant_id, credit_used_by) REFERENCES ord.orders (tenant_id, id)
);
SELECT platform.enable_tenant_rls('pos.returns');
CREATE INDEX returns_by_shift ON pos.returns (tenant_id, shift_id);
CREATE INDEX returns_recent ON pos.returns (tenant_id, returned_at DESC, return_id DESC);
CREATE UNIQUE INDEX returns_credit_used_by ON pos.returns (tenant_id, credit_used_by) WHERE credit_used_by IS NOT NULL;
GRANT SELECT, INSERT, UPDATE (credit_used_by) ON pos.returns TO crm_app;

CREATE VIEW pos.returns_v WITH (security_invoker = true) AS
SELECT tenant_id, return_id, shift_id, cashier_id, returned_at, method, refund_amount, credit_used_by
FROM pos.returns;
GRANT SELECT ON pos.returns_v TO crm_app;

CREATE OR REPLACE VIEW ord.returns_v WITH (security_invoker = true) AS
SELECT id, tenant_id, code, order_id, shipment_id, kind, status, refund_amount, replacement_order_id, received_at,
       created_at, return_fee, return_order_id, carrier_fault, reason
FROM ord.returns;
