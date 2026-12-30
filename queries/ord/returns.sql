-- Phiếu trả, đổi, phiếu hoàn của hãng (kế hoạch M2, Task M2-22; 05 mục 2). Chạy trong tenancy.WithTenant, trong tx của
-- bên gọi. Thứ tự khóa ADR-46 nhóm 7: orders (LockOrder, orders.sql) → order_items → returns → return_items. Phiếu không
-- có cột người bán: mọi câu đọc phiếu theo mã đi qua đơn của người bán (ADR-29). Mã phiếu từ NextReturnCode (code.sql).

-- name: LockOrderItemsForReturn :many
-- Khóa dòng đơn của đơn đã khóa, theo id tăng dần (ADR-46: cùng bảng theo khóa chính).
SELECT id, variant_id, quantity, net_amount
FROM ord.order_items
WHERE seller_id = @seller_id AND order_id = @order_id
ORDER BY id
FOR UPDATE;

-- name: ReturnedLinesOfOrder :many
-- Dòng của mọi phiếu chưa hủy của đơn (đơn đã khóa: phiếu của đơn chỉ đổi khi giữ khóa đơn). missing_qty > 0: dòng đã
-- nhận có món thiếu (M3-24); kind partial_delivery: phần khách chưa nhận (M3-26).
SELECT ri.order_item_id, ri.quantity, ri.condition, ri.refund_amount, ri.missing_qty, r.status, r.kind
FROM ord.return_items AS ri
JOIN ord.returns AS r ON r.id = ri.return_id
WHERE r.order_id = @order_id AND r.status <> 'cancelled';

-- name: ReturnUseOfItems :many
-- Dòng đơn có phiếu trả trỏ tới (kể cả phiếu đã hủy: khóa ngoại vẫn giữ dòng) và số khách trả của phiếu chưa hủy; lần
-- sửa đơn không được bỏ dòng này hay giảm xuống dưới số đó (đơn đã khóa).
SELECT ri.order_item_id,
       coalesce(sum(ri.quantity) FILTER (WHERE r.kind = 'customer_return' AND r.status <> 'cancelled'), 0)::int
           AS returned
FROM ord.return_items AS ri
JOIN ord.returns AS r ON r.id = ri.return_id
WHERE r.order_id = @order_id
GROUP BY ri.order_item_id;

-- name: InsertReturn :exec
INSERT INTO ord.returns
    (id, tenant_id, code, order_id, shipment_id, kind, reason, refund_amount, return_fee, replacement_order_id,
     return_order_id, created_by, created_at, updated_at)
VALUES (@id, NULLIF(current_setting('app.tenant_id', true), '')::uuid, @code, @order_id, sqlc.narg(shipment_id)::uuid,
        @kind, @reason, @refund_amount, @return_fee, sqlc.narg(replacement_order_id)::uuid,
        sqlc.narg(return_order_id)::uuid, sqlc.narg(created_by)::uuid, @now::timestamptz, @now::timestamptz);

-- name: InsertCarrierReturn :execrows
-- Phiếu hoàn của hãng: một phiếu chưa hủy mỗi (đơn, vận đơn) — trùng thì không chèn (0 dòng).
INSERT INTO ord.returns
    (id, tenant_id, code, order_id, shipment_id, kind, created_by, created_at, updated_at)
VALUES (@id, NULLIF(current_setting('app.tenant_id', true), '')::uuid, @code, @order_id, @shipment_id::uuid,
        'carrier_return', sqlc.narg(created_by)::uuid, @now::timestamptz, @now::timestamptz)
ON CONFLICT (tenant_id, order_id, shipment_id) WHERE kind = 'carrier_return' AND status <> 'cancelled' DO NOTHING;

-- name: InsertReturnItem :exec
INSERT INTO ord.return_items (tenant_id, return_id, order_item_id, quantity, condition, refund_amount)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @return_id, @order_item_id, @quantity, 'sellable',
        @refund_amount);

-- name: ReturnOrderRef :one
-- Đơn của phiếu (không khóa): bên gọi khóa đơn trước rồi mới khóa phiếu.
SELECT r.order_id, r.replacement_order_id, r.return_order_id
FROM ord.returns AS r
JOIN ord.orders AS o ON o.id = r.order_id
WHERE r.id = @id AND o.seller_id = @seller_id;

