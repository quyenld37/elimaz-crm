-- Mở gửi từng Page cùng lúc bật tự động; không bắn tự động ngược (kế hoạch M7, Task 267 / M7-22; MO03, MO06, Q16).
-- Pha MỞ RỘNG trên bảng của M4 (chủ channel, Q-X2): một cột NULL, một giá trị CHECK thêm (giữ đủ giá trị cũ), view thêm
-- cột ở cuối.
-- - channel.channel_accounts.live_since: lúc Page được mở gửi qua goLivePage (NULL: chưa qua mở gửi, hay đã trả về chỉ
--   xem; Page bật gửi từ trước M7 cũng NULL và không bị cổng này chặn). Cổng automation.Run: sự kiện xảy ra trước
--   live_since → lượt skipped_before_live, không tạo lệnh.
-- - conversation.automation_runs.outcome: thêm skipped_before_live.
-- - channel.channel_accounts_v: thêm live_since sau cột cuối (updated_at); docs/views.md cùng commit (R13, B3-2).

-- +goose Up
ALTER TABLE channel.channel_accounts ADD COLUMN live_since timestamptz NULL;
GRANT UPDATE (live_since) ON channel.channel_accounts TO crm_app;

ALTER TABLE conversation.automation_runs
    DROP CONSTRAINT automation_runs_outcome_check,
    ADD CONSTRAINT automation_runs_outcome_check CHECK (outcome IN ('enqueued', 'done', 'failed', 'dropped',
        'skipped_stale', 'skipped_dnc', 'skipped_limit', 'skipped_policy', 'skipped_read_only', 'skipped_live',
        'skipped_before_live'));

CREATE OR REPLACE VIEW channel.channel_accounts_v WITH (security_invoker = true) AS
SELECT id, tenant_id, seller_id, channel, external_id, name, token_kind, status, status_reason, send_mode,
    human_agent_enabled, subscribed_fields, token_checked_at, last_webhook_at, last_feed_at, blocked_until, version,
    created_at, updated_at, live_since
FROM channel.channel_accounts;
