-- Dòng chuyển thiếu, "đơn đã hủy" của đơn đã hủy và dòng "đơn đã gửi hãng" tự đóng khi shop không còn phải hoàn khách (chủ shop
-- 02/01/2027: "Làm tự đóng đi"). Chỉ điền dữ liệu một lần cho dòng đang treo; không đổi bảng, tiền, đơn hay khoản hoàn nào.
-- - Đơn đã hủy: không còn khoản hoàn nào mở và tiền khách còn để lại không quá phần nhân viên đã chọn không hoàn. Đã trả hết
--   khách → refunded; không thì excess_not_due. Tiền vừa về mà chưa vào khoản hoàn thì vượt phần đó, dòng ở lại.
-- - Đơn đã gửi hãng: khoản order_excess đã khép sau lúc tiền về (như 0921). Trả đủ cho mọi dòng như vậy của đơn → refunded; trả
--   một phần rồi phần kia vào đơn → excess_refunded; được miễn hay không còn phải hoàn → excess_not_due.
-- - cash.bank_transactions ép RLS nên chạy từng tenant; đơn đọc qua view công bố ord.orders_v.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        UPDATE cash.bank_transactions AS b
        SET state       = 'resolved',
            resolution  = CASE WHEN m.held = 0 OR m.repaid THEN 'refunded' ELSE 'excess_not_due' END,
            resolved_at = now(),
            version     = b.version + 1
        FROM ord.orders_v AS o
        CROSS JOIN LATERAL (
            SELECT (SELECT coalesce(sum(p.amount), 0) FROM cash.payments AS p
                    WHERE p.tenant_id = o.tenant_id AND p.order_id = o.id AND p.method <> 'exchange_credit') AS held,
                   coalesce(bool_or(ob.status = 'open'), false)                                              AS owed,
                   coalesce(bool_or(ob.source = 'order_cancel' AND ob.status = 'paid'), false)               AS repaid,
                   coalesce(sum(ob.amount - ob.paid_amount) FILTER (
                       WHERE ob.source IN ('order_cancel', 'order_excess') AND ob.status = 'waived' AND ob.reopened_at IS NULL
                         AND ob.waive_reason NOT IN ('no_longer_due', 'order_reopened')), 0)                  AS forgiven
            FROM cash.refund_obligations AS ob
            WHERE ob.tenant_id = o.tenant_id AND ob.order_id = o.id) AS m
        WHERE o.tenant_id = b.tenant_id AND o.id = b.order_id AND o.status = 'cancelled'
          AND b.state = 'review' AND b.review_reason IN ('underpaid', 'order_cancelled', 'order_shipped')
          AND NOT m.owed AND m.held <= m.forgiven;
        UPDATE cash.bank_transactions AS b
        SET state       = 'resolved',
            resolution  = CASE
                              WHEN ob.status = 'waived' THEN 'excess_not_due'
                              WHEN ob.paid_amount >= (SELECT sum(l.amount) FROM cash.bank_transactions AS l
                                                      WHERE l.tenant_id = b.tenant_id AND l.order_id = b.order_id
                                                        AND l.review_reason = 'order_shipped') THEN 'refunded'
                              ELSE 'excess_refunded' END,
            resolved_at = now(),
            version     = b.version + 1
        FROM ord.orders_v AS o, cash.refund_obligations AS ob
        WHERE o.tenant_id = b.tenant_id AND o.id = b.order_id AND o.status <> 'cancelled'
          AND ob.tenant_id = b.tenant_id AND ob.order_id = b.order_id AND ob.source = 'order_excess'
          AND ob.status IN ('paid', 'waived') AND ob.updated_at >= b.created_at
          AND b.state = 'review' AND b.review_reason = 'order_shipped';
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
