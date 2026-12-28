-- Xét đơn của CTV bằng một hàm, chạy lại ở mọi mốc (docs/plan/ky-thuat/ctv-chong-gian-lan.md, PR CTV-7).
--   - ord.order_ship_addresses_v: địa chỉ giao của đơn, tách khỏi ord.orders_v để nơi khác không nhận thêm dữ liệu cá
--     nhân; chỉ `affiliate` đọc để so người nhận. Cập nhật docs/views.md cùng commit.
--   - returns_replacement_order: tìm đơn gốc của đơn đổi. Không CONCURRENTLY: như 0509, 0547, CRM chưa chạy dữ liệu thật.
--   - affiliate_attributions: judged_key, judged_amount là dữ kiện (băm sha256, tổng tiền) người đã xem khi bấm Cho tính;
--     from_original: trạng thái hiện tại chỉ do đơn gốc của đơn đổi; judged_at: lượt duyệt xét gần nhất, để xoay vòng.
--   - review_reason thêm buyer_is_affiliate, buyer_total; giá trị cũ giữ cho dòng cũ.

-- +goose Up
CREATE VIEW ord.order_ship_addresses_v WITH (security_invoker = true) AS
SELECT tenant_id,
       id                                             AS order_id,
       coalesce(ship_address ->> 'provinceCode', '')  AS province_code,
       coalesce(ship_address ->> 'wardCode', '')      AS ward_code,
       coalesce(ship_address ->> 'line', '')          AS street
FROM ord.orders;
GRANT SELECT ON ord.order_ship_addresses_v TO crm_app;

CREATE INDEX returns_replacement_order ON ord.returns (tenant_id, replacement_order_id)
    WHERE replacement_order_id IS NOT NULL;

ALTER TABLE affiliate.affiliate_attributions
    ADD COLUMN judged_key bytea CHECK (octet_length(judged_key) = 32),
    ADD COLUMN judged_amount bigint CHECK (judged_amount BETWEEN 0 AND 9007199254740991),
    ADD COLUMN from_original boolean NOT NULL DEFAULT false,
    ADD COLUMN judged_at timestamptz,
    ADD CONSTRAINT affiliate_attributions_judged_check CHECK ((judged_key IS NULL) = (judged_amount IS NULL));

-- contract: nới danh sách lý do, bản đang chạy không ghi giá trị mới
ALTER TABLE affiliate.affiliate_attributions DROP CONSTRAINT affiliate_attributions_review_reason_check;
ALTER TABLE affiliate.affiliate_attributions
    ADD CONSTRAINT affiliate_attributions_review_reason_check CHECK (
        review_reason IN ('', 'self_purchase', 'same_address', 'burst', 'manual', 'seller_not_enrolled',
                          'buyer_is_affiliate', 'buyer_total')
    ) NOT VALID;
ALTER TABLE affiliate.affiliate_attributions VALIDATE CONSTRAINT affiliate_attributions_review_reason_check;
