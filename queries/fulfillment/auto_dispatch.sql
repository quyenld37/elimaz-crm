-- Nhật ký đổi cài đặt tự gửi hãng (Task 580). Sổ chỉ ghi thêm; chạy trong tenancy.WithTenant (RLS).

-- name: InsertAutoDispatchChange :exec
-- Ghi một dòng trong cùng tx với lần lưu cài đặt (platform.settings khóa fulfillment_auto_dispatch).
INSERT INTO fulfillment.auto_dispatch_changes (tenant_id, version_before, version_after, changed_by, changes)
VALUES (@tenant_id, @version_before, @version_after, sqlc.narg(changed_by)::uuid, @changes);

-- name: ListAutoDispatchChanges :many
-- Mới nhất trước; before_version > 0 lấy các lần cũ hơn version đó (phân trang theo version_after, duy nhất mỗi tenant).
SELECT id, version_before, version_after, changed_by, changed_at, changes
FROM fulfillment.auto_dispatch_changes
WHERE @before_version::bigint = 0 OR version_after < @before_version::bigint
ORDER BY version_after DESC
LIMIT @row_limit::int;
