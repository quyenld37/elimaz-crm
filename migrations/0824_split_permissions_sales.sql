-- Tách khóa quyền Đơn hàng, Khách hàng, Báo cáo theo dòng của bảng tích (PR PQ-1; bảng cặp ở
-- docs/plan/ky-thuat/phan-quyen-may-chu.md). Vai trò nào đang có khóa cũ thì nhận khóa mới tách ra từ nó, kể cả vai trò
-- tự định nghĩa, nên không ai mất việc đang làm được. Hai chỗ cố ý không cấp thêm, vì như vậy là mở rộng quyền:
--   * đặt, bỏ trạng thái chờ của đơn đổi từ order.confirm sang order.cancel: vai trò chỉ có order.confirm mất việc này;
--   * hủy đơn đã gửi hãng cần thêm fulfillment.cancel ở kho của đơn: vai trò chỉ có order.cancel mất việc này.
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
        SELECT rp.tenant_id, rp.role_id, k.new_key
        FROM identity.role_permissions rp
        JOIN (VALUES
            ('order.create', 'order.copy'),
            ('order.create', 'order.discount'),
            ('order.update', 'order.discount'),
            ('order.update', 'order.note'),
            ('order.read', 'order.deleted.read'),
            ('order.read', 'order.return.read'),
            ('customer.read', 'customer.detail'),
            ('customer.write', 'customer.create'),
            ('customer.write', 'customer.delete'),
            ('report.sales.read', 'report.revenue.read'),
            ('report.sales.read', 'report.order_status.read'),
            ('report.sales.read', 'report.source.read'),
            ('report.sales.read', 'report.channel.read'),
            ('report.sales.read', 'report.best_sellers.read')
        ) AS k (old_key, new_key) ON k.old_key = rp.permission
        WHERE rp.tenant_id = t
        ON CONFLICT DO NOTHING;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
