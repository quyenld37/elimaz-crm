-- Xóa đơn (plan docs/plan/ky-thuat/don-hang-may-chu.md, PR 3; mẫu xóa mềm ADR-49, 0545). Khác mẫu: không khôi phục,
-- không dọn sau 30 ngày. Pha mở rộng: chỉ thêm cột cho phép rỗng, một CHECK, một chỉ mục từng phần và GRANT.
-- - deleted_at: lúc xóa (NULL là đơn còn dùng); deleted_by: nhân viên xóa.
-- - deleted_label: nhãn gộp của đơn ngay trước khi xóa (orderview.Label); deleted_cancel_kind: loại hủy theo Nhanh
--   ngay trước khi xóa (chỉ đơn đã hủy sẵn; orderview.CancelKindOf). Xóa đơn còn sống chạy đường hủy với lý do
--   deleted nên đơn đã xóa nào cũng là cancelled (CHECK orders_deleted_is_cancelled); hai cột này giữ hình của đơn
--   trước bước hủy nội bộ cho màn "Lịch sử sửa xóa".
-- - Không DELETE dòng: phiếu trả, sổ tiền, lịch sử tham chiếu đơn bằng khóa ngoại. Mọi đường đọc lọc
--   deleted_at IS NULL hoặc có lý do ghi ở tests/arch/order_deleted_test.go.
-- - Thứ tự khóa: không bảng mới (ADR-46 không đổi). Bảng đơn của một shop nhỏ: CHECK và chỉ mục tạo trong cùng
--   transaction của migration (như 0545).

-- +goose Up
ALTER TABLE ord.orders
    ADD COLUMN deleted_at          timestamptz NULL,
    ADD COLUMN deleted_by          uuid NULL,
    ADD COLUMN deleted_label       text NULL,
    ADD COLUMN deleted_cancel_kind text NULL,
    ADD CONSTRAINT orders_deleted_is_cancelled CHECK (deleted_at IS NULL OR status = 'cancelled');
CREATE INDEX orders_deleted ON ord.orders (tenant_id, seller_id, deleted_at DESC, id) WHERE deleted_at IS NOT NULL;
GRANT UPDATE (deleted_at, deleted_by, deleted_label, deleted_cancel_kind) ON ord.orders TO crm_app;
