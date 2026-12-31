-- Hộp chat, "Khách chưa trả lời" và ảnh trong mẫu trả lời (chủ shop chốt mockup 01/01/2027). Pha mở rộng: thêm cột có
-- mặc định, thêm chỉ mục; không đổi dữ liệu.
-- (a) reply_templates.image_file_ids: tối đa 5 ảnh gửi kèm mẫu, theo thứ tự gửi. Mảng nên không có khóa ngoại: Go kiểm
--     từng tệp (mục đích chat_outgoing, ready) lúc lưu, và đường gửi kiểm lại lúc gửi. Cột attachment_file_id cũ giữ nguyên.
-- (b) Chỉ mục đơn theo hội thoại: danh sách nhắn lại bỏ hội thoại đã lên đơn. Không CONCURRENTLY (QĐ-226-1).

-- +goose Up
ALTER TABLE conversation.reply_templates
    ADD COLUMN image_file_ids uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(image_file_ids) <= 5);
CREATE INDEX IF NOT EXISTS orders_conversation ON ord.orders (tenant_id, conversation_id) WHERE conversation_id IS NOT NULL;
