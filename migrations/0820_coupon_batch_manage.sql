-- Sửa, tắt, xóa cả một đợt mã (docs/plan/ky-thuat/khuyen-mai-may-chu.md, KM-2). Pha mở rộng: chỉ thêm cột, GRANT.
-- - coupon_batches.status, version, updated_at: trạng thái và khóa lạc quan của cả đợt, như mã lẻ.
-- - coupon_batches.valid_from, valid_to: hạn của đợt, để danh sách chương trình lọc và đếm không phải đọc template (KM-3).
--   Cho phép rỗng: bản máy chủ cũ còn chạy lúc triển khai chèn đợt không nhắc hai cột này; template vẫn là nguồn.
-- - coupons.disabled_by_batch: mã đang tắt vì cả đợt bị tắt; bật lại đợt chỉ bật các mã này, mã nhân viên tắt riêng
--   giữ nguyên.
-- - Đợt có sẵn: hạn lấy từ template, điền một lần. RLS bị ép cả với chủ bảng (FORCE): tạm bỏ ép trong transaction của
--   migration để chủ bảng thấy mọi tenant, rồi ép lại ngay (như 0533).
-- Thứ tự khóa không đổi: ADR-46 nhóm 10 (coupon_batches → coupons).

-- +goose Up
ALTER TABLE promotion.coupon_batches
    ADD COLUMN status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    ADD COLUMN version    bigint NOT NULL DEFAULT 1,
    ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN valid_from timestamptz,
    ADD COLUMN valid_to   timestamptz;

ALTER TABLE promotion.coupon_batches NO FORCE ROW LEVEL SECURITY;
UPDATE promotion.coupon_batches
SET valid_from = (template ->> 'valid_from')::timestamptz, valid_to = (template ->> 'valid_to')::timestamptz;
ALTER TABLE promotion.coupon_batches FORCE ROW LEVEL SECURITY;

ALTER TABLE promotion.coupons ADD COLUMN disabled_by_batch boolean NOT NULL DEFAULT false;

GRANT UPDATE (name, template, status, version, updated_at, valid_from, valid_to) ON promotion.coupon_batches TO crm_app;
GRANT DELETE ON promotion.coupon_batches TO crm_app;
GRANT UPDATE (disabled_by_batch) ON promotion.coupons TO crm_app;
