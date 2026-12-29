-- Vận đơn cần xem (kế hoạch M3, Task M3-08). Chạy trong tenancy.WithTenant, sau khi đã khóa vận đơn.

-- name: OpenShipmentAnomaly :execrows
-- Mở bất thường loại kind cho vận đơn; đã có bất thường mở cùng loại → 0 dòng, không lỗi. detail chỉ mang mã, trạng
-- thái, số tiền.
INSERT INTO fulfillment.shipment_anomalies (tenant_id, shipment_id, kind, detail)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @shipment_id, @kind, @detail)
ON CONFLICT (tenant_id, shipment_id, kind) WHERE status = 'open' DO NOTHING;

-- name: ResolveUnmappedAnomaly :execrows
-- Đóng việc unmapped_status còn mở của vận đơn khi hãng đã báo mã CRM hiểu xảy ra lúc event_at, rồi tính lại needs_review
-- theo việc còn mở. Có mã lạ xảy ra sau event_at (tin cũ tới muộn), hay không có việc mở → 0 dòng.
WITH closed AS (
    UPDATE fulfillment.shipment_anomalies a
    SET status = 'resolved', resolution = @resolution, resolved_at = now(), updated_at = now()
    WHERE a.shipment_id = @shipment_id AND a.kind = 'unmapped_status' AND a.status = 'open'
      AND NOT EXISTS (SELECT 1 FROM fulfillment.shipment_events e
                      WHERE e.shipment_id = @shipment_id AND e.canonical = 'unknown'
                        AND e.occurred_at > @event_at::timestamptz)
    RETURNING a.id
)
UPDATE fulfillment.shipments s
SET needs_review = EXISTS (
        SELECT 1 FROM fulfillment.shipment_anomalies x
        WHERE x.shipment_id = s.id AND x.status = 'open' AND x.id NOT IN (SELECT id FROM closed)
    ),
    updated_at = now()
WHERE s.id = @shipment_id AND EXISTS (SELECT 1 FROM closed);
