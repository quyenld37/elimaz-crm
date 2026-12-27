-- Tài khoản đăng nhập của nhân viên (PQ-8, ADR-53). Mọi câu chạy trong tenancy.WithTenant (RLS). Thứ tự khóa ADR-46:
-- users → user_credentials → user_devices → user_sessions.

-- name: InsertStaffAccount :one
INSERT INTO identity.users (tenant_id, username, display_name)
VALUES (@tenant_id, @username::citext, @display_name)
RETURNING id;

-- name: AddUsernameRoute :exec
SELECT platform.put_tenant_route('staff_username', @username::text);

-- name: SetUsername :execrows
-- Chỉ chủ bảng chạy được (crm_app không có UPDATE trên username); 0 dòng: người này đã có tên khác.
UPDATE identity.users SET username = @username::citext
WHERE id = @id AND username IS NULL;

-- name: PutPassword :exec
-- Đặt mật khẩu mới và xóa bộ đếm, khóa tạm chung.
INSERT INTO identity.user_credentials AS c (tenant_id, user_id, password_hash, updated_at)
VALUES (@tenant_id, @user_id, @password_hash, @now)
ON CONFLICT (tenant_id, user_id) DO UPDATE
SET password_hash = EXCLUDED.password_hash, failed_count = 0, first_failed_at = NULL, locked_until = NULL,
    updated_at = EXCLUDED.updated_at;

-- name: ReplacePassword :execrows
-- Người dùng tự đổi: chỉ khi mật khẩu đang lưu vẫn là chuỗi vừa so. 0 dòng: vừa bị người khác đổi.
UPDATE identity.user_credentials
SET password_hash = @new_hash, failed_count = 0, first_failed_at = NULL, locked_until = NULL, updated_at = @now
WHERE user_id = @user_id AND password_hash = @old_hash;

-- name: DeleteUserDevices :exec
-- Mọi máy quen của một người, trừ mã keep_hash khi có; khóa theo id tăng dần.
DELETE FROM identity.user_devices
WHERE id IN (
    SELECT d.id FROM identity.user_devices AS d
    WHERE d.user_id = @user_id AND d.code_hash IS DISTINCT FROM sqlc.narg(keep_hash)::bytea
    ORDER BY d.id
    FOR UPDATE
);

-- name: ClearDeviceAttempts :exec
UPDATE identity.user_devices SET failed_count = 0, first_failed_at = NULL, locked_until = NULL
WHERE user_id = @user_id AND code_hash = @code_hash;

-- name: GetAccount :one
SELECT coalesce(username::text, '')::text AS username, display_name, coalesce(email::text, '')::text AS email,
       coalesce(phone, '')::text AS phone
FROM identity.users
WHERE id = @id;

-- name: UpdateAccount :exec
UPDATE identity.users
SET display_name = @display_name, email = nullif(@email::text, '')::citext, phone = nullif(@phone::text, '')
WHERE id = @id;

-- name: MoveStaffRoute :exec
SELECT platform.move_staff_route(@old_email::text, @new_email::text);
