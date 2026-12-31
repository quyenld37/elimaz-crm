-- Chia hội thoại (hop-chat.md việc 11, chủ shop chốt 01/01/2027): chỉ chia cho người đang mở CRM. false (mặc định, như
-- trước): chia cho mọi người đã chọn. Thêm cột có DEFAULT hằng: không ghi lại bảng.

-- +goose Up
ALTER TABLE conversation.page_settings ADD COLUMN round_robin_online_only boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE conversation.page_settings DROP COLUMN round_robin_online_only;
