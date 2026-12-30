-- DS-3 (chủ shop 30/12/2026): nhóm Kế toán được nhập và chốt bảng kê COD, kèm tải tệp lên; điều chỉnh sổ (cash.adjust) vẫn
-- chỉ chủ shop. SyncDefaultRoles chỉ thêm cho nhóm chưa bị sửa, nên nhóm Kế toán đã sửa tay phải điền ở đây. Quyền riêng
-- từng người (staff_access.own_permissions) không đổi: trước PR này không ai ngoài chủ shop có khóa nào trong ba khóa,
-- nên không suy ra được ai cần; chủ shop tích tay cho người đó. RLS ép cả chủ bảng nên điền từng tenant như 0870. Chạy
-- lại không đổi gì.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
        SELECT r.tenant_id, r.id, v.permission
        FROM identity.roles AS r
        CROSS JOIN (VALUES ('cash.statements.import'), ('cash.statements.confirm'), ('files.upload')) AS v (permission)
        WHERE r.tenant_id = t
          AND r.key = 'accounting'
        ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
