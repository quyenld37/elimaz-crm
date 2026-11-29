-- Thẻ "HVC hủy đơn" có số đếm (Task 594): câu đếm và danh sách vận đơn hãng đã hủy
-- (status = 'cancelled' AND cancel_kind = 'carrier_cancelled') không được Seq Scan khi bảng có hàng chục nghìn vận đơn.
-- Pha mở rộng: chỉ thêm một chỉ mục từng phần (nhỏ: chỉ vận đơn hãng hủy). Thứ tự khóa: không đổi (ADR-46).

-- +goose Up
CREATE INDEX shipments_carrier_cancelled ON fulfillment.shipments (tenant_id, seller_id, last_status_at DESC, id DESC)
    WHERE status = 'cancelled' AND cancel_kind = 'carrier_cancelled';

