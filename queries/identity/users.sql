-- Người dùng và quyền theo phạm vi (kế hoạch M0, Task 7). Mọi câu chạy trong tenancy.WithTenant (RLS).

-- name: GetUserByEmail :one
SELECT id, coalesce(email::text, '')::text AS email, status
FROM identity.users
WHERE email = @email::citext;

-- name: ListUserPermissions :many
-- Quyền hiệu lực của một nhân viên (view staff_permissions_v, ADR-50) kèm kho, Page của người đó (NULL: không giới hạn).
SELECT DISTINCT permission, warehouse_ids, page_ids
FROM identity.staff_permissions_v
WHERE user_id = @user_id
ORDER BY permission;

-- name: StaffRoleKey :one
-- Khóa nhóm của một nhân viên; không dòng: chưa xếp nhóm (giới hạn xem đơn, PR PQ-5).
SELECT r.key
FROM identity.staff_access AS a
JOIN identity.roles AS r ON r.tenant_id = a.tenant_id AND r.id = a.role_id
WHERE a.user_id = @user_id;

-- name: AddRolePermission :exec
INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
VALUES (@tenant_id, @role_id, @permission)
ON CONFLICT DO NOTHING;

-- name: UpsertUser :one
-- Seed (chủ bảng): user theo email; chạy lại thì giữ nguyên trạng thái, trả mã cũ.
INSERT INTO identity.users (tenant_id, email, display_name)
VALUES (@tenant_id, @email::citext, @display_name)
ON CONFLICT (tenant_id, email) DO UPDATE SET display_name = EXCLUDED.display_name
RETURNING id;

-- name: PutStaffAccess :exec
-- Xếp nhóm và kho của một nhân viên (một dòng mỗi người). page_ids về NULL: người đã xếp nhóm thấy mọi Page.
INSERT INTO identity.staff_access AS a (tenant_id, user_id, role_id, warehouse_ids, own_permissions, updated_by)
VALUES (@tenant_id, @user_id, sqlc.narg(role_id), sqlc.narg(warehouse_ids)::uuid[], NULL, sqlc.narg(updated_by))
ON CONFLICT (tenant_id, user_id) DO UPDATE
SET role_id = EXCLUDED.role_id, warehouse_ids = EXCLUDED.warehouse_ids, page_ids = NULL,
    -- Đổi nhóm thì bỏ quyền riêng; chỉ đổi kho thì quyền riêng còn nguyên.
    own_permissions = CASE WHEN a.role_id IS NOT DISTINCT FROM EXCLUDED.role_id THEN a.own_permissions END,
    updated_by = EXCLUDED.updated_by, updated_at = now();

-- name: GetUserByID :one
-- Nhân viên theo mã (worker nạp lại người tạo một lần chạy nền, kế hoạch M6 Task 235): trạng thái và email đọc lúc chạy.
SELECT id, tenant_id, coalesce(email::text, '')::text AS email, status
FROM identity.users
WHERE id = @id;
