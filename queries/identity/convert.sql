-- Chuyển người của mô hình nhiều vai trò sang mỗi người một nhóm (ADR-50). Chạy bằng chủ bảng sau migrate, trong
-- tenancy.WithTenant của từng tenant. Thứ tự khóa ADR-46 nhóm 2: users → roles → staff_access. Chỗ duy nhất còn đọc
-- user_role_grants.

-- name: LockUnconvertedStaff :many
SELECT u.id
FROM identity.users AS u
WHERE NOT EXISTS (SELECT 1 FROM identity.staff_access AS a WHERE a.tenant_id = u.tenant_id AND a.user_id = u.id)
ORDER BY u.id
FOR UPDATE OF u;

-- name: LockRetiredRoles :many
-- Vai trò của mô hình cũ còn đang dùng: năm khóa cũ (trừ owner) và mọi vai trò tự định nghĩa.
SELECT id, key, version
FROM identity.roles
WHERE status = 'active' AND (key = ANY(@old_keys::text[]) OR starts_with(key, 'custom_'))
ORDER BY id
FOR UPDATE;

-- name: ListOldGrants :many
-- Gán vai trò cũ (vai trò còn active) của các nhân viên trong user_ids, kèm quyền của vai trò.
SELECT g.user_id, r.key AS role_key, g.scope_type, g.scope_id,
       coalesce(array_agg(rp.permission ORDER BY rp.permission) FILTER (WHERE rp.permission IS NOT NULL), '{}')::text[] AS permissions
FROM identity.user_role_grants AS g
JOIN identity.roles AS r ON r.tenant_id = g.tenant_id AND r.id = g.role_id AND r.status = 'active'
LEFT JOIN identity.role_permissions AS rp ON rp.tenant_id = r.tenant_id AND rp.role_id = r.id
WHERE g.user_id = ANY(@user_ids::uuid[])
GROUP BY g.id, r.key
ORDER BY g.user_id, r.key, g.scope_type, g.scope_id;

-- name: InsertConvertedAccess :exec
INSERT INTO identity.staff_access (tenant_id, user_id, role_id, warehouse_ids, page_ids, own_permissions)
VALUES (@tenant_id, @user_id, sqlc.narg(role_id), sqlc.narg(warehouse_ids)::uuid[], sqlc.narg(page_ids)::text[],
        sqlc.narg(own_permissions)::text[]);

-- name: ArchiveRetiredRole :exec
UPDATE identity.roles SET status = 'archived', version = version + 1
WHERE id = @id;
