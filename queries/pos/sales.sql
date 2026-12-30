-- Hóa đơn bán tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-3). Chạy trong tenancy.WithTenant (RLS của pos.*).
-- Danh sách, chi tiết hóa đơn đọc ở internal/queries (cần đơn, khách, ảnh, mã giảm giá).

-- name: InsertSale :exec
-- Phần thu tiền của hóa đơn, chèn cuối cùng trong transaction của lệnh bán. return_credit để PR Q-4 ghi.
INSERT INTO pos.sales (order_id, tenant_id, shift_id, cashier_id, sold_at, cash, bank_transfer, tendered, change)
VALUES (@order_id, @tenant_id, @shift_id, @cashier_id, @sold_at, @cash, @bank_transfer, @tendered, @change);
