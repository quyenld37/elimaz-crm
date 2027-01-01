-- Hành trình đơn ghi tên kho của hãng như Nhanh (chủ shop chốt 01/01/2027): "Đơn hàng đã đến kho HN2 SOC". station chỉ là
-- tên kho tách từ câu của hãng (adapter), không lưu cả câu vì câu có thể có tên, SĐT, địa chỉ. heading: true là đang được
-- chuyển tới kho đó, false là đã đến. Sự kiện cũ không có tên kho (NULL).

-- +goose Up
ALTER TABLE fulfillment.shipment_events
    ADD COLUMN station text CHECK (char_length(station) BETWEEN 1 AND 80),
    ADD COLUMN heading boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE fulfillment.shipment_events
    DROP COLUMN station,
    DROP COLUMN heading;
