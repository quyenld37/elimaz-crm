-- Khóa order.price "Cho phép sửa giá sản phẩm khi tạo đơn hàng" (PR PQ-1; bảng cặp ở
-- docs/plan/ky-thuat/phan-quyen-may-chu.md). Trước khóa này ai lên hay sửa được đơn cũng gõ được giá bán, nên vai trò
-- đang có order.create hay order.update nhận khóa mới, kể cả vai trò tự định nghĩa.
-- Vai trò mẫu: khớp identity.DefaultRoles. RLS ép cả chủ bảng nên điền từng tenant như 0824.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
        SELECT DISTINCT rp.tenant_id, rp.role_id, 'order.price'
        FROM identity.role_permissions rp
        WHERE rp.tenant_id = t AND rp.permission IN ('order.create', 'order.update')
        ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
