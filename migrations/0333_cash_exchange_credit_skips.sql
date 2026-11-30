-- Dấu "gửi không cấn trừ có chủ ý" của đơn đổi (Task 614, việc sau Task 524; chủ dữ liệu: module cash). Nhân viên gửi
-- hãng đơn đổi còn phải cấn trừ với skipExchangeCredit (khách trả đủ COD, phần món trả thành nghĩa vụ hoàn exchange
-- khi kho nhận): createShipment ghi một dòng gắn đúng vận đơn trong cùng transaction với vận đơn. Consumer cash_refunds
-- tới sau thấy vận đơn hiện hành của đơn có dấu thì xong êm (không dead, không cảnh báo); vận đơn không dấu vẫn báo động
-- như cũ. Chỉ ghi thêm: crm_app SELECT, INSERT.
-- Thứ tự khóa (ADR-46 nhóm 7): chèn và đọc dưới khóa dòng đơn thay thế đã giữ; không thêm thứ tự khóa mới.
-- Pha mở rộng: thêm bảng, quyền.

-- +goose Up
CREATE TABLE cash.exchange_credit_skips (
    tenant_id   uuid NOT NULL REFERENCES platform.tenants (id),
    shipment_id uuid NOT NULL,
    order_id    uuid NOT NULL,
    return_id   uuid NOT NULL,
    actor_id    uuid NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, shipment_id),
    FOREIGN KEY (tenant_id, shipment_id) REFERENCES fulfillment.shipments (tenant_id, id),
    FOREIGN KEY (tenant_id, order_id) REFERENCES ord.orders (tenant_id, id),
    FOREIGN KEY (tenant_id, return_id) REFERENCES ord.returns (tenant_id, id)
);
SELECT platform.enable_tenant_rls('cash.exchange_credit_skips');
GRANT SELECT, INSERT ON cash.exchange_credit_skips TO crm_app;
