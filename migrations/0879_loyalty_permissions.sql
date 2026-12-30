-- Khóa promotion.loyalty.manage (plan tich-diem-may-chu, TD-1): dòng "Cài đặt tích điểm" của bảng tích mở khóa, tích sẵn
-- đúng các nhóm của dòng "Cài đặt Coupon" (Kiểm soát viên, Trưởng nhóm CSKH). SyncDefaultRoles chỉ thêm cho nhóm chưa bị
-- sửa, nên ai đang có promotion.manage (nhóm đã sửa, vai trò tự định nghĩa, quyền riêng) nhận thêm khóa này như 0870. RLS
-- ép cả chủ bảng nên điền từng tenant. Chạy lại không đổi gì.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        UPDATE identity.staff_access
        SET own_permissions = array_append(own_permissions, 'promotion.loyalty.manage')
        WHERE tenant_id = t
          AND 'promotion.manage' = ANY (own_permissions)
          AND NOT 'promotion.loyalty.manage' = ANY (own_permissions);
        INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
        SELECT p.tenant_id, p.role_id, 'promotion.loyalty.manage'
        FROM identity.role_permissions AS p
        WHERE p.tenant_id = t
          AND p.permission = 'promotion.manage'
        ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