-- name: LockReturn :one
-- Khóa phiếu của đơn đã khóa.
SELECT id, code, order_id, shipment_id, kind, status, replacement_order_id, version, refund_amount
FROM ord.returns
WHERE id = @id AND order_id = @order_id
FOR UPDATE;

-- name: LockReturnItems :many
SELECT id, order_item_id, quantity, refund_amount
FROM ord.return_items
WHERE return_id = @return_id
ORDER BY id
FOR UPDATE;

-- name: MarkReturnReceived :one
-- requested → restocked (kho nhận và nhập kho cùng lúc) khi version còn khớp; trả version mới.
UPDATE ord.returns
SET status = 'restocked', refund_amount = @refund_amount, received_by = sqlc.narg(received_by)::uuid,
    received_at = @now::timestamptz, updated_at = @now::timestamptz, version = version + 1
WHERE id = @id AND version = @version AND status = 'requested'
RETURNING version;

-- name: SetReturnStatus :one
-- Đổi trạng thái phiếu from → to khi version còn khớp; trả version mới.
UPDATE ord.returns
SET status = @to_status::text, updated_at = @now::timestamptz, version = version + 1
WHERE id = @id AND version = @version AND status = @from_status::text
RETURNING version;

-- name: BumpOrderVersion :one
-- Tăng version của đơn đã khóa (nhận phiếu khách trả: đơn không đổi trường nào, sự kiện cần seq mới); trả version mới.
UPDATE ord.orders
SET version = version + 1, updated_at = @now::timestamptz
WHERE seller_id = @seller_id AND id = @id AND version = @version
RETURNING version;

-- name: GetReturnRow :one
SELECT r.id, r.code, r.order_id, r.shipment_id, r.kind, r.status, r.reason, r.refund_amount, r.replacement_order_id,
       r.received_at, r.created_at, r.version, r.return_fee, r.return_order_id, coalesce(ro.code, '')::text AS return_order_code,
       o.code AS order_code, root.full_name AS customer_name, o.ship_phone, r.created_by
FROM ord.returns AS r
JOIN ord.orders AS o ON o.id = r.order_id
JOIN customer.customers_v AS c ON c.id = o.customer_id
JOIN customer.customers_v AS root ON root.id = c.root_id
LEFT JOIN ord.orders AS ro ON ro.id = r.return_order_id AND ro.seller_id = o.seller_id
WHERE r.id = @id AND o.seller_id = @seller_id;

-- name: CarrierReturnOfShipment :one
SELECT r.id
FROM ord.returns AS r
JOIN ord.orders AS o ON o.id = r.order_id
WHERE r.shipment_id = @shipment_id::uuid AND r.kind = 'carrier_return' AND r.status <> 'cancelled'
  AND o.seller_id = @seller_id;

-- name: MarkCarrierFault :exec
-- Phiếu hoàn của vận đơn là lỗi hãng (mất, hỏng hàng): không tính vào số đơn hoàn của khách. Không đổi version: người
-- đang mở phiếu để nhận hàng vẫn nhận được.
UPDATE ord.returns SET carrier_fault = true, updated_at = @now::timestamptz
WHERE order_id = @order_id AND shipment_id = @shipment_id::uuid AND kind = 'carrier_return' AND status <> 'cancelled';

-- name: ListReturnItemsOf :many
-- Dòng của các phiếu ids (bên gọi đã đọc phiếu qua đơn của người bán) kèm tên, SKU, giá lúc mua; discount: mọi phần giảm
-- (giảm dòng, giảm cả đơn, mã) của số trả = đơn giá × số trả − tiền hàng của số đó, nên cộng lại đúng tiền trên đơn trả.
-- Tiền hàng là tiền hoàn của dòng, không vượt đơn giá × số trả (như returnOrderLines); dòng về thiếu (tiền hoàn đã giảm)
-- hay không hoàn tiền thì chia từ dòng đơn, làm tròn xuống, có thể lệch đơn trả vài đồng. product_id: mẫu của biến thể, để lấy ảnh.
SELECT ri.id, ri.return_id, ri.order_item_id, ri.quantity, ri.condition, ri.refund_amount, ri.sellable_qty, ri.damaged_qty,
       ri.missing_qty, i.name_snapshot, i.sku_snapshot, i.unit_price, i.variant_id, v.product_id,
       (i.unit_price * ri.quantity - CASE
           WHEN ri.missing_qty = 0 AND ri.refund_amount > 0 THEN least(ri.refund_amount, i.unit_price * ri.quantity)
           ELSE div(i.net_amount::numeric * ri.quantity, i.quantity)
       END)::bigint AS discount
