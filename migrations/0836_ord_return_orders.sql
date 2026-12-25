-- Đơn trả hàng và phí trả hàng (ADR-52, plan docs/plan/ky-thuat/don-hang-may-chu.md, PR 6).
--   - ord.returns.return_fee: phí trả hàng của phiếu khách trả; return_order_id: đơn trả sinh từ phiếu (mỗi đơn trả một
--     phiếu; NULL với phiếu cũ, phiếu đổi, phiếu hoàn của hãng).
--   - orders_cod_prepaid_check: đơn trả không có tiền thu hộ, cod_amount = 0; loại khác giữ công thức cũ. Nới nên mọi dòng
--     cũ vẫn đúng, bản đang chạy vẫn ghi được.
--   - ord.returns_v nối return_fee, return_order_id vào cuối. Cập nhật docs/views.md cùng commit.

-- +goose Up
ALTER TABLE ord.returns
    ADD COLUMN return_fee bigint NOT NULL DEFAULT 0
        CONSTRAINT returns_return_fee_check CHECK (return_fee BETWEEN 0 AND 9007199254740991),
    ADD COLUMN return_order_id uuid,
    ADD CONSTRAINT returns_return_order_fkey FOREIGN KEY (tenant_id, return_order_id) REFERENCES ord.orders (tenant_id, id),
    ADD CONSTRAINT returns_return_order_key UNIQUE (tenant_id, return_order_id);

-- contract: nới điều kiện cho order_type customer_return, bản cũ không tạo loại này
ALTER TABLE ord.orders DROP CONSTRAINT orders_cod_prepaid_check;
ALTER TABLE ord.orders
    ADD CONSTRAINT orders_cod_prepaid_check CHECK (
        cod_amount = CASE WHEN order_type = 'customer_return' THEN 0 ELSE GREATEST(grand_total - prepaid_total, 0) END
    ) NOT VALID;
ALTER TABLE ord.orders VALIDATE CONSTRAINT orders_cod_prepaid_check;

CREATE OR REPLACE VIEW ord.returns_v WITH (security_invoker = true) AS
SELECT id, tenant_id, code, order_id, shipment_id, kind, status, refund_amount, replacement_order_id, received_at,
       created_at, return_fee, return_order_id
FROM ord.returns;
