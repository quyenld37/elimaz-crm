-- Dữ kiện cho bộ chấm luật tự gửi hãng (đề xuất tự gửi 29/11/2026 mục 3, 8; Task 581; fulfillment.LoadDispatchFacts).
-- Chỉ đọc, không khóa; chạy trong tenancy.WithTenant, tx của bên gọi. Khách, thẻ, phiên mở sổ đọc qua view công bố
-- (ngoại lệ chỉ đọc view của fulfillment, tests/arch/sqlusage_test.go viewReadExceptions; không nhập Go customer,
-- inventory); đơn qua view của order (fulfillment được gọi order).

-- name: DispatchCustomerRisk :many
-- Chỉ số của khách gốc (gộp theo root_id; chỉ số chỉ đúng ở dòng gốc) và tên thẻ của mọi hồ sơ trong nhóm, cho từng
-- khách trong ids (K1–K5, K8, K9). Khách không có → không có dòng.
SELECT c.id,
       r.id AS root_id,
       r.delivered_count,
       r.returned_count,
       coalesce((SELECT array_agg(DISTINCT t.name ORDER BY t.name)
                 FROM customer.customers_v AS m
                 JOIN customer.customer_tag_links_v AS l ON l.tenant_id = m.tenant_id AND l.customer_id = m.id
                 JOIN customer.customer_tags_v AS t ON t.tenant_id = l.tenant_id AND t.id = l.tag_id
                 WHERE m.root_id = r.id), '{}')::text[] AS tags
FROM customer.customers_v AS c
JOIN customer.customers_v AS r ON r.id = c.root_id
WHERE c.id = ANY (@ids::uuid[]);

-- name: DispatchRecentReturns :one
-- Số đơn của cả nhóm khách root_id đang ở trạng thái returned mà lần chuyển sang returned xảy ra từ mốc since (K4); trừ
-- đơn hoàn do hãng làm mất hay hỏng hàng (carrier_fault), như số đơn hoàn của khách.
SELECT count(DISTINCT o.id)::int
FROM ord.orders_v AS o
JOIN customer.customers_v AS m ON m.id = o.customer_id
JOIN ord.order_status_history_v AS h ON h.order_id = o.id AND h.to_status = 'returned'
WHERE m.root_id = @root_id AND o.status = 'returned' AND o.deleted_at IS NULL
  AND h.occurred_at >= @since::timestamptz
  AND NOT EXISTS (SELECT 1 FROM ord.returns_v AS r
                  WHERE r.order_id = o.id AND r.carrier_fault AND r.status <> 'cancelled');

-- name: DispatchOpeningOpen :one
-- Kho đang có phiên kiểm kho mở sổ chưa đăng (H2).
SELECT EXISTS (SELECT 1 FROM inventory.opening_status_v WHERE warehouse_id = @warehouse_id AND status = 'open');

-- name: DispatchDefaultAccount :many
-- Tài khoản hãng mặc định của kho cho người bán (đơn không có lựa chọn hãng của khách); nhiều dòng thì lấy dòng đầu.
SELECT id, carrier_key, status
FROM fulfillment.carrier_accounts
WHERE seller_id = @seller_id AND warehouse_id = @warehouse_id AND is_default_for_warehouse
ORDER BY (status = 'active') DESC, id
LIMIT 1;
