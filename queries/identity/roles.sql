-- Nhóm quyền (kế hoạch M1, Task M1-56; ADR-50). Mọi câu chạy trong tenancy.WithTenant (RLS).
-- Thứ tự khóa ADR-46 nhóm 2: users → roles → role_permissions → staff_access. Sửa nhóm chỉ khóa dòng roles (FOR UPDATE)
-- rồi đổi role_permissions.

-- name: LockRoleNames :exec
-- Khóa tư vấn theo tenant cho đổi tên vai trò (database không có ràng buộc tên duy nhất; tên so không
-- phân biệt hoa thường trong mã Go). Lấy trước mọi khóa dòng; chỉ đường này lấy, nên không khóa chéo.
SELECT pg_advisory_xact_lock(hashtextextended('identity.roles.name:' || current_setting('app.tenant_id'), 0));

-- name: LockRole :one
SELECT id, key, name, status, customized, version
FROM identity.roles
WHERE id = @id
FOR UPDATE;

-- name: UpdateRoleRow :one
UPDATE identity.roles SET name = @name, customized = true, version = version + 1
WHERE id = @id
RETURNING version;

-- name: DeleteRolePermission :exec
DELETE FROM identity.role_permissions
WHERE role_id = @role_id AND permission = @permission;

-- name: ShareLockRole :one
-- SetAccess: khóa FOR SHARE nhóm được gán, sau khi đã khóa users, rồi đọc trạng thái.
SELECT status
FROM identity.roles
WHERE id = @id
FOR SHARE;

-- name: LockRolesByKey :many
-- Khởi tạo lại bảng tích: khóa các nhóm có cột theo id tăng dần trước khi đọc quyền và tính lại.
SELECT id
FROM identity.roles
WHERE key = ANY(@keys::text[])
ORDER BY id
FOR UPDATE;

-- name: ResetRoleRow :exec
-- Nhóm về quyền mẫu: bỏ cờ customized để các lần đồng bộ sau lại thêm quyền mới.
UPDATE identity.roles SET customized = false, version = version + 1
WHERE id = @id;
