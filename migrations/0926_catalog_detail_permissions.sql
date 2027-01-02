-- Khóa của việc 15 (docs/plan/san-pham.md): catalog.brand.manage (quản lý thương hiệu), catalog.wholesale.read (xem, gõ giá
-- sỉ), theo ô tích của Nhanh (functions.tsv). SyncDefaultRoles chỉ thêm cho nhóm chưa bị sửa, nên điền ở đây cho nhóm đã sửa
-- như 0887. catalog.log.read (lịch sử sửa) chỉ tài khoản chủ có, như Nhanh, không cần điền. Chạy lại không đổi gì.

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
        JOIN (VALUES ('controller', 'catalog.brand.manage'), ('cs_lead', 'catalog.brand.manage'),
                     ('reconciler', 'catalog.wholesale.read'), ('accounting', 'catalog.wholesale.read'),
                     ('store_manager', 'catalog.wholesale.read'), ('cs_lead', 'catalog.wholesale.read'),
                     ('stock_staff', 'catalog.wholesale.read'), ('director', 'catalog.wholesale.read')
             ) AS p (key, permission) ON p.key = r.key
        WHERE r.tenant_id = t
        ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
