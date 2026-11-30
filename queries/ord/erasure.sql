-- Dọn dữ liệu cá nhân trên đơn của khách đã xóa quá 30 ngày (Task 607; ADR-49 mục 6; QĐ-607-4, 5). Chạy trong
-- transaction tenant của lịch platform.cleanup_tenant. Giữ số tiền, trạng thái, dòng hàng, tỉnh/xã; xóa tên người
-- nhận, SĐT, số nhà, ghi chú cho hãng, ghi chú đơn, ghi chú/tin/ảnh yêu cầu. Khóa đơn SKIP LOCKED (QĐ-607-6).

-- name: ErasureCandidates :many
-- Hồ sơ khách đã dọn (customers_v.purged_at), chưa có dấu của order, không còn đơn đang mở (QĐ-607-5); id tăng dần.
SELECT v.id
FROM customer.customers_v AS v
WHERE v.purged_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ord.erased_customers AS e WHERE e.customer_id = v.id)
  AND NOT EXISTS (SELECT 1 FROM ord.orders AS o
                  WHERE o.customer_id = v.id AND o.status IN ('draft', 'new', 'confirmed', 'cancel_requested'))
ORDER BY v.id
LIMIT @lim::int;

-- name: CountCustomerOrders :one
SELECT count(*)::int AS n
FROM ord.orders
WHERE customer_id = @customer_id;

-- name: LockCustomerOrders :many
-- Khóa đơn của khách theo id tăng dần (ADR-46 nhóm 7), bỏ dòng đang bị giữ (bên gọi so với CountCustomerOrders); chỉ
-- đơn đã kết thúc (đơn vừa mở lại giữa câu chọn và câu khóa thì thiếu dòng → kỳ sau).
SELECT id
FROM ord.orders
WHERE customer_id = @customer_id AND status IN ('cancelled', 'delivered', 'returned')
ORDER BY id
FOR UPDATE SKIP LOCKED;

-- name: EraseOrders :execrows
-- Bản chụp địa chỉ giao: bỏ tên, SĐT, số nhà (giữ provinceCode, wardCode); SĐT tra cứu, ghi chú cho hãng về rỗng.
UPDATE ord.orders
SET ship_address = (ship_address - 'name' - 'phone' - 'line') || jsonb_build_object('name', '', 'phone', '', 'line', ''),
    ship_phone = '', ship_phone_reversed = '', carrier_note = ''
WHERE id = ANY(@ids::uuid[]);

-- name: EraseOrderNotes :execrows
-- Cờ app.erasure bật (trigger chỉ ghi thêm).
UPDATE ord.order_notes
SET body = @text
WHERE order_id = ANY(@ids::uuid[]) AND body <> @text;

-- name: EraseRequestNotes :execrows
UPDATE ord.order_requests
SET customer_note = NULL
WHERE order_id = ANY(@ids::uuid[]) AND customer_note IS NOT NULL;

-- name: EraseRequestMessages :execrows
-- Tin trao đổi của yêu cầu (khách và nhân viên; cờ app.erasure bật).
UPDATE ord.order_request_messages AS m
SET body = @text
FROM ord.order_requests AS r
WHERE r.id = m.request_id AND r.order_id = ANY(@ids::uuid[]) AND m.body <> @text;

-- name: RequestFilesOfOrders :many
-- Ảnh khách gửi kèm yêu cầu của các đơn (bên gọi đánh dấu xóa tệp, platform.files nhóm 12b), id tăng dần.
SELECT DISTINCT f.file_id
FROM ord.order_request_files AS f
JOIN ord.order_requests AS r ON r.id = f.request_id
WHERE r.order_id = ANY(@ids::uuid[])
ORDER BY f.file_id;

-- name: InsertErasedCustomer :execrows
INSERT INTO ord.erased_customers (tenant_id, customer_id, erased_at)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @customer_id, @now)
ON CONFLICT DO NOTHING;
