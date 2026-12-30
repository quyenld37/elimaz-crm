-- Hóa đơn bán tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-3). Chạy trong tenancy.WithTenant (RLS của pos.*).
-- Danh sách, chi tiết hóa đơn đọc ở internal/queries (cần đơn, khách, ảnh, mã giảm giá).

-- name: InsertSale :exec
-- Phần thu tiền của hóa đơn, chèn cuối cùng trong transaction của lệnh bán. return_credit là tiền trừ từ phiếu trả (đổi hàng), 0 khi không đổi.
INSERT INTO pos.sales (order_id, tenant_id, shift_id, cashier_id, sold_at, cash, bank_transfer, return_credit, tendered, change)
VALUES (@order_id, @tenant_id, @shift_id, @cashier_id, @sold_at, @cash, @bank_transfer, @return_credit, @tendered, @change);
