-- Hãng báo mất, hỏng hàng và lần nhân viên ghi kết quả (docs/plan/hang-mat-hong.md, area_loss.go).

-- name: OpenLossReport :many
-- Việc lost_or_damaged còn mở của vận đơn (nhiều nhất một): detail.canonical là lost hay damaged.
SELECT id, coalesce(detail->>'canonical', '')::text AS canonical, created_at
FROM fulfillment.shipment_anomalies
WHERE shipment_id = @shipment_id AND kind = 'lost_or_damaged' AND status = 'open';

-- name: LossRecorded :one
-- Nhân viên đã ghi hàng của vận đơn mất hẳn (resolution của lần ghi).
SELECT EXISTS (
    SELECT 1 FROM fulfillment.shipment_anomalies
    WHERE shipment_id = @shipment_id AND kind = 'lost_or_damaged' AND status = 'resolved'
      AND resolution = @resolution::text
)::boolean AS recorded;
