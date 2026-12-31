-- Kênh "zalo" cho đơn lên từ hội thoại Zalo OA (trước đó bị ghi nhầm "facebook"). Pha mở rộng như 0885: chỉ nới CHECK
-- kênh của ord.orders và kênh được dùng của mã giảm giá, giữ đủ giá trị cũ; NOT VALID rồi VALIDATE.

-- +goose Up
ALTER TABLE ord.orders
    DROP CONSTRAINT orders_channel_check,
    ADD CONSTRAINT orders_channel_check CHECK (channel IN ('facebook', 'zalo', 'web', 'manual', 'store')) NOT VALID;
ALTER TABLE ord.orders VALIDATE CONSTRAINT orders_channel_check;
ALTER TABLE promotion.coupons
    DROP CONSTRAINT coupons_channels_check,
    ADD CONSTRAINT coupons_channels_check
        CHECK (channels <@ ARRAY['facebook', 'zalo', 'web', 'manual', 'store']::text[]) NOT VALID;
ALTER TABLE promotion.coupons VALIDATE CONSTRAINT coupons_channels_check;
