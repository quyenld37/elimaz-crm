-- Tích điểm TD-4 (docs/plan/ky-thuat/tich-diem-may-chu.md): nguyên nhân của dòng trừ, trả điểm theo đơn, để Sổ điểm phân
-- biệt khách trả hàng, hãng hoàn, hủy đơn, hãng sửa lại là chưa giao. Dòng cũ và dòng không cần nguyên nhân: NULL.
-- Pha mở rộng: chỉ thêm cột cho phép rỗng. Quyền INSERT cả bảng của crm_app (0884) gồm luôn cột mới.

-- +goose Up
ALTER TABLE promotion.point_entries
    ADD COLUMN cause text CHECK (cause IN ('returned', 'carrier_return', 'cancelled', 'delivery_reversed'));
