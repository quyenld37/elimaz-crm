-- Giá vốn lúc giao xong (plan docs/plan/ky-thuat/bao-cao-may-chu.md, BC-1): Lợi nhuận kỳ trước không đổi khi Giá vốn đổi
-- sau này. Hai cột, vì một dòng giữ hàng có thể giao một phần rồi giao nốt ở hai Giá vốn khác nhau, và giao một phần
-- không tách dòng (dòng vẫn in_transit, hoàn về thì released):
-- - unit_cost: của số đang giữ (quantity) khi dòng consumed; đảo giao thì về NULL.
-- - partial_unit_cost: của phần đã giao một phần; số cái ở dòng sổ consume_partial (0115).
-- NULL: mã chưa có Giá vốn lúc giao, hoặc giao trước migration này (không điền ngược: không biết giá lúc đó). Báo cáo đếm
-- riêng, không coi là 0 đồng, không lấy Giá nhập thay.
-- Pha mở rộng: thêm cột cho phép rỗng (không viết lại bảng; CHECK quét một lần), GRANT, view mới. Bản cũ vẫn ghi được.
-- Thứ tự khóa: không khóa thêm dòng nào (ADR-46 mục "Giá vốn lúc giao xong").
-- Giá vốn cần quyền catalog.cost.read: lớp API kiểm, database không biết.

-- +goose Up
ALTER TABLE inventory.stock_reservations
    ADD COLUMN unit_cost         bigint NULL CHECK (unit_cost >= 0),
    ADD COLUMN partial_unit_cost bigint NULL CHECK (partial_unit_cost >= 0);
GRANT UPDATE (unit_cost, partial_unit_cost) ON inventory.stock_reservations TO crm_app;

-- Hàng đã giao của từng dòng đơn kèm Giá vốn lúc giao: dòng consumed, và phần đã giao của dòng giao một phần.
CREATE VIEW inventory.order_item_costs_v WITH (security_invoker = true) AS
SELECT order_item_id, variant_id, warehouse_id, quantity, unit_cost
FROM inventory.stock_reservations
WHERE state = 'consumed'
UNION ALL
SELECT r.order_item_id, r.variant_id, r.warehouse_id, -l.delta, r.partial_unit_cost
FROM inventory.stock_reservations AS r
JOIN inventory.stock_ledger AS l
    ON l.tenant_id = r.tenant_id AND l.doc_type = 'order' AND l.doc_id = r.id AND l.variant_id = r.variant_id
    AND l.warehouse_id = r.warehouse_id AND l.bucket = 'on_hand' AND l.step = 'consume_partial';

GRANT SELECT ON inventory.order_item_costs_v TO crm_app;
