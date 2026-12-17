-- Xóa mềm 30 ngày của khách (Task 570 / S1, HV23; ADR-49; migration 0545). Xóa theo nhóm gộp: mọi hồ sơ của nhóm cùng
-- một mốc deleted_at; danh tính dời sang customer_deleted_identities (nhả unique); hồ sơ sinh nhật dừng cùng mốc. Chạy
-- trong tenancy.WithTenant. Thứ tự khóa ADR-46 nhóm 5: customers (id tăng dần, LockCustomers) → customer_identities →
-- customer_deleted_identities → customer_addresses → birthday_profiles.

-- name: GetLiveRootOf :one
-- Gốc của hồ sơ chưa xóa (nhãn, ghi chú, lên đơn với mã khách). deleted_at đọc qua to_jsonb: câu nằm trên đường lên đơn,
-- phải chạy được trên lược đồ trước 0545 (test di trú dữ liệu cũ, như Task 516).
SELECT c.root_id
FROM customer.customers AS c
WHERE c.id = @id AND to_jsonb(c) ->> 'deleted_at' IS NULL;

-- name: SoftDeleteGroup :execrows
UPDATE customer.customers
SET deleted_at = @now, deleted_by = sqlc.narg(deleted_by)::uuid, updated_at = @now, version = version + 1
WHERE id = ANY (@ids::uuid[]) AND deleted_at IS NULL;

-- name: ParkGroupIdentities :execrows
-- Dời danh tính của các hồ sơ ids sang bảng cất (giữ nguyên id, nguồn, thời điểm).
WITH moved AS (
    DELETE FROM customer.customer_identities
    WHERE customer_id = ANY (@ids::uuid[])
    RETURNING id, tenant_id, customer_id, kind, scope, value, value_reversed, verified_at, source, created_by, created_at)
INSERT INTO customer.customer_deleted_identities (id, tenant_id, customer_id, kind, scope, value, value_reversed,
                                                  verified_at, source, created_by, created_at)
SELECT id, tenant_id, customer_id, kind, scope, value, value_reversed, verified_at, source, created_by, created_at
FROM moved;

-- name: StopGroupBirthdays :exec
-- Hồ sơ sinh nhật đang nhận quà của nhóm dừng đúng mốc xóa (khôi phục bật lại đúng những hồ sơ có stopped_at = mốc đó).
UPDATE customer.birthday_profiles
SET stopped_at = @at, updated_at = @at
WHERE customer_id = ANY (@ids::uuid[]) AND stopped_at IS NULL;

-- name: CountParkedIdentities :one
SELECT count(*)::int AS n
FROM customer.customer_deleted_identities
WHERE customer_id = ANY (@ids::uuid[]);

-- name: UnparkGroupIdentities :execrows
-- Chèn lại danh tính đã cất; (kind, scope, value) đã thuộc hồ sơ khác thì bỏ qua (bên gọi so số dòng → ErrIdentityTaken).
INSERT INTO customer.customer_identities (id, tenant_id, customer_id, kind, scope, value, value_reversed, verified_at,
                                          source, created_by, created_at)
SELECT id, tenant_id, customer_id, kind, scope, value, value_reversed, verified_at, source, created_by, created_at
FROM customer.customer_deleted_identities
WHERE customer_id = ANY (@ids::uuid[])
ON CONFLICT (tenant_id, kind, scope, value) DO NOTHING;

-- name: DeleteParkedIdentities :exec
DELETE FROM customer.customer_deleted_identities
WHERE customer_id = ANY (@ids::uuid[]);

-- name: RestoreGroup :execrows
UPDATE customer.customers
SET deleted_at = NULL, deleted_by = NULL, updated_at = @now, version = version + 1
WHERE id = ANY (@ids::uuid[]) AND deleted_at IS NOT NULL AND purged_at IS NULL;

-- name: ResumeGroupBirthdays :exec
UPDATE customer.birthday_profiles
SET stopped_at = NULL, updated_at = @now
WHERE customer_id = ANY (@ids::uuid[]) AND stopped_at = @deleted_at;

-- name: GetDeletedState :one
-- Trạng thái xóa của hồ sơ gốc (dưới khóa LockCustomers của bên gọi).
SELECT code, full_name, version, deleted_at, purged_at
FROM customer.customers
WHERE id = @id;

-- name: ListDeletedRoots :many
-- "Đã xóa": nhóm khách xóa sau @since, chưa dọn, mới xóa trước (index customers_deleted); tối đa lim.
SELECT id, code, full_name, version, deleted_at, deleted_by
FROM customer.customers
WHERE id = root_id AND deleted_at IS NOT NULL AND purged_at IS NULL AND deleted_at > @since
ORDER BY deleted_at DESC, id DESC
LIMIT @lim::int;

-- name: FirstTakenParkedIdentity :one
-- Gốc của hồ sơ khác đang giữ một danh tính đã cất của các hồ sơ ids (khôi phục bị từ chối, ErrIdentityTaken).
SELECT c.root_id
FROM customer.customer_deleted_identities AS d
JOIN customer.customer_identities AS i
  ON i.tenant_id = d.tenant_id AND i.kind = d.kind AND i.scope = d.scope AND i.value = d.value
JOIN customer.customers AS c ON c.tenant_id = i.tenant_id AND c.id = i.customer_id
WHERE d.customer_id = ANY (@ids::uuid[])
ORDER BY d.id
LIMIT 1;
