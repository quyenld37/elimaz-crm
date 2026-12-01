-- Khách hủy khi hàng đang đi với hãng không có API hoàn (Task 630, SPX: shop nhắn nhóm chung với hãng, chủ shop 01/12).
-- Chủ dữ liệu: module fulfillment.
-- return_request thêm: to_message (chờ hoàn — nhân viên phải nhắn nhóm hãng), messaged (đã nhắn: người, lúc).
-- return_reason: lý do khách hủy để chép vào tin nhắn (không dữ liệu cá nhân bắt buộc; tối đa 200 ký tự).
-- Cần xem thêm hai loại: return_message (nhắc nhắn nhóm hãng), delivered_after_return (hãng vẫn giao sau khi đã yêu
-- cầu hoàn).
-- Pha mở rộng: chỉ thêm cột NULL, nới hai CHECK (giữ đủ giá trị cũ của 0747, thêm mới). CHECK mới rộng hơn cũ.

-- +goose Up
ALTER TABLE fulfillment.shipments
    DROP CONSTRAINT shipments_return_request_check,
    ADD CONSTRAINT shipments_return_request_check
        CHECK (return_request IN ('pending', 'accepted', 'failed', 'to_message', 'messaged')),
    ADD COLUMN return_reason text CHECK (char_length(return_reason) BETWEEN 1 AND 200),
    ADD COLUMN return_messaged_by uuid,
    ADD COLUMN return_messaged_at timestamptz;

GRANT UPDATE (return_reason, return_messaged_by, return_messaged_at) ON fulfillment.shipments TO crm_app;

ALTER TABLE fulfillment.shipment_anomalies
    DROP CONSTRAINT shipment_anomalies_kind_check,
    ADD CONSTRAINT shipment_anomalies_kind_check CHECK (kind IN ('in_doubt_create', 'in_doubt_cancel', 'manual_cancel',
        'invalid_edge', 'unmapped_status', 'tracking_conflict', 'cancel_conflict', 'partial_reported', 'lost_or_damaged',
        'missing_items', 'not_current_moved', 'stock_short', 'carrier_ticket', 'return_request_failed',
        'return_message', 'delivered_after_return'));
