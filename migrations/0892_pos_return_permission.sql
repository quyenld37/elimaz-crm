-- Khóa trả hàng tại quầy pos.return (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-4). Như 0887: SyncDefaultRoles chỉ thêm
-- cho nhóm chưa bị sửa, nên điền ở đây cho bốn nhóm quầy đã sửa; quyền riêng và vai trò khác không nhận. Chạy lại không đổi gì.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
        SELECT r.tenant_id, r.id, p.permission
        FROM identity.roles AS r
        CROSS JOIN (VALUES ('pos.return')) AS p (permission)
        WHERE r.tenant_id = t
          AND r.key IN ('cashier', 'store_manager', 'cs_lead', 'director')
        ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
