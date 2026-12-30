-- Kênh "store" (Cửa hàng) cho hóa đơn bán tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-1). Pha mở rộng:
-- chỉ nới CHECK kênh của ord.orders (0117) và kênh được dùng của mã giảm giá (0206), giữ đủ ba giá trị cũ. CHECK mới thêm
-- NOT VALID rồi VALIDATE như 0540, để VALIDATE chỉ giữ SHARE UPDATE EXCLUSIVE.

-- +goose Up
ALTER TABLE ord.orders
    DROP CONSTRAINT orders_channel_check,
    ADD CONSTRAINT orders_channel_check CHECK (channel IN ('facebook', 'web', 'manual', 'store')) NOT VALID;
ALTER TABLE ord.orders VALIDATE CONSTRAINT orders_channel_check;
ALTER TABLE promotion.coupons
    DROP CONSTRAINT coupons_channels_check,
    ADD CONSTRAINT coupons_channels_check
        CHECK (channels <@ ARRAY['facebook', 'web', 'manual', 'store']::text[]) NOT VALID;
ALTER TABLE promotion.coupons VALIDATE CONSTRAINT coupons_channels_check;
