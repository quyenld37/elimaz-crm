-- SPX (plan don-hang-may-chu, PR 11): mã chia hãng in trên phiếu gửi và lựa chọn gửi hãng đã nhập ở đơn. Chủ dữ liệu:
-- module fulfillment. Khóa: ADR-46 nhóm 8 (order_shipping_drafts chỉ ghi khi đang khóa hay vừa chèn đơn của nó).
-- Mã chia rỗng: hãng chưa cho hoặc không có. order_shipping_drafts: một dòng một đơn, NULL là không nhập (dùng mặc định);
-- carrier_account_id, service chỉ là dòng giá đã chọn, tài khoản không còn thì màn tự chọn dòng khác nên không khóa ngoại.
-- Pha mở rộng: chỉ thêm cột có mặc định và bảng mới.

-- +goose Up
ALTER TABLE fulfillment.shipments
    ADD COLUMN sort_code        text NOT NULL DEFAULT '' CHECK (char_length(sort_code) <= 64),
    ADD COLUMN zone_code        text NOT NULL DEFAULT '' CHECK (char_length(zone_code) <= 64),
    ADD COLUMN return_sort_code text NOT NULL DEFAULT '' CHECK (char_length(return_sort_code) <= 64);

CREATE TABLE fulfillment.order_shipping_drafts (
    id                 uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id          uuid NOT NULL REFERENCES platform.tenants (id),
    order_id           uuid NOT NULL,
    carrier_account_id uuid,
    service            text NOT NULL DEFAULT '' CHECK (char_length(service) <= 64),
    weight_grams       integer CHECK (weight_grams BETWEEN 1 AND 1000000),
    length_cm          integer CHECK (length_cm BETWEEN 1 AND 1000),
    width_cm           integer CHECK (width_cm BETWEEN 1 AND 1000),
    height_cm          integer CHECK (height_cm BETWEEN 1 AND 1000),
    declared_value     bigint CHECK (declared_value BETWEEN 0 AND 9007199254740991),
    fee_on_refuse      bigint CHECK (fee_on_refuse BETWEEN 0 AND 9007199254740991),
    partial_delivery   boolean NOT NULL,
    updated_at         timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, order_id),
    FOREIGN KEY (tenant_id, order_id) REFERENCES ord.orders (tenant_id, id)
);
SELECT platform.enable_tenant_rls('fulfillment.order_shipping_drafts');

GRANT SELECT, INSERT, UPDATE ON fulfillment.order_shipping_drafts TO crm_app;
