-- Hủy đơn theo kiểu hủy và lý do của Nhanh (plan docs/plan/ky-thuat/don-hang-may-chu.md, PR 2; chủ shop 23/12/2026).
-- Pha mở rộng: chỉ nới danh sách lý do và thêm một cột cho phép rỗng, không viết lại bảng.
-- - orders_cancel_reason_q18_check: 7 lý do cũ cộng 6 lý do mới. Năm lý do mới nhân viên chọn ở kiểu "Khách hủy"
--   (wrong_product, shipping_fee_high, no_prepay, slow_delivery, bought_in_store); deleted do hệ thống đặt khi xóa
--   đơn còn sống (PR 3). duplicate có sẵn, giờ nhân viên cũng chọn được.
-- - ord.orders.cancel_kind: kiểu hủy nhân viên chọn (customer, out_of_stock). NULL với đơn hủy trước migration, đơn
--   hệ thống hủy, và đơn hủy không kèm kiểu (đơn đã gửi hãng, màn cũ): loại hủy khi đó suy từ lý do như trước
--   (orderview.CancelKindOf). "Lý do khác", "Đơn trùng" có ở nhiều kiểu nên loại hủy phải đọc từ cột này.
-- - Thứ tự khóa: không bảng mới (ADR-46 không đổi). CHECK mới thêm NOT VALID rồi VALIDATE (khóa nhẹ, không chặn ghi lâu).

-- +goose Up
-- contract: chỉ mở rộng danh sách (7 giá trị cũ giữ nguyên, thêm 6); bỏ ràng buộc cũ để thêm bản rộng hơn ngay dưới
ALTER TABLE ord.orders DROP CONSTRAINT orders_cancel_reason_q18_check;
ALTER TABLE ord.orders
    ADD CONSTRAINT orders_cancel_reason_q18_check CHECK (cancel_reason IN
        ('customer_changed_mind', 'out_of_stock', 'unreachable', 'wrong_info', 'other', 'draft_expired', 'duplicate',
         'wrong_product', 'shipping_fee_high', 'no_prepay', 'slow_delivery', 'bought_in_store', 'deleted'))
        NOT VALID;
ALTER TABLE ord.orders VALIDATE CONSTRAINT orders_cancel_reason_q18_check;

ALTER TABLE ord.orders ADD COLUMN cancel_kind text NULL;
ALTER TABLE ord.orders
    ADD CONSTRAINT orders_cancel_kind_check CHECK (cancel_kind IN ('customer', 'out_of_stock')) NOT VALID;
ALTER TABLE ord.orders VALIDATE CONSTRAINT orders_cancel_kind_check;
GRANT UPDATE (cancel_kind) ON ord.orders TO crm_app;
