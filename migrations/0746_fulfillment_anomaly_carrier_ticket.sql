-- Vận đơn cần xem loại carrier_ticket (Task 620, SPX webhook 4.5 Ticket): hãng báo phiếu đang xem xét (created,
-- reviewing, trạng thái lạ) thì mở việc Cần xem để nhân viên liên hệ hãng; không tự đổi trạng thái vận đơn.
-- Pha mở rộng: chỉ nới CHECK kind (giữ đủ mười hai giá trị của 0312, thêm một). Không khóa bảng lâu: CHECK mới rộng hơn cũ.

-- +goose Up
ALTER TABLE fulfillment.shipment_anomalies
    DROP CONSTRAINT shipment_anomalies_kind_check,
    ADD CONSTRAINT shipment_anomalies_kind_check CHECK (kind IN ('in_doubt_create', 'in_doubt_cancel', 'manual_cancel',
        'invalid_edge', 'unmapped_status', 'tracking_conflict', 'cancel_conflict', 'partial_reported', 'lost_or_damaged',
        'missing_items', 'not_current_moved', 'stock_short', 'carrier_ticket'));
