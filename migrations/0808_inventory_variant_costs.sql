-- Chỗ lưu Giá vốn của biến thể (plan docs/plan/ky-thuat/san-pham-may-chu.md, SP-2; chủ shop 24/12/2026). Từ nay
-- catalog.variants.cost_price chỉ là Giá nhập gõ tay; Giá vốn (bình quân theo phiếu nhập) nằm ở bảng này của inventory,
-- vì nó đổi theo phiếu kho và phải khóa cùng nhóm với số dư. Tệp này chỉ tạo chỗ lưu: chưa mã nào ghi, KHO-2 mới tính.
-- - Một dòng mỗi biến thể, chung cho mọi kho. Không có dòng hoặc avg_cost NULL: chưa nhập kho lần nào có giá.
-- - Khóa ngoại ghép (tenant_id, variant_id) tới catalog.variants, như dòng số dư (docs/views.md "Khóa ngoại xuyên module").
-- - Thứ tự khóa: ADR-46 nhóm 11, ngay trước inventory.stock_balances, variant_id tăng dần.
-- - Quyền: crm_app đọc, chèn và sửa đúng cột số (không DELETE, không đổi biến thể của dòng). Quyền xem của nhân viên
--   (catalog.cost.read) do lớp API kiểm, database không biết.
-- Pha mở rộng: chỉ CREATE, GRANT.

-- +goose Up
CREATE TABLE inventory.variant_costs (
    tenant_id  uuid NOT NULL REFERENCES platform.tenants (id),
    variant_id uuid NOT NULL,
    avg_cost   bigint NULL CHECK (avg_cost BETWEEN 0 AND 9007199254740991),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, variant_id),
    FOREIGN KEY (tenant_id, variant_id) REFERENCES catalog.variants (tenant_id, id)
);
SELECT platform.enable_tenant_rls('inventory.variant_costs');

CREATE VIEW inventory.variant_costs_v WITH (security_invoker = true) AS
SELECT variant_id, avg_cost
FROM inventory.variant_costs;

GRANT SELECT ON inventory.variant_costs TO crm_app;
GRANT INSERT (tenant_id, variant_id, avg_cost) ON inventory.variant_costs TO crm_app;
GRANT UPDATE (avg_cost, updated_at) ON inventory.variant_costs TO crm_app;
GRANT SELECT ON inventory.variant_costs_v TO crm_app;
