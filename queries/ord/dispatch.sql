-- Tín hiệu đơn cho bộ chấm luật tự gửi hãng (đề xuất tự gửi 29/11/2026 mục 3, 8; Task 581; order.ReadDispatchSignals).
-- Chỉ đọc, không khóa; chạy trong tenancy.WithTenant (RLS), trong tx của bên gọi.

-- name: DispatchOrderSignals :one
-- Giá cần xem (D5), trường đã sửa tay (D4), số ghi chú do chính người tạo đơn ghi (D3: ghi chú khách gửi kèm đơn web
-- được ghi bằng tác nhân tạo đơn), loại yêu cầu của khách đang mở (D8: chưa resolved, rejected, cancelled).
SELECT o.price_review,
       o.edited_fields,
       (SELECT count(*)
        FROM ord.order_notes AS n
        WHERE n.tenant_id = o.tenant_id AND n.order_id = o.id AND n.author_id = o.created_by)::int AS creator_notes,
       coalesce((SELECT array_agg(DISTINCT r.kind ORDER BY r.kind)
                 FROM ord.order_requests AS r
                 WHERE r.tenant_id = o.tenant_id AND r.order_id = o.id
                   AND r.status IN ('received', 'in_review', 'needs_info', 'confirmed', 'items_received')),
                '{}')::text[] AS open_requests
FROM ord.orders AS o
WHERE o.seller_id = @seller_id AND o.id = @id;

-- name: DispatchOrderItems :many
-- Dòng đơn kèm mẫu của biến thể (D2: số món, số biến thể cùng mẫu).
SELECT i.variant_id, v.product_id, i.quantity
FROM ord.order_items AS i
JOIN catalog.variants_v AS v ON v.seller_id = i.seller_id AND v.variant_id = i.variant_id
WHERE i.seller_id = @seller_id AND i.order_id = @order_id
ORDER BY i.position, i.id;

-- name: DispatchPendingSamePhone :one
-- Số đơn KHÁC của cùng người bán, cùng SĐT giao đã chuẩn hóa, tạo sau mốc since (cửa sổ K6), chưa gửi hãng (new,
-- confirmed, chưa có vận đơn hiện hành). SĐT rỗng (không chuẩn hóa được) → 0 (K7 chặn riêng).
SELECT count(*)::int
FROM ord.orders
WHERE seller_id = @seller_id AND ship_phone = @ship_phone::text AND @ship_phone::text <> '' AND id <> @id
  AND created_at > @since::timestamptz
  AND status IN ('new', 'confirmed') AND current_shipment_id IS NULL AND deleted_at IS NULL
  AND order_type <> 'customer_return';

-- name: DispatchSameWardOrders :many
-- Đơn của cùng người bán, của khách KHÁC, cùng tỉnh, xã giao, tạo từ mốc since (cửa sổ K8), không nháp, không hủy;
-- bên gọi so dòng địa chỉ đã chuẩn hóa (fulfillment.AddressKey). line là dữ liệu cá nhân: chỉ dùng trong bộ nhớ.
SELECT id, customer_id, status, (ship_address ->> 'line')::text AS line
FROM ord.orders
WHERE seller_id = @seller_id AND (ship_address ->> 'wardCode') = @ward_code::text
  AND (ship_address ->> 'provinceCode') = @province_code::text
  AND created_at >= @since::timestamptz AND customer_id <> @customer_id AND id <> @id
  AND status NOT IN ('draft', 'cancelled') AND deleted_at IS NULL AND order_type <> 'customer_return'
ORDER BY created_at DESC, id
LIMIT 500;
