-- Đăng nhập bằng mật khẩu, máy quen, phiên (PQ-7, ADR-53). Mọi câu chạy trong tenancy.WithTenant (RLS). Mốc giờ do bên
-- gọi đưa vào (@now) để cả luồng dùng một đồng hồ. Thứ tự khóa ADR-46: users → user_credentials → user_devices →
-- user_sessions.

-- name: GetLoginUser :one
-- password_hash rỗng: chưa đặt mật khẩu.
SELECT u.id, u.status, coalesce(c.password_hash, '')::text AS password_hash
FROM identity.users AS u
LEFT JOIN identity.user_credentials AS c ON c.tenant_id = u.tenant_id AND c.user_id = u.id
WHERE u.username = @username::citext;

-- name: GetLoginDevice :one
-- Máy quen còn hạn của đúng người này.
SELECT id, (locked_until IS NOT NULL AND locked_until > @now::timestamptz)::boolean AS locked
FROM identity.user_devices
WHERE user_id = @user_id AND code_hash = @code_hash AND expires_at > @now::timestamptz;

-- name: CountCredentialAttempt :one
-- Tính trước một lần thử rồi mới băm. Khóa còn hạn: chỉ tăng số đếm, không kéo dài khóa. Khóa hết hạn hay cửa sổ đã qua:
-- đếm lại từ 1. Lần thứ @max_attempts đặt khóa và vẫn được xét. Lần được xét: locked_until NULL, hoặc failed_count đúng
-- bằng @max_attempts.
UPDATE identity.user_credentials AS c SET
    failed_count = CASE
        WHEN c.locked_until > @now::timestamptz THEN least(c.failed_count + 1, 1000000)
        WHEN c.locked_until IS NOT NULL OR c.first_failed_at IS NULL OR c.first_failed_at <= @window_start::timestamptz THEN 1
        ELSE c.failed_count + 1 END,
    first_failed_at = CASE
        WHEN c.locked_until > @now::timestamptz THEN c.first_failed_at
        WHEN c.locked_until IS NOT NULL OR c.first_failed_at IS NULL OR c.first_failed_at <= @window_start::timestamptz THEN @now::timestamptz
        ELSE c.first_failed_at END,
    locked_until = CASE
        WHEN c.locked_until > @now::timestamptz THEN c.locked_until
        WHEN c.locked_until IS NOT NULL OR c.first_failed_at IS NULL OR c.first_failed_at <= @window_start::timestamptz THEN NULL
        WHEN c.failed_count + 1 >= @max_attempts::integer THEN @lock_until::timestamptz END
WHERE c.user_id = @user_id
RETURNING c.failed_count, c.locked_until;

-- name: CountDeviceAttempt :one
-- Như CountCredentialAttempt trên bộ đếm riêng của một máy quen.
UPDATE identity.user_devices AS c SET
    failed_count = CASE
        WHEN c.locked_until > @now::timestamptz THEN least(c.failed_count + 1, 1000000)
        WHEN c.locked_until IS NOT NULL OR c.first_failed_at IS NULL OR c.first_failed_at <= @window_start::timestamptz THEN 1
        ELSE c.failed_count + 1 END,
    first_failed_at = CASE
        WHEN c.locked_until > @now::timestamptz THEN c.first_failed_at
        WHEN c.locked_until IS NOT NULL OR c.first_failed_at IS NULL OR c.first_failed_at <= @window_start::timestamptz THEN @now::timestamptz
        ELSE c.first_failed_at END,
    locked_until = CASE
        WHEN c.locked_until > @now::timestamptz THEN c.locked_until
        WHEN c.locked_until IS NOT NULL OR c.first_failed_at IS NULL OR c.first_failed_at <= @window_start::timestamptz THEN NULL
        WHEN c.failed_count + 1 >= @max_attempts::integer THEN @lock_until::timestamptz END
WHERE c.id = @id
RETURNING c.failed_count, c.locked_until;

-- name: LockLoginUser :one
-- Mọi chỗ tạo phiên, đổi mật khẩu, khóa tài khoản khóa dòng này trước.
SELECT status FROM identity.users WHERE id = @id FOR NO KEY UPDATE;

-- name: ClearCredentialAttempts :execrows
-- Đăng nhập đúng ở đường thường. 0 dòng: mật khẩu vừa bị đổi, hoặc người khác vừa làm khóa → coi là thất bại.
-- password_hash = @new_hash: băm lại bằng thông số mới (bằng chuỗi cũ khi không cần).
UPDATE identity.user_credentials
SET failed_count = 0, first_failed_at = NULL, locked_until = NULL, password_hash = @new_hash
WHERE user_id = @user_id AND password_hash = @password_hash
  AND locked_until IS NOT DISTINCT FROM sqlc.narg(locked_until)::timestamptz;

-- name: GetPasswordHash :one
SELECT password_hash FROM identity.user_credentials WHERE user_id = @user_id;

-- name: RenewLoginDevice :execrows
-- Đăng nhập đúng ở đường máy quen: xóa bộ đếm của máy, gia hạn. 0 dòng: máy đã bị xóa hay vừa bị khóa → thất bại.
UPDATE identity.user_devices
SET failed_count = 0, first_failed_at = NULL, locked_until = NULL, last_used_at = @now, expires_at = @expires_at
WHERE id = @id AND locked_until IS NOT DISTINCT FROM sqlc.narg(locked_until)::timestamptz;

-- name: DeviceCodeExists :one
-- Mã trình duyệt gửi lên có đang là máy quen của ai trong shop không (hai người dùng chung một máy).
SELECT EXISTS (
    SELECT 1 FROM identity.user_devices WHERE code_hash = @code_hash AND expires_at > @now::timestamptz
)::boolean;

