-- Danh sách "đã chốt, thiếu địa chỉ" và nhắc một chạm (Task 173; LV04, LV05, LV06). Chạy trong tenancy.WithTenant /
-- WriteTx. Đơn đọc ord.orders_v, khách customer.customers_v, tên nhân viên identity.users_v (view đã công bố, Q1).
-- Ghi nhận chính của một đơn trong phiên là lần chốt đầu tiên (claimed_at, message_id nhỏ nhất): người chốt, lúc chốt,
-- kết quả xin địa chỉ, lần nhắc (remind_count, last_reminded_at) đọc và ghi ở dòng đó.

-- name: PendingDraftsOfSession :many
-- Đơn còn draft có ghi nhận trong phiên live_session_id, theo giờ chốt (tối đa 500): ghi nhận chính, khách, người chốt,
-- trạng thái thật của tin xin địa chỉ (messages.send_status qua ask_message_id), khách có tin vào hộp thư của Page sau
-- lúc chốt, hộp thư của khách (khóa luồng = mã người comment, không thì hộp thư mới nhất của khách).
WITH firsts AS (
    SELECT DISTINCT ON (cl.order_id) cl.order_id, cl.message_id, cl.conversation_id, cl.claimed_by, cl.claimed_at,
           cl.ask_status, cl.ask_reason, cl.ask_message_id, cl.last_reminded_at
    FROM conversation.live_comment_claims AS cl
    WHERE cl.live_session_id = @live_session_id
    ORDER BY cl.order_id, cl.claimed_at, cl.message_id
)
SELECT f.order_id, f.message_id, f.conversation_id, f.claimed_by, f.claimed_at, f.ask_status, f.ask_reason,
       f.last_reminded_at, o.code, o.grand_total, o.draft_expires_at, o.customer_id,
       coalesce(cu.full_name, '')::text AS customer_name, coalesce(u.display_name, '')::text AS claimed_by_name,
       coalesce(am.send_status, '')::text AS ask_send_status, coalesce(am.fail_reason, '')::text AS ask_fail_reason,
       EXISTS (SELECT 1
               FROM conversation.conversations AS ib
               JOIN conversation.messages AS r ON r.conversation_id = ib.id
               WHERE ib.channel_account_id = c.channel_account_id
                 AND ib.kind = 'inbox'
                 AND ib.customer_id = c.customer_id
                 AND r.direction = 'in'
                 AND r.sent_at > f.claimed_at) AS replied_after
FROM firsts AS f
JOIN ord.orders_v AS o ON o.id = f.order_id
JOIN conversation.conversations AS c ON c.id = f.conversation_id
LEFT JOIN customer.customers_v AS cu ON cu.id = o.customer_id
LEFT JOIN identity.users_v AS u ON u.id = f.claimed_by
LEFT JOIN conversation.messages AS am ON am.id = f.ask_message_id
WHERE o.status = 'draft' AND o.deleted_at IS NULL AND ord.order_visible(o.id)
ORDER BY f.claimed_at, f.order_id
LIMIT 500;

-- name: SessionClaimCounts :one
-- Số đơn có ghi nhận trong phiên live_session_id đã xác nhận (confirmed_at có, chưa hủy) và đã hủy vì quá hạn nháp.
SELECT count(*) FILTER (WHERE o.confirmed_at IS NOT NULL AND o.status <> 'cancelled')::int AS confirmed,
       count(*) FILTER (WHERE o.status = 'cancelled' AND o.cancel_reason = 'draft_expired')::int AS expired
FROM (SELECT DISTINCT cl.order_id FROM conversation.live_comment_claims AS cl
      WHERE cl.live_session_id = @live_session_id) AS d
JOIN ord.orders_v AS o ON o.id = d.order_id AND o.deleted_at IS NULL AND ord.order_visible(o.id);

-- name: SessionOrderClaims :many
-- Ghi nhận chính của các đơn có ghi nhận trong phiên live_session_id (order_ids rỗng: mọi đơn còn draft; không: đúng
-- các đơn đó, mọi trạng thái), kèm trạng thái đơn, theo giờ chốt (tối đa 500). Không khóa.
WITH firsts AS (
    SELECT DISTINCT ON (cl.order_id) cl.order_id, cl.message_id, cl.conversation_id, cl.claimed_at, cl.last_reminded_at
    FROM conversation.live_comment_claims AS cl
    WHERE cl.live_session_id = @live_session_id
      AND (cardinality(@order_ids::uuid[]) = 0 OR cl.order_id = ANY(@order_ids::uuid[]))
    ORDER BY cl.order_id, cl.claimed_at, cl.message_id
)
SELECT f.order_id, f.message_id, f.conversation_id, f.last_reminded_at, o.status
FROM firsts AS f
JOIN ord.orders_v AS o ON o.id = f.order_id
WHERE (cardinality(@order_ids::uuid[]) > 0 OR o.status = 'draft') AND o.deleted_at IS NULL AND ord.order_visible(o.id)
ORDER BY f.claimed_at, f.order_id
LIMIT 500;

-- name: MarkReminded :one
-- Ghi một lần nhắc vào ghi nhận chính message_id khi chưa nhắc lần nào hay lần cuối ≤ since (60 phút trước); câu
-- UPDATE có điều kiện là chốt chặn hai người bấm cùng lúc. Không dòng → pgx.ErrNoRows (đã nhắc gần đây).
UPDATE conversation.live_comment_claims
SET remind_count = remind_count + 1, last_reminded_at = @now
WHERE message_id = @message_id
  AND (last_reminded_at IS NULL OR last_reminded_at <= @since)
RETURNING remind_count;

-- name: LastRemindedAt :one
-- Lần nhắc cuối của ghi nhận message_id (sau khi MarkReminded không ghi).
SELECT last_reminded_at FROM conversation.live_comment_claims WHERE message_id = @message_id;

-- name: PendingDraftCountSince :one
-- Số đơn còn draft có ghi nhận trong các phiên live bắt đầu từ @since trên các Page được xem (hay mọi Page khi
-- all_pages), mỗi đơn một lần (số "thiếu địa chỉ hôm nay" trên menu Live, Task 637); cùng cách đếm với
-- PendingDraftsOfSession nhưng không giới hạn 500.
SELECT count(DISTINCT cl.order_id)::int AS pending
FROM conversation.live_comment_claims AS cl
JOIN conversation.live_sessions AS s ON s.id = cl.live_session_id
JOIN ord.orders_v AS o ON o.id = cl.order_id
WHERE s.started_at >= @since::timestamptz
  AND (@all_pages::boolean OR s.channel_account_id = ANY(@ids::uuid[]))
  AND o.status = 'draft' AND o.deleted_at IS NULL AND ord.order_visible(o.id);
