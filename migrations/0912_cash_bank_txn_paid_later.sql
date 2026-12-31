-- Dòng chuyển thiếu tự đóng khi đơn đã đủ tiền (chủ shop 31/12/2026: "Sửa, tự đóng"). Pha mở rộng: chỉ nới danh sách giá trị
-- và điền dữ liệu, không viết lại bảng (bảng tạo ở 0908, còn rất ít dòng).
-- - paid_later: khách chuyển thiếu, sau đó đơn nhận đủ tiền (chuyển nốt, chuyển thừa, thu tay); hệ thống tự đóng dòng thiếu,
--   resolved_by để trống. Tiền của dòng đã nằm trong đơn từ lúc về.
-- - Điền một lần: dòng review/underpaid đang treo mà đơn (chưa hủy) đã trả đủ thì đóng luôn. cash.bank_transactions ép RLS
--   nên chạy từng tenant (như 0817); đơn đọc qua view công bố ord.orders_v.
-- - Thứ tự khóa: không bảng mới. ADR-46 thêm một dòng ở mục khóa tư vấn của cash (đường ghi tiền khóa dòng chuyển thiếu của
--   chính đơn đang giữ khóa). CHECK mới thêm NOT VALID rồi VALIDATE.

-- +goose Up
-- contract: chỉ mở rộng danh sách (10 giá trị cũ giữ nguyên, thêm paid_later); bỏ ràng buộc cũ để thêm bản rộng hơn ngay dưới
ALTER TABLE cash.bank_transactions DROP CONSTRAINT bank_transactions_resolution_check;
ALTER TABLE cash.bank_transactions
    ADD CONSTRAINT bank_transactions_resolution_check CHECK (resolution IN
        ('attached', 'order_restored', 'refund_opened', 'refunded_manually', 'not_order_money', 'waiting_more', 'to_cod',
         'refunded', 'duplicate', 'acknowledged', 'paid_later')) NOT VALID;
ALTER TABLE cash.bank_transactions VALIDATE CONSTRAINT bank_transactions_resolution_check;

-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        UPDATE cash.bank_transactions AS b
        SET state = 'resolved', resolution = 'paid_later', resolved_at = now(), version = b.version + 1
        FROM ord.orders_v AS o
        WHERE o.tenant_id = b.tenant_id AND o.id = b.order_id
          AND b.state = 'review' AND b.review_reason = 'underpaid'
          AND o.status <> 'cancelled' AND o.prepaid_total >= o.grand_total;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
