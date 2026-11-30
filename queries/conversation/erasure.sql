-- Dọn dữ liệu chat của khách đã xóa quá 30 ngày (Task 607; ADR-49 mục 6). Chạy trong transaction tenant của lịch
-- platform.cleanup_tenant, sau customer.PurgeDeleted. Khóa SKIP LOCKED (không bao giờ chờ, QĐ-607-6): hội thoại (id
-- tăng) → hẹn gọi lại, tin, lịch sử sửa, nhật ký gọi → platform.files.

-- name: ErasureCandidates :many
-- Hồ sơ khách đã dọn (customers_v.purged_at) chưa có dấu của conversation, id tăng dần, tối đa @lim.
SELECT v.id
FROM customer.customers_v AS v
WHERE v.purged_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM conversation.erased_customers AS e WHERE e.customer_id = v.id)
ORDER BY v.id
LIMIT @lim::int;

-- name: CountCustomerConversations :one
SELECT count(*)::int AS n
FROM conversation.conversations
WHERE customer_id = @customer_id;

-- name: LockCustomerConversations :many
-- Khóa hội thoại của khách theo id tăng dần, bỏ dòng đang bị giữ (bên gọi so với CountCustomerConversations).
SELECT id
FROM conversation.conversations
WHERE customer_id = @customer_id
ORDER BY id
FOR UPDATE SKIP LOCKED;

-- name: MessagesOfConversations :many
SELECT id
FROM conversation.messages
WHERE conversation_id = ANY(@ids::uuid[]);

-- name: DeleteMessagesOfConversations :many
-- Xóa mọi tin của các hội thoại @ids (cờ app.retention bật; lịch sử sửa, ghi nhận chốt đã xóa trước); trả đính kèm.
DELETE FROM conversation.messages
WHERE conversation_id = ANY(@ids::uuid[])
RETURNING attachments;

-- name: DeleteErasedConversations :many
-- Xóa các hội thoại @ids (đã khóa, không còn tin) không có hẹn gọi lại hay nhật ký gọi, kèm nhãn, lịch sử phân công;
-- hiện diện tự xóa (ON DELETE CASCADE). Trả mã và ảnh đại diện.
WITH gone AS (
    SELECT c.id
    FROM conversation.conversations AS c
    WHERE c.id = ANY(@ids::uuid[])
      AND NOT EXISTS (SELECT 1 FROM conversation.messages AS m WHERE m.conversation_id = c.id)
      AND NOT EXISTS (SELECT 1 FROM conversation.reminders AS r WHERE r.conversation_id = c.id)
      AND NOT EXISTS (SELECT 1 FROM conversation.call_logs AS l WHERE l.conversation_id = c.id)
), links AS (
    DELETE FROM conversation.conversation_tag_links WHERE conversation_id IN (SELECT id FROM gone)
), assignments AS (
    DELETE FROM conversation.conversation_assignments WHERE conversation_id IN (SELECT id FROM gone)
)
DELETE FROM conversation.conversations
WHERE id IN (SELECT id FROM gone)
RETURNING id, avatar_file_id;

-- name: BlankKeptConversations :many
-- Hội thoại còn giữ (có hẹn gọi lại hay nhật ký gọi): bỏ đoạn trích tin cuối và ảnh đại diện; trả ảnh đại diện cũ.
WITH old AS (
    SELECT c.id, c.avatar_file_id
    FROM conversation.conversations AS c
    WHERE c.id = ANY(@ids::uuid[])
)
UPDATE conversation.conversations AS c
SET last_snippet = NULL, avatar_file_id = NULL
FROM old
WHERE c.id = old.id
RETURNING old.avatar_file_id;

-- name: BlankReminderNotes :execrows
UPDATE conversation.reminders
SET note = NULL
WHERE conversation_id = ANY(@ids::uuid[]) AND note IS NOT NULL;

-- name: BlankCallNotes :execrows
-- Ghi chú cuộc gọi với khách (giữ kết quả, giờ, người gọi: số liệu nhân viên). Cờ app.erasure bật.
UPDATE conversation.call_logs
SET note = NULL
WHERE customer_id = @customer_id AND note IS NOT NULL;

-- name: InsertErasedCustomer :execrows
-- Dấu "đã dọn": trùng (lượt khác vừa dọn) → 0 dòng.
INSERT INTO conversation.erased_customers (tenant_id, customer_id, erased_at)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @customer_id, @now)
ON CONFLICT DO NOTHING;
