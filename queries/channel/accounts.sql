-- Tài khoản kênh (kế hoạch M4, Task 145). Mọi câu chạy trong tx tenant của bên gọi (RLS). Không câu đọc nào trả
-- credential_enc ngoài GetCredentials.

-- name: GetAccount :one
SELECT id, tenant_id, seller_id, channel, external_id, name, token_kind, status, status_reason, send_mode,
    human_agent_enabled, subscribed_fields, token_checked_at, last_webhook_at, last_feed_at, blocked_until, version, live_since,
    picture_url
FROM channel.channel_accounts
WHERE id = @id;

-- name: LockAccount :one
-- Khóa dòng trước khi so version (ADR-46 nhóm 3, bảng đầu nhóm).
SELECT id, tenant_id, seller_id, channel, external_id, name, token_kind, status, status_reason, send_mode,
    human_agent_enabled, subscribed_fields, token_checked_at, last_webhook_at, last_feed_at, blocked_until, version, live_since,
    picture_url
FROM channel.channel_accounts
WHERE id = @id
FOR UPDATE;

-- name: GetAccountByExternal :one
SELECT id, tenant_id, seller_id, channel, external_id, name, token_kind, status, status_reason, send_mode,
    human_agent_enabled, subscribed_fields, token_checked_at, last_webhook_at, last_feed_at, blocked_until, version, live_since,
    picture_url
FROM channel.channel_accounts
WHERE channel = @channel AND external_id = @external_id;

-- name: ListAccounts :many
-- all_accounts = true: mọi tài khoản; không thì chỉ các id trong ids (rỗng → không dòng nào).
SELECT id, tenant_id, seller_id, channel, external_id, name, token_kind, status, status_reason, send_mode,
    human_agent_enabled, subscribed_fields, token_checked_at, last_webhook_at, last_feed_at, blocked_until, version, live_since,
    picture_url
FROM channel.channel_accounts
WHERE @all_accounts::boolean OR id = ANY(@ids::uuid[])
ORDER BY name, id;

-- name: GetCredentials :one
SELECT tenant_id, credential_enc, credential_kid
FROM channel.channel_accounts
WHERE id = @id;

-- name: SetCredentials :execrows
UPDATE channel.channel_accounts
SET credential_enc = @credential_enc, credential_kid = @credential_kid, token_kind = @token_kind, updated_at = now()
WHERE id = @id;

-- name: ClearCredentials :execrows
UPDATE channel.channel_accounts
SET credential_enc = NULL, credential_kid = NULL, token_kind = NULL, refresh_enc = NULL, refresh_kid = NULL,
    access_expires_at = NULL, refresh_expires_at = NULL, updated_at = now()
WHERE id = @id;

-- name: SetSendMode :one
-- Chỉ dùng cho về read_only (M7: bật gửi qua SwitchSendMode): live_since về NULL.
UPDATE channel.channel_accounts
SET send_mode = @send_mode, live_since = NULL, version = version + 1, updated_at = now()
WHERE id = @id
RETURNING version;

-- name: SwitchSendMode :execrows
-- Đổi chế độ gửi có điều kiện chế độ nguồn (0 dòng: không đúng chế độ nguồn). Sang enabled đặt live_since = now (mốc
-- của bên gọi); sang read_only đặt NULL.
UPDATE channel.channel_accounts
SET send_mode = @to_mode,
    live_since = CASE WHEN @to_mode::text = 'enabled' THEN @now::timestamptz ELSE NULL END,
    version = version + 1, updated_at = @now::timestamptz
WHERE id = @id AND send_mode = @from_mode;

-- name: SetHumanAgent :one
UPDATE channel.channel_accounts
SET human_agent_enabled = @human_agent_enabled, version = version + 1, updated_at = now()
WHERE id = @id
RETURNING version;

-- name: MarkStatus :execrows
-- Chỉ ghi khi trạng thái hay lý do khác hiện tại (changed = 1 dòng).
UPDATE channel.channel_accounts
SET status = @status, status_reason = sqlc.narg('status_reason')::text, updated_at = now()
WHERE id = @id
  AND (status <> @status OR status_reason IS DISTINCT FROM sqlc.narg('status_reason')::text);

-- name: NoteBlockedUntil :execrows
-- Chỉ dời mốc chặn gửi về sau, không rút ngắn (GREATEST bỏ qua NULL).
UPDATE channel.channel_accounts
SET blocked_until = GREATEST(blocked_until, @until::timestamptz), updated_at = now()
WHERE id = @id;

