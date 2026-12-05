-- Token có làm mới của OA Zalo (giao việc 04/12/2026, Task 673). Pha mở rộng, không thu hẹp gì:
-- (a) channel.channel_accounts thêm refresh token mã hóa (refresh_enc, refresh_kid; AAD theo dòng, cột refresh_enc) và
--     hai mốc hết hạn (access_expires_at, refresh_expires_at); NULL với Page Facebook (token không làm mới).
-- (b) token_kind nhận thêm 'zalo_oa' (giữ 'page_user', 'system_user' của 0401).
-- (c) Chỉ mục một phần cho lịch làm mới: tài khoản có mốc hết hạn access token.

-- +goose Up
ALTER TABLE channel.channel_accounts
    ADD COLUMN refresh_enc bytea,
    ADD COLUMN refresh_kid text,
    ADD COLUMN access_expires_at timestamptz,
    ADD COLUMN refresh_expires_at timestamptz,
    DROP CONSTRAINT channel_accounts_token_kind_check,
    ADD CONSTRAINT channel_accounts_token_kind_check CHECK (token_kind IN ('page_user', 'system_user', 'zalo_oa'));

CREATE INDEX channel_accounts_access_expires ON channel.channel_accounts (access_expires_at)
    WHERE access_expires_at IS NOT NULL;

GRANT UPDATE (refresh_enc, refresh_kid, access_expires_at, refresh_expires_at) ON channel.channel_accounts TO crm_app;
