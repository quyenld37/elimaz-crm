-- Kết quả cuộc gọi khách và hội thoại của cả nhóm khách (Task 169; Q14, CH17). Chạy trong tenancy.WithTenant. Nhóm
-- khách là mọi hồ sơ cùng root_id (customer.GroupMembers). Lọc Page: all = true (grant phạm vi all) hoặc Page thuộc
-- pages; cuộc gọi không gắn hội thoại thì ai có conversation.read cũng thấy. note là dữ liệu cá nhân.

-- name: InsertCallLog :one
-- created_at là giờ của ứng dụng (cùng đồng hồ với tin hệ thống và nhắc gọi lại).
INSERT INTO conversation.call_logs (tenant_id, customer_id, conversation_id, order_id, outcome, note, callback_at,
                                    created_by, created_at)
VALUES (current_setting('app.tenant_id')::uuid, @customer_id, sqlc.narg(conversation_id), sqlc.narg(order_id), @outcome,
        sqlc.narg(note), sqlc.narg(callback_at), @created_by, @created_at)
RETURNING id, customer_id, conversation_id, order_id, outcome, note, callback_at, created_by, created_at;

-- name: InsertSystemMessage :one
-- Tin hệ thống trong hội thoại (ví dụ "Đã gọi: không nghe máy"); không gửi ra ngoài.
INSERT INTO conversation.messages (tenant_id, conversation_id, channel_account_id, direction, kind, origin, body,
                                   sender_staff_id, sent_at)
VALUES (current_setting('app.tenant_id')::uuid, @conversation_id, @channel_account_id, 'out', 'system', 'system', @body,
        @sender_staff_id, @sent_at)
RETURNING id;

-- name: OrderCustomer :one
-- Khách của đơn (đọc view của order, Q1).
SELECT customer_id
FROM ord.orders_v
WHERE id = @id AND deleted_at IS NULL;

-- name: ListGroupCalls :many
-- Cuộc gọi của nhóm khách, mới nhất trước, trang theo (created_at, id) giảm dần (index call_logs_customer).
-- Đơn ngoài giới hạn xem của người gọi: cuộc gọi vẫn hiện, không kèm đơn. Gồm cả cuộc gọi ghi ở Chăm sóc khách
-- (care_results, gặp được là closed): một lần gọi chỉ ghi một chỗ.
SELECT l.id, l.customer_id, l.conversation_id, o.id AS order_id, l.outcome, l.note, l.callback_at, l.created_by, l.created_at
FROM (SELECT g.tenant_id, g.id, g.customer_id, g.conversation_id, g.order_id, g.outcome, g.note, g.callback_at, g.created_by,
             g.created_at
      FROM conversation.call_logs AS g
      WHERE g.customer_id = ANY(@members::uuid[])
      UNION ALL
      SELECT c.tenant_id, c.id, c.customer_id, NULL::uuid, c.order_id,
             CASE WHEN c.contact = 'reached' THEN 'closed' ELSE c.contact END, c.note, c.callback_at, c.created_by, c.created_at
      FROM conversation.care_results AS c
      WHERE c.customer_id = ANY(@members::uuid[]) AND c.method = 'call') AS l
LEFT JOIN ord.orders_v AS o ON o.id = l.order_id AND ord.order_visible(o.id)
LEFT JOIN conversation.conversations AS c ON c.tenant_id = l.tenant_id AND c.id = l.conversation_id
WHERE (l.conversation_id IS NULL OR @all_pages::boolean OR c.channel_account_id = ANY(@pages::uuid[]))
  AND (l.created_at, l.id) < (@before_at::timestamptz, @before_id::uuid)
ORDER BY l.created_at DESC, l.id DESC
LIMIT @lim::int;

-- name: ListGroupConversations :many
-- Hội thoại của nhóm khách trên các Page được xem, mới nhất trước (index conversations_customer); thẻ bài, khách tiềm
-- năng mới như ConversationRowExtras (Task 501).
SELECT c.id, c.channel_account_id, c.customer_id, c.kind, c.status, c.assignee_id, c.unread_count, c.last_message_at,
       c.last_snippet, c.post_id, c.version, cu.full_name AS customer_name, p.snippet AS post_snippet,
       p.created_time AS post_created_time, p.permalink AS post_permalink, p.image_file_id AS post_image_file_id,
       p.picture_url AS post_picture_url,
       EXISTS (SELECT 1 FROM ord.orders_v AS o
               WHERE o.conversation_id = c.id AND o.status = 'draft' AND o.deleted_at IS NULL)::boolean AS has_open_draft,
       (c.created_customer
        AND NOT EXISTS (SELECT 1 FROM customer.customers_v AS g
                        WHERE g.root_id = cu.root_id AND g.id <> c.customer_id)
        AND NOT EXISTS (SELECT 1 FROM ord.orders_v AS ao
                        WHERE ao.customer_id = c.customer_id AND ao.deleted_at IS NULL))::boolean AS new_lead
FROM conversation.conversations AS c
JOIN customer.customers_v AS cu ON cu.id = c.customer_id
LEFT JOIN conversation.posts AS p ON p.tenant_id = c.tenant_id AND p.id = c.post_id
WHERE c.customer_id = ANY(@members::uuid[])
  AND (@all_pages::boolean OR c.channel_account_id = ANY(@pages::uuid[]))
  AND (c.last_message_at, c.id) < (@before_at::timestamptz, @before_id::uuid)
ORDER BY c.last_message_at DESC, c.id DESC
LIMIT @lim::int;

-- name: ConversationTagsOf :many
-- Nhãn còn sống của các hội thoại.
SELECT l.conversation_id, t.id, t.name, t.color, t.sort, t.version
FROM conversation.conversation_tag_links AS l
JOIN conversation.tags AS t ON t.tenant_id = l.tenant_id AND t.id = l.tag_id
WHERE l.conversation_id = ANY(@ids::uuid[])
  AND t.deleted_at IS NULL
ORDER BY l.conversation_id, t.sort, t.id;
