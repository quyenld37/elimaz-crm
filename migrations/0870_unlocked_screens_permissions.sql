-- Khóa kèm của các màn mở khóa 28/12/2026 (PR 14 Đơn hàng): ai đang có quyền chính thì nhận thêm khóa kèm, đúng cột with của
-- functions.tsv. SyncDefaultRoles chỉ thêm cho nhóm chưa bị sửa, nên nhóm đã sửa và quyền riêng phải điền ở đây. RLS ép cả
-- chủ bảng nên điền từng tenant như 0850. Chạy lại không đổi gì.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
    m record;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        FOR m IN
            SELECT * FROM (VALUES
                ('order.read', 'order.requests.read'),
                ('order.update', 'order.requests.manage'),
                ('order.update', 'fulfillment.callbacks.work'),
                ('order.update', 'cash.payments.record'),
                ('catalog.update', 'catalog.launch.publish'),
                ('promotion.manage', 'promotion.flash.read'),
                ('promotion.manage', 'promotion.flash.manage'),
                ('promotion.manage', 'promotion.birthday.manage')
            ) AS v (main, extra)
        LOOP
            UPDATE identity.staff_access
            SET own_permissions = array_append(own_permissions, m.extra)
            WHERE tenant_id = t
              AND m.main = ANY (own_permissions)
              AND NOT m.extra = ANY (own_permissions);
            INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
            SELECT p.tenant_id, p.role_id, m.extra
            FROM identity.role_permissions AS p
            WHERE p.tenant_id = t
              AND p.permission = m.main
            ON CONFLICT DO NOTHING;
        END LOOP;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
