-- Ảnh đại diện Page trên tài khoản kênh (Task 561, rà UI 29/11 U2; mockup ux-2911 mục 1). Pha MỞ RỘNG trên bảng của
-- M4 (chủ channel): một cột NULL, kiểm độ dài, quyền ghi cột cho crm_app; view channel.channel_accounts_v không đổi
-- (module khác không dùng ảnh).
-- - channel.channel_accounts.picture_url: URL https ảnh 128 px trên máy chủ tệp của Meta, không token (adapter đã
--   kiểm tên máy, bỏ URL có access_token); ghi lúc nối và nối lại (UpsertAccount). NULL: chưa có hay Meta không trả.

-- +goose Up
ALTER TABLE channel.channel_accounts
    ADD COLUMN picture_url text NULL CHECK (picture_url IS NULL OR (picture_url <> '' AND length(picture_url) <= 2048));
GRANT UPDATE (picture_url) ON channel.channel_accounts TO crm_app;
