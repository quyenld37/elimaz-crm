-- Giữ đơn chờ khách chuyển khoản (TT-2, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md). Pha mở rộng: chỉ nới danh
-- sách giá trị, không viết lại bảng.
-- - pending_reason thêm awaiting_payment: đơn web chọn chuyển khoản, tiền chưa về (orders_pending_status_check giữ
--   nguyên: lý do chờ chỉ có ở draft, new). Lịch sử trạng thái chép lý do chờ nên nới cùng.
-- - cancel_reason thêm payment_timeout: hệ thống hủy đơn quá hạn chuyển khoản; nhân viên, khách không chọn được.
-- - Thứ tự khóa: không bảng mới (ADR-46 không đổi). CHECK mới thêm NOT VALID rồi VALIDATE (khóa nhẹ, không chặn ghi lâu).

-- +goose Up
-- contract: chỉ mở rộng danh sách (4 giá trị cũ giữ nguyên, thêm awaiting_payment); bỏ ràng buộc cũ để thêm bản rộng hơn ngay dưới
ALTER TABLE ord.orders DROP CONSTRAINT orders_pending_reason_check;
ALTER TABLE ord.orders
    ADD CONSTRAINT orders_pending_reason_check CHECK (pending_reason IN
        ('', 'awaiting_customer', 'out_of_stock', 'discount_approval', 'awaiting_payment')) NOT VALID;
ALTER TABLE ord.orders VALIDATE CONSTRAINT orders_pending_reason_check;

-- contract: chỉ mở rộng danh sách như trên, cho lý do chờ trước và sau của mỗi dòng lịch sử
ALTER TABLE ord.order_status_history DROP CONSTRAINT order_status_history_pending_check;
ALTER TABLE ord.order_status_history
    ADD CONSTRAINT order_status_history_pending_check CHECK (
        from_pending IN ('', 'awaiting_customer', 'out_of_stock', 'discount_approval', 'awaiting_payment')
        AND to_pending IN ('', 'awaiting_customer', 'out_of_stock', 'discount_approval', 'awaiting_payment')) NOT VALID;
ALTER TABLE ord.order_status_history VALIDATE CONSTRAINT order_status_history_pending_check;

-- contract: chỉ mở rộng danh sách (13 giá trị cũ giữ nguyên, thêm payment_timeout); bỏ ràng buộc cũ để thêm bản rộng hơn ngay dưới
ALTER TABLE ord.orders DROP CONSTRAINT orders_cancel_reason_q18_check;
ALTER TABLE ord.orders
    ADD CONSTRAINT orders_cancel_reason_q18_check CHECK (cancel_reason IN
        ('customer_changed_mind', 'out_of_stock', 'unreachable', 'wrong_info', 'other', 'draft_expired', 'duplicate',
         'wrong_product', 'shipping_fee_high', 'no_prepay', 'slow_delivery', 'bought_in_store', 'deleted',
         'payment_timeout')) NOT VALID;
ALTER TABLE ord.orders VALIDATE CONSTRAINT orders_cancel_reason_q18_check;
