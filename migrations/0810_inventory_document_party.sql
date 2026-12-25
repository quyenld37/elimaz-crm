-- Loại đối tác của phiếu kho: Nhà cung cấp hay Khác, như "Loại nhập hàng", "Loại trả hàng" của Nhanh (plan
-- docs/plan/ky-thuat/kho-hang-may-chu.md, KHO-1). Pha mở rộng: cột có mặc định nên bản cũ vẫn ghi được. "supplier"
-- không đòi supplier_id (Nhanh không bắt chọn nhà cung cấp). crm_app đã có SELECT, INSERT cả bảng (0116); quyền UPDATE
-- cột này cấp khi có đường sửa (KHO-5).

-- +goose Up
ALTER TABLE inventory.stock_documents
    ADD COLUMN party text NOT NULL DEFAULT 'other' CHECK (party IN ('supplier', 'other'));
