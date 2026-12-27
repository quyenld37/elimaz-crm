-- Khóa customer.phone.read, xem đủ SĐT khách (PR PQ-6). Người đang có quyền riêng nhận thêm khóa này để không mất việc đang
-- làm; 14 nhóm quyền của mô hình mới không có sẵn, nên người theo nhóm thấy số đã che tới khi chủ shop tích dòng đó. Nhóm
-- Chủ có mọi khóa. Năm vai trò mẫu cũ và vai trò tự định nghĩa cũng nhận: nhân viên chưa chuyển (identity.ConvertAccess
-- chạy sau migrate) lấy quyền riêng từ các vai trò đó. RLS ép cả chủ bảng nên điền từng tenant như 0832.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        UPDATE identity.staff_access
        SET own_permissions = array_append(own_permissions, 'customer.phone.read')
        WHERE tenant_id = t
          AND cardinality(own_permissions) > 0
          AND NOT 'customer.phone.read' = ANY (own_permissions);
        INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
        SELECT r.tenant_id, r.id, 'customer.phone.read'
        FROM identity.roles AS r
        WHERE r.tenant_id = t
          AND (r.key IN ('owner', 'manager', 'sale', 'warehouse', 'accountant', 'affiliate_manager')
               OR r.key LIKE 'custom\_%')
        ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
