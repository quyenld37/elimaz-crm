-- Quyền xử lý sự cố giao hàng tách khỏi fulfillment.correct (chủ shop 30/12/2026: mở cho quản lý). SyncDefaultRoles chỉ thêm cho
-- nhóm chưa bị sửa, nên điền ở đây cho nhóm Cửa hàng trưởng, Giám đốc đã sửa; ai đang đóng việc bằng fulfillment.correct thì
-- vẫn đóng được. RLS ép cả chủ bảng nên điền từng tenant như 0870. Chạy lại không đổi gì.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        UPDATE identity.staff_access
        SET own_permissions = array_append(own_permissions, 'fulfillment.incidents.work')
        WHERE tenant_id = t
          AND 'fulfillment.correct' = ANY (own_permissions)
          AND NOT 'fulfillment.incidents.work' = ANY (own_permissions);
        INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
        SELECT r.tenant_id, r.id, 'fulfillment.incidents.work'
        FROM identity.roles AS r
        WHERE r.tenant_id = t
          AND (r.key IN ('store_manager', 'director')
               OR EXISTS (SELECT 1 FROM identity.role_permissions AS p
                          WHERE p.tenant_id = t AND p.role_id = r.id AND p.permission = 'fulfillment.correct'))
        ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