-- name: PutDevice :one
INSERT INTO identity.user_devices AS d (tenant_id, user_id, code_hash, created_at, last_used_at, expires_at)
VALUES (@tenant_id, @user_id, @code_hash, @now, @now, @expires_at)
ON CONFLICT (tenant_id, code_hash, user_id) DO UPDATE
SET failed_count = 0, first_failed_at = NULL, locked_until = NULL, last_used_at = EXCLUDED.last_used_at,
    expires_at = EXCLUDED.expires_at
RETURNING d.id;

-- name: EvictDevices :exec
-- Giữ máy vừa dùng (@keep_id) và @others máy dùng gần nhất khác.
DELETE FROM identity.user_devices AS d
WHERE d.user_id = @user_id AND d.id <> @keep_id AND d.id NOT IN (
    SELECT k.id FROM identity.user_devices AS k
    WHERE k.user_id = @user_id AND k.id <> @keep_id
    ORDER BY k.last_used_at DESC, k.id DESC
    LIMIT @others
);

-- name: RevokeReplacedSessions :exec
-- Trong một lượt theo id: phiên cũ của trình duyệt (@old_hash, kể cả của người khác cùng shop) và phiên còn sống của
-- người này ngoài @others phiên dùng gần nhất.
UPDATE identity.user_sessions AS s
SET revoked_at = @now::timestamptz, revoke_reason = CASE WHEN s.token_hash = @old_hash THEN 'replaced' ELSE 'limit' END
WHERE s.id IN (
    SELECT v.id FROM identity.user_sessions AS v
    WHERE v.revoked_at IS NULL AND (v.token_hash = @old_hash OR (
        v.user_id = @user_id AND v.expires_at > @now::timestamptz AND v.last_seen_at > @idle_since::timestamptz AND v.id NOT IN (
            SELECT k.id FROM identity.user_sessions AS k
            WHERE k.user_id = @user_id AND k.revoked_at IS NULL AND k.token_hash <> @old_hash
              AND k.expires_at > @now::timestamptz AND k.last_seen_at > @idle_since::timestamptz
            ORDER BY k.last_seen_at DESC, k.id DESC
            LIMIT @others
        )))
    ORDER BY v.id
    FOR UPDATE
);

-- name: InsertSession :one
INSERT INTO identity.user_sessions (tenant_id, user_id, token_hash, ip, created_at, last_seen_at, expires_at)
VALUES (@tenant_id, @user_id, @token_hash, nullif(@ip::text, '')::inet, @now, @now, @expires_at)
RETURNING id;

-- name: GetLiveSession :one
SELECT id, user_id, last_seen_at
FROM identity.user_sessions
WHERE token_hash = @token_hash AND revoked_at IS NULL
  AND expires_at > @now::timestamptz AND last_seen_at > @idle_since::timestamptz;

-- name: TouchSession :exec
-- Có điều kiện: nhiều yêu cầu cùng lúc của một phiên chỉ ghi một lần.
UPDATE identity.user_sessions SET last_seen_at = @now::timestamptz
WHERE id = @id AND revoked_at IS NULL AND last_seen_at <= @stale_before::timestamptz;

-- name: ListOnlineStaff :many
-- Người có phiên còn sống vừa dùng trong @minutes phút (chia hội thoại cho người đang mở CRM).
SELECT DISTINCT user_id
FROM identity.user_sessions
WHERE revoked_at IS NULL
  AND expires_at > now()
  AND last_seen_at > now() - make_interval(mins => @minutes::int);

-- name: ListLiveSessions :many
SELECT id, coalesce(host(ip), '')::text AS ip, created_at, last_seen_at, expires_at
FROM identity.user_sessions
WHERE user_id = @user_id AND revoked_at IS NULL
  AND expires_at > @now::timestamptz AND last_seen_at > @idle_since::timestamptz
ORDER BY last_seen_at DESC, id DESC;

-- name: RevokeSession :execrows
UPDATE identity.user_sessions SET revoked_at = @now::timestamptz, revoke_reason = @reason::text
WHERE id = @id AND user_id = @user_id AND revoked_at IS NULL;

-- name: RevokeUserSessions :execrows
-- Mọi phiên của một người, trừ except_id khi có; khóa theo id tăng dần.
UPDATE identity.user_sessions SET revoked_at = @now::timestamptz, revoke_reason = @reason::text
WHERE id IN (
    SELECT s.id FROM identity.user_sessions AS s
    WHERE s.user_id = @user_id AND s.revoked_at IS NULL AND s.id IS DISTINCT FROM sqlc.narg(except_id)::uuid
    ORDER BY s.id
    FOR UPDATE
);

-- name: InsertLoginAttempt :exec
INSERT INTO identity.login_attempts (tenant_id, user_id, outcome, known_device, ip, created_at)
VALUES (@tenant_id, @user_id, @outcome, @known_device, nullif(@ip::text, '')::inet, @now);

-- name: DeleteOldSessions :execrows
-- Phiên hết hạn (7 ngày từ lúc đăng nhập) quá @before; khóa theo id tăng dần, bỏ qua dòng đang bị khóa.
DELETE FROM identity.user_sessions
WHERE id IN (
    SELECT s.id FROM identity.user_sessions AS s
    WHERE s.expires_at <= @before::timestamptz
    ORDER BY s.id
    LIMIT @max_rows
    FOR UPDATE SKIP LOCKED
);

-- name: DeleteExpiredDevices :execrows
DELETE FROM identity.user_devices
WHERE id IN (
    SELECT d.id FROM identity.user_devices AS d
    WHERE d.expires_at <= @before::timestamptz
    ORDER BY d.id
    LIMIT @max_rows
    FOR UPDATE SKIP LOCKED
);
