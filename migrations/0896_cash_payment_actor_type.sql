-- Người ghi phiếu thu, chi là nhân viên hay hệ thống (TT-1, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md): tiền khách
-- chuyển khoản do CRM tự ghi không có nhân viên nào đứng tên. Pha mở rộng: bản cũ không gửi actor_type vẫn là staff có
-- actor_id. View chỉ nối cột vào cuối, giữ GRANT và security_invoker (chép định nghĩa ở 0330); docs/views.md cùng commit.

-- +goose Up
ALTER TABLE cash.payments
    ADD COLUMN actor_type text NOT NULL DEFAULT 'staff' CHECK (actor_type IN ('staff', 'system')),
    ALTER COLUMN actor_id DROP NOT NULL,
    ADD CONSTRAINT payments_actor_check CHECK ((actor_type = 'staff') = (actor_id IS NOT NULL)) NOT VALID;
ALTER TABLE cash.payments VALIDATE CONSTRAINT payments_actor_check;

CREATE OR REPLACE VIEW cash.payments_v WITH (security_invoker = true) AS
SELECT tenant_id, id, order_id, method, amount, received_at, actor_id, actor_type
FROM cash.payments;
