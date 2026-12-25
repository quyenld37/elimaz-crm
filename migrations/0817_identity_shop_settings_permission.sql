-- Khóa mới shop.settings.manage (plan cai-dat-may-chu, CD-1): vai trò nào đang có fulfillment.settings.manage thì nhận
-- thêm, kể cả vai trò tự định nghĩa và vai trò mẫu chủ shop đã sửa (SyncDefaultRoles không đụng tới chúng). Chỉ thêm
-- dòng; chạy lại không đổi gì. identity.role_permissions ép RLS nên chạy từng tenant.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
        SELECT tenant_id, role_id, 'shop.settings.manage'
        FROM identity.role_permissions
        WHERE permission = 'fulfillment.settings.manage'
        ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
