-- Hai khóa mới print.templates.read, print.templates.manage (plan cai-dat-may-chu, CD-3): vai trò nào đang có
-- fulfillment.settings.manage thì nhận thêm cả hai, kể cả vai trò tự định nghĩa và vai trò mẫu chủ shop đã sửa
-- (SyncDefaultRoles không đụng tới chúng). Chỉ thêm dòng; chạy lại không đổi gì. identity.role_permissions ép RLS nên
-- chạy từng tenant.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
        SELECT r.tenant_id, r.role_id, p.permission
        FROM identity.role_permissions AS r
        CROSS JOIN (VALUES ('print.templates.read'), ('print.templates.manage')) AS p (permission)
        WHERE r.permission = 'fulfillment.settings.manage'
        ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