FROM ord.return_items AS ri
JOIN ord.order_items AS i ON i.id = ri.order_item_id AND i.seller_id = @seller_id
LEFT JOIN catalog.variants_v AS v ON v.variant_id = i.variant_id AND v.seller_id = i.seller_id
WHERE ri.return_id = ANY (@return_ids::uuid[])
ORDER BY ri.return_id, ri.id;

-- name: ListReturnRows :many
-- Phiếu của người bán, mới nhất trước (id uuidv7 giảm dần); lọc trạng thái, loại, vận đơn (G11, Task 649: shipment_ids
-- do bên gọi tra từ mã vận đơn), ngày tạo trong [created_from, created_to), đơn gốc hay đơn trả order_id; tìm theo một trong: code (mã
-- phiếu, mã đơn gốc, mã đơn trả), phone, phone_tail (chữ số đảo ngược của đuôi SĐT), name_roots (nhóm khách khớp tên);
-- trang sau id < after_id.
SELECT r.id, r.code, r.order_id, r.shipment_id, r.kind, r.status, r.reason, r.refund_amount, r.replacement_order_id,
       r.received_at, r.created_at, r.version, r.return_fee, r.return_order_id, coalesce(ro.code, '')::text AS return_order_code,
       o.code AS order_code, root.full_name AS customer_name, o.ship_phone, r.created_by
FROM ord.returns AS r
JOIN ord.orders AS o ON o.id = r.order_id
JOIN customer.customers_v AS c ON c.id = o.customer_id
JOIN customer.customers_v AS root ON root.id = c.root_id
LEFT JOIN ord.orders AS ro ON ro.id = r.return_order_id AND ro.seller_id = o.seller_id
WHERE o.seller_id = @seller_id
  AND ord.order_visible(coalesce(r.return_order_id, r.order_id))
  AND (sqlc.narg(status)::text IS NULL OR r.status = sqlc.narg(status)::text)
  AND (sqlc.narg(kind)::text IS NULL OR r.kind = sqlc.narg(kind)::text)
  AND (sqlc.narg(shipment_ids)::uuid[] IS NULL OR r.shipment_id = ANY(sqlc.narg(shipment_ids)::uuid[]))
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR r.created_at >= sqlc.narg(created_from)::timestamptz)
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR r.created_at < sqlc.narg(created_to)::timestamptz)
  AND (sqlc.narg(order_id)::uuid IS NULL OR r.order_id = sqlc.narg(order_id)::uuid
       OR r.return_order_id = sqlc.narg(order_id)::uuid)
  AND (sqlc.narg(code)::text IS NULL OR r.code = sqlc.narg(code)::text OR o.code = sqlc.narg(code)::text
       OR ro.code = sqlc.narg(code)::text)
  AND (sqlc.narg(phone)::text IS NULL OR o.ship_phone = sqlc.narg(phone)::text)
  AND (sqlc.narg(phone_tail)::text IS NULL OR starts_with(o.ship_phone_reversed, sqlc.narg(phone_tail)::text))
  AND (sqlc.narg(name_roots)::uuid[] IS NULL OR c.root_id = ANY(sqlc.narg(name_roots)::uuid[]))
  AND (sqlc.narg(after_id)::uuid IS NULL OR r.id < sqlc.narg(after_id)::uuid)
ORDER BY r.id DESC
LIMIT @lim;

-- name: ReturnLinksOfOrders :many
-- Liên kết hai chiều giữa đơn gốc và đơn trả (ADR-52) của các đơn ids của người bán: order_id thuộc ids là đơn gốc (chỉ
-- phiếu chưa hủy); return_order_id thuộc ids là đơn trả, refund_amount là tiền trả khách của phiếu. Cũ trước.
SELECT r.order_id, o.code AS order_code, ro.id AS return_order_id, ro.code AS return_order_code, r.refund_amount, r.status
FROM ord.returns AS r
JOIN ord.orders AS o ON o.id = r.order_id
JOIN ord.orders AS ro ON ro.id = r.return_order_id AND ro.seller_id = o.seller_id AND ro.order_type = 'customer_return'
WHERE o.seller_id = @seller_id
  AND (r.order_id = ANY (@ids::uuid[]) OR r.return_order_id = ANY (@ids::uuid[]))
ORDER BY r.id;
