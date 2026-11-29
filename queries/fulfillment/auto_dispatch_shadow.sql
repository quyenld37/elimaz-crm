-- Báo cáo chạy thử bóng tự gửi hãng (đề xuất tự gửi 29/11/2026 mục 7; Task 585; fulfillment.ShadowReport).
-- Chạy trong tenancy.WithTenant. Chỉ đọc: ghi chạy bóng của việc nền (auto_dispatch_orders + quyết định) đối chiếu với
-- việc nhân viên đã làm (vận đơn đầu tiên của đơn, trạng thái đơn qua view của order).

-- name: ShadowReportRows :many
-- Mỗi đơn có kết luận chạy bóng (shadow_sent = lẽ ra đã gửi; review = lẽ ra giữ lại "Cần duyệt") do quyết định cuối
-- cùng ghi lúc chạy bóng trong [since, until), kèm lúc nhân viên gửi vận đơn đầu tiên (shipped = false: chưa gửi; khi đó shipped_at là mốc epoch, bỏ qua) và trạng thái đơn.
SELECT a.order_id, a.state, d.decided_at, d.results, o.status AS order_status, (sh.first_at IS NOT NULL)::boolean AS shipped,
       coalesce(sh.first_at, 'epoch'::timestamptz)::timestamptz AS shipped_at
FROM fulfillment.auto_dispatch_orders AS a
JOIN fulfillment.auto_dispatch_decisions AS d ON d.tenant_id = a.tenant_id AND d.id = a.decision_id
JOIN ord.orders_v AS o ON o.id = a.order_id
LEFT JOIN LATERAL (
    SELECT min(s.created_at) AS first_at
    FROM fulfillment.shipments AS s
    WHERE s.tenant_id = a.tenant_id AND s.order_id = a.order_id
) AS sh ON true
WHERE a.state IN ('shadow_sent', 'review')
  AND d.shadow
  AND d.decided_at >= @since::timestamptz
  AND d.decided_at < @until::timestamptz
ORDER BY d.decided_at, a.order_id
LIMIT @row_limit;
