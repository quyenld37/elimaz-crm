-- Quản lý nhân viên và vai trò mẫu (kế hoạch M1, Task M1-26). Mọi câu chạy trong tenancy.WithTenant (RLS).
-- Thứ tự khóa ADR-46 nhóm 2: users → roles → role_permissions → staff_access.

-- name: ListStaffRows :many
-- Mọi nhân viên, hoặc một nhân viên khi user_id khác NULL, kèm nhóm và kho; thiếu dòng staff_access là chưa xếp nhóm.
SELECT u.id, coalesce(u.email::text, '')::text AS email, coalesce(u.username::text, '')::text AS username,
       u.display_name, u.status, u.version, u.created_at,
       coalesce(r.key, '')::text AS role_key, coalesce(r.name, '')::text AS role_name,
       a.warehouse_ids, a.page_ids, a.own_permissions
FROM identity.users AS u
LEFT JOIN identity.staff_access AS a ON a.tenant_id = u.tenant_id AND a.user_id = u.id
LEFT JOIN identity.roles AS r ON r.tenant_id = a.tenant_id AND r.id = a.role_id
WHERE sqlc.narg(user_id)::uuid IS NULL OR u.id = sqlc.narg(user_id)::uuid
ORDER BY u.created_at, u.id;

-- name: GetStaffUser :one
SELECT id, coalesce(email::text, '')::text AS email, display_name, status, version, created_at
FROM identity.users
WHERE id = @id;

-- name: InsertStaffUser :one
INSERT INTO identity.users (tenant_id, email, display_name)
VALUES (@tenant_id, @email::citext, @display_name)
RETURNING id, coalesce(email::text, '')::text AS email, display_name, status, version, created_at;

-- name: StaffNameByEmail :one
-- Tên hiển thị của nhân viên có email này trong tenant của giao dịch (RLS); không có → pgx.ErrNoRows (Task 647).
SELECT display_name
FROM identity.users
WHERE email = @email::citext;

-- name: StaffNameByUsername :one
SELECT display_name
FROM identity.users
WHERE username = @username::citext;

-- name: AddStaffRoute :exec
SELECT platform.add_staff_route(@email::citext);

-- name: LockStaffRows :many
-- Khóa (theo id tăng dần, một câu) các nhân viên trong ids cùng mọi Chủ còn hoạt động, trước khi đọc lại quyền và
-- đếm Chủ (luật "Chủ cuối cùng"; hai Chủ thao tác cùng lúc thì bên sau chờ bên trước).
SELECT u.id, u.status, u.version
FROM identity.users AS u
WHERE u.id = ANY(@ids::uuid[])
   OR (u.status = 'active' AND EXISTS (
        SELECT 1 FROM identity.staff_access AS a
        JOIN identity.roles AS r ON r.tenant_id = a.tenant_id AND r.id = a.role_id
        WHERE a.user_id = u.id AND r.key = 'owner'))
ORDER BY u.id
FOR UPDATE OF u;

-- name: CountActiveOwners :one
SELECT count(*)::bigint
FROM identity.users AS u
JOIN identity.staff_access AS a ON a.tenant_id = u.tenant_id AND a.user_id = u.id
JOIN identity.roles AS r ON r.tenant_id = a.tenant_id AND r.id = a.role_id AND r.key = 'owner'
WHERE u.status = 'active';

-- name: SetStaffStatus :one
UPDATE identity.users SET status = @status, version = version + 1
WHERE id = @id
RETURNING version;

-- name: BumpStaffVersion :one
UPDATE identity.users SET version = version + 1
WHERE id = @id AND version = @version
RETURNING version;

-- name: ListRolesWithPermissions :many
-- holder_count: số nhân viên active ở nhóm này.
SELECT r.id, r.key, r.name, r.status, r.customized, r.version,
       coalesce(array_agg(rp.permission ORDER BY rp.permission) FILTER (WHERE rp.permission IS NOT NULL), '{}')::text[] AS permissions,
       (SELECT count(*)
        FROM identity.staff_access AS a
        JOIN identity.users AS u ON u.tenant_id = a.tenant_id AND u.id = a.user_id
        WHERE a.role_id = r.id AND u.status = 'active')::bigint AS holder_count
FROM identity.roles AS r
LEFT JOIN identity.role_permissions AS rp ON rp.tenant_id = r.tenant_id AND rp.role_id = r.id
GROUP BY r.id
ORDER BY r.created_at, r.id;

-- name: InsertRoleIfMissing :exec
INSERT INTO identity.roles (tenant_id, key, name)
VALUES (@tenant_id, @key, @name)
ON CONFLICT (tenant_id, key) DO NOTHING;

-- name: GetRoleByKey :one
-- FOR SHARE: EnsureDefaultRoles đọc customized rồi mới thêm quyền; lần sửa vai trò chạy cùng lúc phải chờ (Task 315).
SELECT id, customized FROM identity.roles WHERE key = @key FOR SHARE;

-- name: ListStaffWithPermissionAt :many
-- Nhân viên active có quyền hiệu lực @permission trên đích scope_id (Task 160: người được giao hội thoại của một Page);
-- by_page, by_warehouse: quyền kiểm theo Page hay theo kho (không cái nào: đích bỏ qua). Sắp theo tên hiển thị.
SELECT DISTINCT u.id, coalesce(u.email::text, '')::text AS email, u.display_name, u.status, u.version, u.created_at,
       coalesce(r.name, '')::text AS role_name
FROM identity.users AS u
LEFT JOIN identity.staff_access AS a ON a.tenant_id = u.tenant_id AND a.user_id = u.id
LEFT JOIN identity.roles AS r ON r.tenant_id = a.tenant_id AND r.id = a.role_id
JOIN identity.staff_permissions_v AS p ON p.user_id = u.id
WHERE u.status = 'active'
  AND p.permission = @permission
  AND (NOT @by_page::boolean OR p.page_ids IS NULL OR @scope_id::text = ANY(p.page_ids))
  AND (NOT @by_warehouse::boolean OR p.warehouse_ids IS NULL OR @scope_id::text = ANY(p.warehouse_ids::text[]))
ORDER BY u.display_name, u.id;

-- name: PutOwnPermissions :exec
-- Quyền riêng của một nhân viên; NULL là về theo nhóm. Không đụng nhóm, kho, Page.
INSERT INTO identity.staff_access (tenant_id, user_id, own_permissions, updated_by)
VALUES (@tenant_id, @user_id, sqlc.narg(own_permissions)::text[], sqlc.narg(updated_by))
ON CONFLICT (tenant_id, user_id) DO UPDATE
SET own_permissions = EXCLUDED.own_permissions, updated_by = EXCLUDED.updated_by, updated_at = now();
