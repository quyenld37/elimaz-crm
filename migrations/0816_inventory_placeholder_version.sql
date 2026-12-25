-- stock_available_v nhận ra dòng số dư từng có hàng bằng version (KHO-5, tiếp 0815): mọi lần đổi số đều tăng version, nên
-- câu đổi số dư (ApplyDelta) không phải ghi cột placeholder và chạy được cả trên schema trước 0815.
-- Dòng placeholder hiện khi đã có lần đổi số (version > 1), kể cả lúc số đã về 0. Kiểm kho đếm 0 vẫn tự bỏ cờ.
-- Pha mở rộng: chỉ thay điều kiện của view, cột giữ nguyên.

-- +goose Up
CREATE OR REPLACE VIEW inventory.stock_available_v WITH (security_invoker = true) AS
SELECT variant_id, warehouse_id, seller_id, on_hand, held, in_transit, damaged,
       on_hand - damaged - held - in_transit AS available, updated_at
FROM inventory.stock_balances
WHERE NOT placeholder OR version > 1;
