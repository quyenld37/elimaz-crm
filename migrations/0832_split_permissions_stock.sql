-- Tách khóa quyền Sản phẩm, Kho hàng, Cài đặt theo dòng của bảng tích (PR PQ-2; bảng cặp ở
-- docs/plan/ky-thuat/phan-quyen-may-chu.md). Vai trò nào đang có khóa cũ thì nhận khóa mới tách ra từ nó, kể cả vai trò
-- tự định nghĩa. Hai khóa phiếu nhà cung cấp có hai nguồn: người chỉ ghi sổ vẫn phải ghi sổ được phiếu của nhà cung cấp.
-- Hai chỗ cố ý không cấp thêm, vì như vậy là mở rộng quyền:
--   * danh sách sản phẩm đã xóa đổi từ catalog.read sang catalog.delete: vai trò chỉ có catalog.read mất việc này;
--   * địa chỉ lấy hàng của kho đổi từ fulfillment.settings.manage sang shop.settings.manage; 0817 đã cấp khóa sau cho mọi
--     vai trò có khóa trước, nên ở đây không cấp lại (cấp lại là trả khóa mà chủ shop có thể đã gỡ).
-- Vai trò mẫu: khớp identity.DefaultRoles. RLS ép cả chủ bảng nên điền từng tenant như 0753.

-- +goose Up
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
        SELECT DISTINCT rp.tenant_id, rp.role_id, k.new_key
        FROM identity.role_permissions rp
        JOIN (VALUES
            ('catalog.read', 'catalog.detail'),
            ('catalog.manage', 'catalog.create'),
            ('catalog.manage', 'catalog.update'),
            ('catalog.manage', 'catalog.status'),
            ('catalog.manage', 'catalog.delete'),
            ('catalog.manage', 'catalog.image.upload'),
            ('catalog.manage', 'catalog.image.delete'),
            ('catalog.manage', 'catalog.attribute.manage'),
            ('catalog.manage', 'catalog.attribute_value.manage'),
            ('catalog.manage', 'catalog.category.manage'),
            ('inventory.read', 'inventory.balance.read'),
            ('inventory.read', 'inventory.documents.read'),
            ('inventory.read', 'inventory.documents.detail'),
            ('inventory.read', 'inventory.stocktake.read'),
            ('inventory.read', 'inventory.move_lines.read'),
            ('inventory.documents.create', 'inventory.receipt.create'),
            ('inventory.documents.create', 'inventory.supplier_return.create'),
            ('inventory.documents.post', 'inventory.receipt.create'),
            ('inventory.documents.post', 'inventory.supplier_return.create'),
            ('inventory.documents.post', 'inventory.documents.update'),
            ('inventory.documents.post', 'inventory.supplier_documents.update'),
            ('inventory.documents.post', 'inventory.documents.note'),
            ('inventory.documents.post', 'inventory.documents.delete'),
            ('inventory.documents.post', 'inventory.move_lines.update'),
            ('inventory.documents.post', 'inventory.move_lines.delete'),
            ('order.settings.manage', 'order.source.manage')
        ) AS k (old_key, new_key) ON k.old_key = rp.permission
        WHERE rp.tenant_id = t
        ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
