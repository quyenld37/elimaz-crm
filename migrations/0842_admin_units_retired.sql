-- Ngày ngừng dùng của đơn vị hành chính: khi địa giới đổi, mã cũ ở lại bảng để đơn và khách cũ còn tra ra tên, nhưng
-- không cho chọn mới. NULL là đang dùng. customer.admin_units_v nối retired_on vào cuối; docs/views.md cập nhật cùng commit.

-- +goose Up
ALTER TABLE customer.admin_units ADD COLUMN retired_on date;

CREATE OR REPLACE VIEW customer.admin_units_v WITH (security_invoker = true) AS
SELECT code, level, parent_code, name, retired_on
FROM customer.admin_units;
