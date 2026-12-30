-- Phiếu hoàn do lỗi hãng: hãng báo mất hay hỏng hàng (docs/plan/hang-mat-hong.md).
--   - ord.returns.carrier_fault: đơn của phiếu không tính vào số đơn hoàn của khách (customer.ComputeGroupStats).
--   - ord.returns_v nối carrier_fault vào cuối. Cập nhật docs/views.md cùng commit.

-- +goose Up
ALTER TABLE ord.returns ADD COLUMN carrier_fault boolean NOT NULL DEFAULT false;
GRANT UPDATE (carrier_fault) ON ord.returns TO crm_app;

CREATE OR REPLACE VIEW ord.returns_v WITH (security_invoker = true) AS
SELECT id, tenant_id, code, order_id, shipment_id, kind, status, refund_amount, replacement_order_id, received_at,
       created_at, return_fee, return_order_id, carrier_fault
FROM ord.returns;
