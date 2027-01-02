-- Sửa kết quả của 0923 cho đơn hãng giao một phần: 0923 chỉ xét khoản order_excess, mà giao một phần thì khoản đó khép và phần phải
-- hoàn chuyển sang khoản partial_delivery. Hai migration lên trong cùng một bản, trước khi máy chủ mới chạy; trước 0923 chưa có gì
-- tự đóng dòng "đơn đã gửi hãng", nên dòng như vậy đã đóng mà không có người đóng (resolved_by rỗng) đều do 0923 đóng.
-- - Đơn còn khoản phải hoàn đang mở → đưa dòng về Cần xử lý.
-- - Khoản partial_delivery đã trả → cách đóng theo số đã trả: đủ tiền về lúc đơn ở hãng → refunded, một phần → excess_refunded.
-- - Không đổi tiền, đơn hay khoản hoàn nào. cash.bank_transactions ép RLS nên chạy từng tenant.

-- +goose Up
-- +goose StatementBegin
DO $fix$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        UPDATE cash.bank_transactions AS b
        SET state       = 'review',
            resolution  = NULL,
            resolved_at = NULL,
            version     = b.version + 1
        FROM ord.orders_v AS o
        WHERE o.tenant_id = b.tenant_id AND o.id = b.order_id AND o.status <> 'cancelled'
          AND b.state = 'resolved' AND b.review_reason = 'order_shipped' AND b.resolved_by IS NULL
          AND EXISTS (SELECT 1 FROM cash.refund_obligations AS ob
                      WHERE ob.tenant_id = b.tenant_id AND ob.order_id = b.order_id AND ob.status = 'open'
                        AND ob.source IN ('order_excess', 'partial_delivery', 'customer_return'));
        UPDATE cash.bank_transactions AS b
        SET resolution = CASE WHEN r.repaid >= r.late THEN 'refunded' ELSE 'excess_refunded' END,
            version    = b.version + 1
        FROM ord.orders_v AS o
        CROSS JOIN LATERAL (
            SELECT (SELECT coalesce(sum(ob.paid_amount), 0) FROM cash.refund_obligations AS ob
                    WHERE ob.tenant_id = o.tenant_id AND ob.order_id = o.id AND ob.status = 'paid'
                      AND ob.source IN ('order_excess', 'partial_delivery')) AS repaid,
                   (SELECT coalesce(sum(l.amount), 0) FROM cash.bank_transactions AS l
                    WHERE l.tenant_id = o.tenant_id AND l.order_id = o.id AND l.review_reason = 'order_shipped') AS late) AS r
        WHERE o.tenant_id = b.tenant_id AND o.id = b.order_id AND o.status <> 'cancelled'
          AND b.state = 'resolved' AND b.review_reason = 'order_shipped' AND b.resolved_by IS NULL
          AND EXISTS (SELECT 1 FROM cash.refund_obligations AS ob
                      WHERE ob.tenant_id = b.tenant_id AND ob.order_id = b.order_id AND ob.source = 'partial_delivery'
                        AND ob.status = 'paid');
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$fix$;
-- +goose StatementEnd
