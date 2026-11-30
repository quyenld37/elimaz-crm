-- Dọn dữ liệu cá nhân trên vận đơn của khách đã xóa quá 30 ngày (Task 607; ADR-49 mục 6; QĐ-607-4, 5). Chạy trong
-- transaction tenant của lịch platform.cleanup_tenant. Đơn của khách đọc qua ord.orders_v. Giữ số tiền, trạng thái, mã
-- vận đơn, tỉnh/xã; xóa tên, SĐT, số nhà (ship_to, yêu cầu đổi địa chỉ), payload thô của hãng, ghi chú gọi lại, nhãn.
-- Khóa vận đơn SKIP LOCKED (QĐ-607-6).

-- name: ErasureCandidates :many
-- Hồ sơ khách đã dọn (customers_v.purged_at), chưa có dấu của fulfillment, không còn đơn đang mở; id tăng dần.
SELECT v.id
FROM customer.customers_v AS v
WHERE v.purged_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM fulfillment.erased_customers AS e WHERE e.customer_id = v.id)
  AND NOT EXISTS (SELECT 1 FROM ord.orders_v AS o
                  WHERE o.customer_id = v.id AND o.status IN ('draft', 'new', 'confirmed', 'cancel_requested'))
ORDER BY v.id
LIMIT @lim::int;

-- name: CountCustomerShipments :one
SELECT count(*)::int AS n
FROM fulfillment.shipments AS s
WHERE s.order_id IN (SELECT o.id FROM ord.orders_v AS o WHERE o.customer_id = @customer_id);

-- name: LockCustomerShipments :many
-- Khóa vận đơn của khách theo id tăng dần (ADR-46 nhóm 8), bỏ dòng đang bị giữ (bên gọi so với
-- CountCustomerShipments).
SELECT s.id
FROM fulfillment.shipments AS s
WHERE s.order_id IN (SELECT o.id FROM ord.orders_v AS o WHERE o.customer_id = @customer_id)
ORDER BY s.id
FOR UPDATE OF s SKIP LOCKED;

-- name: EraseShipments :execrows
-- Bản chụp địa chỉ gửi hãng: bỏ tên, SĐT, số nhà (giữ provinceCode, wardCode); bỏ ghi chú cho hãng (options.note,
-- nhân viên gõ, có thể có số nhà). Giữ các tùy chọn khác của lần gửi.
UPDATE fulfillment.shipments
SET ship_to = CASE WHEN ship_to IS NULL THEN NULL
                   ELSE (ship_to - 'name' - 'phone' - 'line') || jsonb_build_object('name', '', 'phone', '', 'line', '')
              END,
    options = options - 'note'
WHERE id = ANY(@ids::uuid[]);

-- name: LabelFilesOfShipments :many
-- Nhãn của vận đơn (kể cả vận đơn chưa có ship_to), id tăng dần (platform.files nhóm 12b).
SELECT DISTINCT label_file_id::uuid AS file_id
FROM fulfillment.shipments
WHERE id = ANY(@ids::uuid[]) AND label_file_id IS NOT NULL
ORDER BY 1;

-- name: EraseShipmentEvents :execrows
-- Payload thô của hãng (có thể mang tên, SĐT, địa chỉ người nhận). Cờ app.erasure bật.
UPDATE fulfillment.shipment_events
SET raw = '{}'::jsonb
WHERE shipment_id = ANY(@ids::uuid[]) AND raw <> '{}'::jsonb;

-- name: EraseAddressChanges :execrows
UPDATE fulfillment.address_change_requests
SET new_address = (new_address - 'name' - 'phone' - 'line') || jsonb_build_object('name', '', 'phone', '', 'line', ''),
    note = NULL
WHERE shipment_id = ANY(@ids::uuid[]);

-- name: EraseCallbackLogs :execrows
-- Ghi chú gọi lại khi giao không được (cờ app.erasure bật); giữ kết quả, người gọi, giờ.
UPDATE fulfillment.callback_task_logs AS l
SET note = ''
FROM fulfillment.callback_tasks AS t
WHERE t.id = l.task_id AND t.shipment_id = ANY(@ids::uuid[]) AND l.note <> '';

-- name: InsertErasedCustomer :execrows
INSERT INTO fulfillment.erased_customers (tenant_id, customer_id, erased_at)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @customer_id, @now)
ON CONFLICT DO NOTHING;
