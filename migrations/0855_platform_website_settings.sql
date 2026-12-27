-- Cài đặt của từng website (WS-4, docs/plan/ky-thuat/website-may-chu.md): thông tin ở chân trang và trang chính sách.
-- - Một dòng mỗi website, tạo ở lần lưu đầu; chưa có dòng là chưa nhập gì (version 0). Ô trống là chuỗi rỗng (ngày cấp:
--   NULL), website ẩn ô đó. Luật link, email kiểm ở websites.SaveSettings.
-- - Thứ tự khóa: nhóm 1 ADR-46, sau platform.websites; chỉ khóa dòng của một website.
--
-- Đường lùi: bản ứng dụng cũ không biết bảng này, chạy bình thường.

-- +goose Up
CREATE TABLE platform.website_settings (
    tenant_id      uuid NOT NULL REFERENCES platform.tenants (id),
    website_id     uuid NOT NULL,
    hotline        text NOT NULL CHECK (char_length(hotline) <= 300),
    email          text NOT NULL CHECK (char_length(email) <= 300),
    support_hours  text NOT NULL CHECK (char_length(support_hours) <= 300),
    zalo_url       text NOT NULL CHECK (char_length(zalo_url) <= 300),
    facebook_url   text NOT NULL CHECK (char_length(facebook_url) <= 300),
    instagram_url  text NOT NULL CHECK (char_length(instagram_url) <= 300),
    tiktok_url     text NOT NULL CHECK (char_length(tiktok_url) <= 300),
    household      boolean NOT NULL,
    business_name  text NOT NULL CHECK (char_length(business_name) <= 300),
    tax_code       text NOT NULL CHECK (char_length(tax_code) <= 300),
    registered_on  date,
    registered_at  text NOT NULL CHECK (char_length(registered_at) <= 300),
    address        text NOT NULL CHECK (char_length(address) <= 300),
    representative text NOT NULL CHECK (char_length(representative) <= 300),
    moit_url       text NOT NULL CHECK (char_length(moit_url) <= 300),
    version        int NOT NULL DEFAULT 1,
    updated_by     uuid NOT NULL,
    updated_at     timestamptz NOT NULL,
    PRIMARY KEY (tenant_id, website_id),
    FOREIGN KEY (tenant_id, website_id) REFERENCES platform.websites (tenant_id, id)
);
SELECT platform.enable_tenant_rls('platform.website_settings');
GRANT SELECT, INSERT, UPDATE ON platform.website_settings TO crm_app;