-- name: GetBlockedUntil :one
SELECT blocked_until
FROM channel.channel_accounts
WHERE id = @id;

-- name: NoteInbound :execrows
-- Ghi mốc webhook (và mốc feed khi feed) tối đa mỗi phút một lần mỗi cột: một câu có điều kiện, không đọc ra Go rồi
-- ghi lại; mốc cũ hơn không đè mốc mới. cutoff = at - 1 phút (Go tính).
UPDATE channel.channel_accounts
SET last_webhook_at = CASE WHEN coalesce(last_webhook_at < sqlc.arg(cutoff)::timestamptz, true)
        THEN sqlc.arg(at)::timestamptz ELSE last_webhook_at END,
    last_feed_at = CASE WHEN sqlc.arg(feed)::boolean AND coalesce(last_feed_at < sqlc.arg(cutoff)::timestamptz, true)
        THEN sqlc.arg(at)::timestamptz ELSE last_feed_at END
WHERE id = sqlc.arg(id)
  AND (coalesce(last_webhook_at < sqlc.arg(cutoff)::timestamptz, true)
       OR (sqlc.arg(feed)::boolean AND coalesce(last_feed_at < sqlc.arg(cutoff)::timestamptz, true)));

-- name: UpsertAccount :one
-- Kết nối Page (Task 149): mới → read_only, active (mặc định của bảng); đã có → đổi tên, ảnh (Task 561), về active,
-- xóa lý do; giữ seller_id. Đang disconnected thì về read_only, live_since NULL, version + 1 nếu đang enabled (nối lại
-- không tự gửi thật; Page chỉ hỏng token thì giữ send_mode, version). inserted = true khi là dòng mới. Khóa dòng (ADR-46 nhóm 3).
INSERT INTO channel.channel_accounts AS a (tenant_id, seller_id, channel, external_id, name, picture_url)
VALUES (@tenant_id, @seller_id, @channel, @external_id, @name, sqlc.narg('picture_url')::text)
ON CONFLICT (tenant_id, channel, external_id) DO UPDATE
SET name = EXCLUDED.name, picture_url = EXCLUDED.picture_url, status = 'active', status_reason = NULL, updated_at = now(),
    send_mode = CASE WHEN a.status = 'disconnected' THEN 'read_only' ELSE a.send_mode END,
    live_since = CASE WHEN a.status = 'disconnected' THEN NULL ELSE a.live_since END,
    version = CASE WHEN a.status = 'disconnected' AND a.send_mode = 'enabled' THEN a.version + 1 ELSE a.version END
RETURNING a.id, (a.xmax = 0) AS inserted;

-- name: SetSubscribedFields :execrows
UPDATE channel.channel_accounts
SET subscribed_fields = @subscribed_fields, updated_at = now()
WHERE id = @id;

-- name: SetAccountPicture :execrows
-- Làm mới ảnh Page khi kiểm sức khỏe (Task 605); không tăng version, không đổi trạng thái.
UPDATE channel.channel_accounts
SET picture_url = @picture_url::text, updated_at = now()
WHERE id = @id;

-- name: SetTokenChecked :execrows
-- Mốc kiểm sức khỏe gần nhất (Task 150); không tăng version.
UPDATE channel.channel_accounts
SET token_checked_at = @checked_at, updated_at = now()
WHERE id = @id;

-- name: SetRefreshToken :execrows
-- Refresh token mã hóa và hai mốc hết hạn của OA (Task 673); access token ghi bằng SetCredentials cùng tx.
UPDATE channel.channel_accounts
SET refresh_enc = @refresh_enc, refresh_kid = @refresh_kid, access_expires_at = @access_expires_at,
    refresh_expires_at = @refresh_expires_at, updated_at = now()
WHERE id = @id;

-- name: GetRefreshToken :one
SELECT tenant_id, refresh_enc, refresh_kid, access_expires_at
FROM channel.channel_accounts
WHERE id = @id;

-- name: ListTokenRefreshDue :many
-- Tài khoản chưa ngắt của shop có access token hết hạn trước @before (lịch channel.token_refresh, Task 673).
SELECT id, tenant_id, channel, access_expires_at::timestamptz AS access_expires_at
FROM channel.channel_accounts
WHERE access_expires_at IS NOT NULL AND access_expires_at < @before AND refresh_enc IS NOT NULL
  AND status <> 'disconnected'
ORDER BY id;
