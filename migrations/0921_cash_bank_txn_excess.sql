-- Dòng chuyển thừa tự đóng khi phần thừa của đơn đã giải quyết xong (chủ shop 01/01/2027: "Làm theo cách này"). Pha mở rộng:
-- chỉ nới danh sách giá trị và điền dữ liệu, như 0912.
-- - excess_refunded: shop đã hoàn đủ phần thừa; đơn vẫn giữ tiền của nó nên dòng nằm ở Đã thanh toán. Khác refunded: tiền đã
--   trả lại khách hết, không nằm trong đơn.
-- - excess_not_due: phần thừa không còn phải hoàn (nhân viên chọn không hoàn, hay đơn đắt lên nên tiền thừa thành tiền đơn).
-- - Điền một lần: dòng review/overpaid đang treo mà khoản order_excess của đơn (chưa hủy) đã trả đủ hay đã khép, và khoản đó
--   được tính sau lúc tiền về, thì đóng luôn. Dòng overpaid đã đóng tay với refunded (khoản thừa trả trước lúc bấm) đổi sang
--   excess_refunded. cash.bank_transactions ép RLS nên chạy từng tenant; đơn đọc qua view công bố ord.orders_v.
-- - Không đổi tiền, đơn hay khoản hoàn nào. Thứ tự khóa: không bảng mới.

-- +goose Up
-- contract: chỉ mở rộng danh sách (11 giá trị cũ giữ nguyên, thêm hai); bỏ ràng buộc cũ để thêm bản rộng hơn ngay dưới
ALTER TABLE cash.bank_transactions DROP CONSTRAINT bank_transactions_resolution_check;
ALTER TABLE cash.bank_transactions
    ADD CONSTRAINT bank_transactions_resolution_check CHECK (resolution IN
        ('attached', 'order_restored', 'refund_opened', 'refunded_manually', 'not_order_money', 'waiting_more', 'to_cod',
         'refunded', 'duplicate', 'acknowledged', 'paid_later', 'excess_refunded', 'excess_not_due')) NOT VALID;
ALTER TABLE cash.bank_transactions VALIDATE CONSTRAINT bank_transactions_resolution_check;

-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        UPDATE cash.bank_transactions AS b
        SET state       = 'resolved',
            resolution  = CASE WHEN ob.status = 'paid' THEN 'excess_refunded' ELSE 'excess_not_due' END,
            resolved_at = now(),
            version     = b.version + 1
        FROM ord.orders_v AS o, cash.refund_obligations AS ob
        WHERE o.tenant_id = b.tenant_id AND o.id = b.order_id AND o.status <> 'cancelled'
          AND ob.tenant_id = b.tenant_id AND ob.order_id = b.order_id AND ob.source = 'order_excess'
          AND ob.status IN ('paid', 'waived') AND ob.updated_at >= b.created_at
          AND b.state = 'review' AND b.review_reason = 'overpaid';
        UPDATE cash.bank_transactions AS b
        SET resolution = 'excess_refunded', version = b.version + 1
        FROM ord.orders_v AS o, cash.refund_obligations AS ob
        WHERE o.tenant_id = b.tenant_id AND o.id = b.order_id AND o.status <> 'cancelled'
          AND ob.tenant_id = b.tenant_id AND ob.order_id = b.order_id AND ob.source = 'order_excess' AND ob.status = 'paid'
          AND b.state = 'resolved' AND b.review_reason = 'overpaid' AND b.resolution = 'refunded';
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
