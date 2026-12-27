-- Link ảnh bài viết trên kênh không cho chép tệp về CRM (Pancake, chủ shop 16/12/2026: chỉ lưu link, ADR-55; HC-4). Kênh cho tải
-- thì vẫn dùng image_file_id (0417). Chỉ thêm cột NULL, không thu hẹp gì; quyền theo cả bảng (0402).

-- +goose Up
ALTER TABLE conversation.posts ADD COLUMN picture_url text;
