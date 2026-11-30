-- Yêu cầu hoàn hàng khi khách hủy sau khi hàng đã đi (Task 622, kế hoạch M3 CS-30/11-1 mục h; SPX 1.12 operation 1) và
-- phí chiều hoàn hãng báo (SPX 2.2 return_shipping_fee). Chủ dữ liệu: module fulfillment.
-- return_request: NULL chưa yêu cầu; pending đã ghi lệnh; accepted hãng nhận (vận đơn đi tiếp theo tra trạng thái tới
-- khi hãng báo hoàn, kho nhận bằng luồng hàng hoàn có sẵn); failed hãng không nhận / chưa gửi / không rõ (việc Cần xem
-- return_request_failed, nhân viên bấm lại được).
-- Pha mở rộng: chỉ thêm cột NULL (không ghi lại bảng), nới CHECK kind của shipment_anomalies (giữ đủ mười ba giá trị
-- của 0746, thêm một).

-- +goose Up
ALTER TABLE fulfillment.shipments
    ADD COLUMN return_request text CHECK (return_request IN ('pending', 'accepted', 'failed')),
    ADD COLUMN return_requested_at timestamptz,
    ADD COLUMN return_fee_actual bigint CHECK (return_fee_actual BETWEEN 0 AND 9007199254740991);

GRANT UPDATE (return_request, return_requested_at, return_fee_actual) ON fulfillment.shipments TO crm_app;

ALTER TABLE fulfillment.shipment_anomalies
    DROP CONSTRAINT shipment_anomalies_kind_check,
    ADD CONSTRAINT shipment_anomalies_kind_check CHECK (kind IN ('in_doubt_create', 'in_doubt_cancel', 'manual_cancel',
        'invalid_edge', 'unmapped_status', 'tracking_conflict', 'cancel_conflict', 'partial_reported', 'lost_or_damaged',
        'missing_items', 'not_current_moved', 'stock_short', 'carrier_ticket', 'return_request_failed'));
