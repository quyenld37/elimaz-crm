-- Cờ "không áp mã" trên dòng đơn (Task 681, yêu cầu docs/yeu-cau/2026-12-05-sua-don-web-co-ma.md, phương án A): dòng
-- đơn web thuộc chiến dịch cấm mã (QĐ29) lúc khách đặt. Sửa đơn (order.Edit) đọc cờ để tính nền mã và phần chia mã như
-- lúc tạo (couponBases), nên tạo và sửa không lệch. Ghi một lần lúc tạo đơn web (SetOrderItemWebCampaign); dòng thêm khi
-- sửa giữ false (được áp mã).
-- Pha mở rộng: thêm cột có mặc định, quyền ghi, điền đơn cũ. Đơn cũ (chủ shop duyệt 05/12/2026, câu hỏi 3): theo cài
-- đặt hiện tại của chiến dịch (allow_coupon), vì trước bản này không lưu cài đặt lúc đặt. Đọc qua view công bố
-- promotion.web_campaigns_v (không đọc bảng của module khác) nên dòng của chiến dịch đã xóa giữ false (tính như trước).
-- RLS ép cả chủ bảng nên điền từng tenant như 0608.

-- +goose Up
ALTER TABLE ord.order_items ADD COLUMN no_coupon boolean NOT NULL DEFAULT false;

GRANT UPDATE (no_coupon) ON ord.order_items TO crm_app;

-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        UPDATE ord.order_items i
        SET no_coupon = true
        FROM promotion.web_campaigns_v c
        WHERE c.tenant_id = i.tenant_id AND c.id = i.web_campaign_id AND NOT c.allow_coupon AND NOT i.no_coupon;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd

