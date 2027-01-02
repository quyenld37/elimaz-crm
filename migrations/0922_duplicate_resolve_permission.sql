-- Xử lý đơn nghi trùng (order.duplicates.resolve) đi kèm Hủy đơn (chủ shop 02/01/2027, docs/plan/don-hang.md việc 12b): nhóm
-- và quyền riêng nào đang có order.cancel thì nhận thêm, kể cả nhóm đã sửa. RLS ép cả chủ bảng nên điền từng tenant như
-- 0824. Chạy lại không đổi gì.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
        SELECT rp.tenant_id, rp.role_id, 'order.duplicates.resolve'
        FROM identity.role_permissions AS rp
        WHERE rp.tenant_id = t AND rp.permission = 'order.cancel'
        ON CONFLICT DO NOTHING;
        UPDATE identity.staff_access
        SET own_permissions = array_append(own_permissions, 'order.duplicates.resolve')
        WHERE tenant_id = t AND 'order.cancel' = ANY (own_permissions)
          AND NOT 'order.duplicates.resolve' = ANY (own_permissions);
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
