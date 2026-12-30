-- Hóa đơn điều chỉnh (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-5). Pha mở rộng: thêm hai cột cho phép rỗng
-- và một index.
-- - invoice.invoices.return_id: phiếu trả (ord.returns) sinh ra hóa đơn điều chỉnh; rỗng ở hóa đơn bán và ở hóa đơn
--   điều chỉnh lập lúc đơn bị lùi Thành công (chờ kiện hoàn về). Mỗi phiếu trả tối đa một hóa đơn điều chỉnh: sự kiện
--   tới hai lần, việc chạy lại không lập hóa đơn thứ hai. Không có khóa ngoại sang schema khác.
-- - invoice.invoice_lines.order_item_id: dòng đơn của dòng hàng, để khớp dòng phiếu trả với dòng hóa đơn gốc; rỗng ở
--   dòng phí vận chuyển, chiết khấu. Dòng của hóa đơn điều chỉnh giữ line_no của dòng hóa đơn gốc mà nó giảm.
-- crm_app đã có quyền trên cả hai bảng (0902): cột mới không cần GRANT riêng.

-- +goose Up
ALTER TABLE invoice.invoices
    ADD COLUMN return_id uuid;
CREATE UNIQUE INDEX invoices_adjust_return ON invoice.invoices (tenant_id, return_id) WHERE return_id IS NOT NULL;

ALTER TABLE invoice.invoice_lines
    ADD COLUMN order_item_id uuid;
