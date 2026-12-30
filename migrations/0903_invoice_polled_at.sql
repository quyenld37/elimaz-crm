-- Mốc "lịch hỏi lại đã chọn" của hóa đơn (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-4). Pha mở rộng: thêm
-- một cột cho phép rỗng. Lịch invoice.poll mỗi lượt chọn tối đa 50 hóa đơn, hóa đơn chưa từng được chọn hoặc được chọn
-- lâu nhất đi trước, rồi ghi mốc này: hóa đơn mãi không có mã cơ quan thuế không chiếm chỗ của hóa đơn khác. Không đổi
-- version, updated_at (không phải thay đổi của hóa đơn). crm_app đã có UPDATE trên cả bảng (0902).

-- +goose Up
ALTER TABLE invoice.invoices
    ADD COLUMN polled_at timestamptz;
