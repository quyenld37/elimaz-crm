-- Task 637 (UI ux-2911 SV-C): xóa nhãn khách. Mã lệnh xóa dòng gắn, quy tắc rồi nhãn trong một transaction; quyền chỉ mở
-- cho hai bảng nhãn và quy tắc (dòng gắn đã có DELETE từ 0201).

-- +goose Up
GRANT DELETE ON customer.customer_tags, customer.customer_tag_rules TO crm_app;
