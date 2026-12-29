-- Chăm sóc khách, đợt 1 (docs/plan/cham-soc-khach.md, việc 1–5). Chạy trong tenancy.WithTenant. Khách của việc, kết quả
-- là hồ sơ lúc ghi (m); mọi câu quy về hồ sơ gốc hiện tại (r). Giờ "bây giờ", đầu ngày, đầu tuần do Go truyền vào. note
-- là dữ liệu cá nhân. Thứ tự khóa: khách (nhóm 5) → care_tasks theo id → care_results → care_viewers.

-- name: ListOpenCareTasks :many
-- Mọi việc mở tới hạn trước until, để Go chia nhóm, sắp, đếm, cắt trang. Khách đang có việc không hài lòng thì việc mời
-- mua không hiện. Tìm: tên khớp mọi mẫu của names, hay gốc thuộc roots.
SELECT t.id, t.kind, t.due_at
FROM conversation.care_tasks AS t
JOIN customer.customers_v AS m ON m.id = t.customer_id
JOIN customer.customers_v AS r ON r.id = m.root_id
WHERE t.status = 'open'
  AND t.due_at < @until::timestamptz
  AND NOT r.do_not_contact
  AND r.deleted_at IS NULL
  AND (sqlc.narg(kind)::text IS NULL OR t.kind = sqlc.narg(kind)::text)
  AND (sqlc.narg(worked_by)::uuid IS NULL
       OR EXISTS (SELECT 1 FROM conversation.care_results AS l
                  WHERE l.id = t.last_result_id AND l.created_by = sqlc.narg(worked_by)::uuid))
  AND (NOT @searching::boolean
       OR r.id = ANY (@roots::uuid[])
       OR (cardinality(@names::text[]) > 0
           AND (r.name_search LIKE ALL (SELECT unnest(@names::text[])) OR m.name_search LIKE ALL (SELECT unnest(@names::text[])))))
  AND (t.kind NOT IN ('second', 'winback', 'vip', 'sell')
       OR NOT EXISTS (SELECT 1 FROM conversation.care_tasks AS u
                      JOIN customer.customers_v AS um ON um.id = u.customer_id
                      WHERE u.status = 'open' AND u.kind = 'unhappy' AND um.root_id = r.id));

-- name: CareTasksByID :many
SELECT t.id, m.root_id, t.kind, t.order_id, t.note, t.due_at, t.all_day, t.missed, t.status, t.last_result_id
FROM conversation.care_tasks AS t
JOIN customer.customers_v AS m ON m.id = t.customer_id
WHERE t.id = ANY (@ids::uuid[]);

-- name: OpenCareTasksOf :many
-- Việc đang mở của một khách (gốc root).
SELECT t.id
FROM conversation.care_tasks AS t
JOIN customer.customers_v AS m ON m.id = t.customer_id
WHERE t.status = 'open' AND m.root_id = @root_id
ORDER BY t.due_at, t.id;

-- name: CareCustomers :many
-- Thẻ khách của các gốc ids. phone: SĐT thêm trước nhất. wrong_phone: lần liên hệ có trả lời gần nhất là sai số và từ
-- đó chưa có SĐT nào được thêm.
SELECT r.id, r.code, r.full_name, r.delivered_count, r.returned_count, r.do_not_contact, r.no_ads,
       (r.deleted_at IS NOT NULL)::boolean AS deleted,
       coalesce((SELECT i.value
                 FROM customer.customer_identities_v AS i
                 JOIN customer.customers_v AS m ON m.id = i.customer_id
                 WHERE m.root_id = r.id AND i.kind = 'phone'
                 ORDER BY i.created_at, i.id
                 LIMIT 1), '')::text AS phone,
       coalesce((SELECT w.wrong AND NOT EXISTS (SELECT 1
                                                FROM customer.customer_identities_v AS i
                                                JOIN customer.customers_v AS m ON m.id = i.customer_id
                                                WHERE m.root_id = r.id AND i.kind = 'phone' AND i.created_at > w.at)
                 FROM (SELECT l.outcome = 'wrong_number' AS wrong, l.created_at AS at, l.id
                       FROM conversation.call_logs AS l
                       JOIN customer.customers_v AS m ON m.id = l.customer_id
                       WHERE m.root_id = r.id AND l.outcome <> 'no_answer'
                       UNION ALL
                       SELECT c.contact = 'wrong_number', c.created_at, c.id
                       FROM conversation.care_results AS c
                       JOIN customer.customers_v AS m ON m.id = c.customer_id
                       WHERE m.root_id = r.id
                         AND (c.contact = 'wrong_number' OR (c.method = 'call' AND c.contact <> 'no_answer'))) AS w
                 ORDER BY w.at DESC, w.id DESC
                 LIMIT 1), false)::boolean AS wrong_phone
FROM customer.customers_v AS r
WHERE r.id = ANY (@ids::uuid[]);

-- name: CareOrders :many
-- Đơn của việc, chỉ đơn người gọi được xem: món đầu (tên lưu trong đơn đã kèm màu, size); số món khác; lúc giao hay hoàn gần nhất.
SELECT o.id, o.code, (o.status = 'returned')::boolean AS returned,
       coalesce((SELECT i.name_snapshot
                 FROM ord.order_items_v AS i
                 WHERE i.order_id = o.id
                 ORDER BY i.position, i.id
                 LIMIT 1), '')::text AS item,
       greatest((SELECT count(*) FROM ord.order_items_v AS i WHERE i.order_id = o.id) - 1, 0)::int AS more_items,
       coalesce((SELECT max(h.occurred_at)
                 FROM ord.order_status_history_v AS h
                 WHERE h.order_id = o.id AND h.to_status = o.status), o.created_at)::timestamptz AS at
FROM ord.orders_v AS o
WHERE o.id = ANY (@ids::uuid[]) AND o.deleted_at IS NULL AND ord.order_visible(o.id);

-- name: CareChats :many
-- Hội thoại hộp thư khách nhắn gần nhất trên các Page người gọi được xem.
SELECT DISTINCT ON (m.root_id) m.root_id, c.id, c.last_customer_message_at, c.blocked_by_user
FROM conversation.conversations AS c
JOIN customer.customers_v AS m ON m.id = c.customer_id
WHERE m.root_id = ANY (@roots::uuid[])
  AND c.kind = 'inbox'
  AND (@all_pages::boolean OR c.channel_account_id = ANY (@pages::uuid[]))
ORDER BY m.root_id, c.last_customer_message_at DESC NULLS LAST, c.id DESC;

-- name: ListCareHistory :many
-- Các lần chăm sóc và các cuộc gọi ghi ở Hộp chat (own = false; chỉ Page được xem, không xem được Page nào thì không có), mới nhất trước, trang theo
-- (created_at, id) giảm dần. editable: kết quả của chính người gọi, trong ngày, và là lần gần nhất của khách.
WITH h AS (
    SELECT c.id, c.customer_id, c.task_id, c.kind, c.order_id, c.missed, c.contact, c.method, c.reason_id, c.happy,
           c.callback_at, c.note, c.created_by, c.created_at, true AS own
    FROM conversation.care_results AS c
    UNION ALL
    SELECT l.id, l.customer_id, NULL::uuid, NULL::text, l.order_id, 0,
           CASE WHEN l.outcome IN ('closed', 'other') THEN 'reached' ELSE l.outcome END, 'call', NULL::text,
           NULL::boolean, l.callback_at, l.note, l.created_by, l.created_at, false
    FROM conversation.call_logs AS l
    WHERE @all_pages::boolean
       OR (l.conversation_id IS NULL AND cardinality(@pages::uuid[]) > 0)
       OR EXISTS (SELECT 1 FROM conversation.conversations AS v
                WHERE v.id = l.conversation_id AND v.channel_account_id = ANY (@pages::uuid[]))
)
SELECT h.id, m.root_id, h.task_id, h.kind, h.missed, h.contact, h.method, h.reason_id, h.happy, h.callback_at, h.note,
       h.created_by, h.created_at, o.code AS order_code,
       (h.own AND h.created_by = @viewer_id::uuid AND h.created_at >= @today::timestamptz
        AND NOT EXISTS (SELECT 1
                        FROM conversation.care_results AS n
                        JOIN customer.customers_v AS nm ON nm.id = n.customer_id
                        WHERE nm.root_id = m.root_id AND (n.created_at, n.id) > (h.created_at, h.id)))::boolean AS editable
FROM h
JOIN customer.customers_v AS m ON m.id = h.customer_id
JOIN customer.customers_v AS r ON r.id = m.root_id
LEFT JOIN ord.orders_v AS o ON o.id = h.order_id AND ord.order_visible(o.id)
WHERE (h.created_at, h.id) < (@before_at::timestamptz, @before_id::uuid)
  AND (sqlc.narg(root_id)::uuid IS NULL OR m.root_id = sqlc.narg(root_id)::uuid)
  AND (sqlc.narg(code)::text IS NULL OR r.code = sqlc.narg(code)::text)
  AND (NOT @searching::boolean
       OR r.id = ANY (@roots::uuid[])
       OR (cardinality(@names::text[]) > 0
           AND (r.name_search LIKE ALL (SELECT unnest(@names::text[])) OR m.name_search LIKE ALL (SELECT unnest(@names::text[])))))
  AND (sqlc.narg(contact)::text IS NULL OR h.contact = sqlc.narg(contact)::text)
  AND (sqlc.narg(method)::text IS NULL OR h.method = sqlc.narg(method)::text)
  AND (sqlc.narg(reason_id)::text IS NULL OR h.reason_id = sqlc.narg(reason_id)::text)
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR h.created_at >= sqlc.narg(created_from)::timestamptz)
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR h.created_at < sqlc.narg(created_to)::timestamptz)
ORDER BY h.created_at DESC, h.id DESC
LIMIT @lim::int;

-- name: CareResultsByID :many
SELECT c.id, m.root_id, c.task_id, c.kind, c.missed, c.contact, c.method, c.reason_id, c.happy, c.callback_at, c.note,
       c.created_by, c.created_at, o.code AS order_code, false::boolean AS editable
FROM conversation.care_results AS c
JOIN customer.customers_v AS m ON m.id = c.customer_id
LEFT JOIN ord.orders_v AS o ON o.id = c.order_id AND ord.order_visible(o.id)
WHERE c.id = ANY (@ids::uuid[]);

-- name: CareStaff :many
-- Người có ghi chăm sóc từ since, cho ô lọc "Người làm gần nhất".
SELECT u.id, u.display_name
FROM identity.users_v AS u
WHERE EXISTS (SELECT 1 FROM conversation.care_results AS c WHERE c.created_by = u.id AND c.created_at >= @since)
ORDER BY u.display_name, u.id;

-- name: CareNames :many
SELECT id, display_name
FROM identity.users_v
WHERE id = ANY (@ids::uuid[]);

-- name: CountOpenCareTasks :many
SELECT kind, count(*)::int AS n
FROM conversation.care_tasks
WHERE status = 'open'
GROUP BY kind;

-- name: InsertCareTask :one
-- Khách đã có việc mở cùng kịch bản: 0 dòng (pgx.ErrNoRows).
INSERT INTO conversation.care_tasks (tenant_id, customer_id, kind, order_id, note, due_at, all_day, last_result_id,
                                     created_by, created_at)
VALUES (current_setting('app.tenant_id')::uuid, @customer_id, @kind, sqlc.narg(order_id), sqlc.narg(note), @due_at,
        @all_day, sqlc.narg(last_result_id), @created_by, @now)
ON CONFLICT (tenant_id, customer_id, kind) WHERE status = 'open' AND kind NOT IN ('sell', 'other') DO NOTHING
RETURNING id;

-- name: InsertGiftCareTasks :execrows
-- Việc báo mã vừa tặng, mỗi khách một việc (customers và notes cùng thứ tự).
INSERT INTO conversation.care_tasks (tenant_id, customer_id, kind, note, due_at, all_day, created_by, created_at)
SELECT current_setting('app.tenant_id')::uuid, g.customer_id, 'sell', g.note, @due_at::timestamptz, true, @created_by::uuid,
       @now::timestamptz
FROM (SELECT unnest(@customers::uuid[]) AS customer_id, unnest(@notes::text[]) AS note) AS g;

-- name: LockCareTasks :many
-- Khóa các việc của nhóm khách theo id: việc đang mở và các việc nêu tên. Bên gọi đã khóa khách.
SELECT id, kind, order_id, due_at, all_day, missed, status, close_reason, closed_at, last_result_id
FROM conversation.care_tasks
WHERE customer_id = ANY (@members::uuid[])
  AND (status = 'open' OR id = ANY (@ids::uuid[]))
ORDER BY id
FOR UPDATE;

-- name: SetCareTask :exec
-- Ghi lại toàn bộ phần đổi được của một việc đã khóa.
UPDATE conversation.care_tasks
SET due_at         = @due_at,
    all_day        = @all_day,
    missed         = @missed,
    status         = @status,
    close_reason   = sqlc.narg(close_reason),
    closed_at      = sqlc.narg(closed_at),
    last_result_id = sqlc.narg(last_result_id)
WHERE id = @id;

-- name: InsertCareResult :one
INSERT INTO conversation.care_results (tenant_id, customer_id, task_id, kind, order_id, missed, contact, method, reason_id,
                                       happy, callback_at, note, created_by, created_at)
VALUES (current_setting('app.tenant_id')::uuid, @customer_id, sqlc.narg(task_id), sqlc.narg(kind), sqlc.narg(order_id),
        @missed, @contact, @method, sqlc.narg(reason_id), sqlc.narg(happy), sqlc.narg(callback_at), sqlc.narg(note),
        @created_by, @created_at)
RETURNING id;

-- name: UpdateCareResult :exec
UPDATE conversation.care_results
SET contact     = @contact,
    method      = @method,
    reason_id   = sqlc.narg(reason_id),
    happy       = sqlc.narg(happy),
    callback_at = sqlc.narg(callback_at),
    note        = sqlc.narg(note)
WHERE id = @id;

-- name: SetCareResultBefore :exec
UPDATE conversation.care_results
SET before = @before
WHERE id = @id;

-- name: GetCareResult :one
SELECT id, customer_id, task_id, kind, order_id, missed, contact, before, created_by, created_at
FROM conversation.care_results
WHERE id = @id;

-- name: LatestCareResult :one
-- Kết quả gần nhất của nhóm khách; đọc sau khi đã khóa khách.
SELECT id
FROM conversation.care_results
WHERE customer_id = ANY (@members::uuid[])
ORDER BY created_at DESC, id DESC
LIMIT 1;

-- name: TouchCareViewer :exec
INSERT INTO conversation.care_viewers (tenant_id, task_id, user_id, expires_at)
VALUES (current_setting('app.tenant_id')::uuid, @task_id, @user_id, @expires_at)
ON CONFLICT (tenant_id, task_id, user_id) DO UPDATE
SET expires_at = EXCLUDED.expires_at;

-- name: ListCareViewers :many
-- Người khác đang mở việc.
SELECT u.display_name
FROM conversation.care_viewers AS w
JOIN identity.users_v AS u ON u.id = w.user_id
WHERE w.task_id = @task_id AND w.user_id <> @viewer_id AND w.expires_at > @now
ORDER BY u.display_name, u.id;

-- name: DeleteExpiredCareViewers :exec
DELETE FROM conversation.care_viewers
WHERE expires_at <= @now;

-- name: GenerateOrderCareTasks :execrows
-- Sinh việc hỏi thăm (asking) hay việc sau đơn hoàn từ các đơn sang delivered, returned kể từ since; mỗi khách một việc.
-- Đơn đã được phủ khi khách còn việc cùng loại đang mở, việc của chính đơn đó, hay việc đã làm sau lúc đơn đổi trạng
-- thái; hỏi thăm còn gộp đơn giao trong bảy ngày sau lần sinh việc trước. Đơn đã xin đổi trả thì không hỏi thăm.
WITH p AS (
    SELECT @asking::boolean AS asking, @days::int AS days, @since::timestamptz AS since, @now::timestamptz AS now
)
INSERT INTO conversation.care_tasks (tenant_id, customer_id, kind, order_id, due_at, all_day, created_at)
SELECT DISTINCT ON (r.id) r.tenant_id, r.id, CASE WHEN p.asking THEN 'ask' ELSE 'returned' END, o.id,
       CASE WHEN p.asking
            THEN (date_trunc('day', h.occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh') + p.days * interval '1 day'
                  + interval '23 hours 59 minutes') AT TIME ZONE 'Asia/Ho_Chi_Minh'
            ELSE h.occurred_at + interval '24 hours' END,
       p.asking, p.now
FROM p
JOIN ord.order_status_history_v AS h ON h.to_status = CASE WHEN p.asking THEN 'delivered' ELSE 'returned' END
JOIN ord.orders_v AS o ON o.id = h.order_id AND o.status = h.to_status
JOIN customer.customers_v AS m ON m.id = o.customer_id
JOIN customer.customers_v AS r ON r.id = m.root_id
WHERE h.occurred_at >= p.since
  AND h.occurred_at <= p.now
  AND o.deleted_at IS NULL
  AND o.order_type <> 'customer_return'
  AND r.deleted_at IS NULL
  AND NOT r.do_not_contact
  AND NOT EXISTS (SELECT 1
                  FROM conversation.care_tasks AS t
                  JOIN customer.customers_v AS tm ON tm.id = t.customer_id
                  WHERE tm.root_id = r.id
                    AND t.kind = CASE WHEN p.asking THEN 'ask' ELSE 'returned' END
                    AND (t.status = 'open'
                         OR t.order_id = o.id
                         OR (t.status = 'done'
                             AND (t.closed_at >= h.occurred_at
                                  OR (p.asking AND t.created_at > h.occurred_at - interval '7 days')))))
  AND NOT (p.asking
           AND (EXISTS (SELECT 1 FROM ord.order_requests_v AS q
                        WHERE q.order_id = o.id AND q.kind IN ('exchange', 'return') AND q.status <> 'cancelled')
                OR EXISTS (SELECT 1 FROM ord.returns_v AS p2 WHERE p2.order_id = o.id AND p2.status <> 'cancelled')))
ORDER BY r.id, h.occurred_at, o.id
ON CONFLICT DO NOTHING;

-- name: GenerateSalesCareTasks :execrows
-- Sinh việc mời mua. second: khách mới nhận một đơn, đã qua days ngày, lần phản hồi gần nhất không phải chưa hài lòng,
-- chưa từng có việc này. winback: khách từ hai đơn, quá hai lần nhịp mua và quá days ngày. vip: như winback, cho khách
-- mang nhãn vip_tag, kể cả mới một đơn; vip_since có (kịch bản VIP đang bật) thì winback chừa các khách đó. winback, vip: chưa có việc mời mua nào từ lần mua cuối. Mọi loại: lần mua cuối sau
-- lúc bật (since), không có đơn mới, không có việc không hài lòng đang mở.
WITH p AS (
    SELECT @kind::text AS kind, @days::int AS days, @since::timestamptz AS since, @due_at::timestamptz AS due_at,
           @now::timestamptz AS now, sqlc.narg(vip_tag)::uuid AS vip_tag,
           sqlc.narg(vip_since)::timestamptz AS vip_since
)
INSERT INTO conversation.care_tasks (tenant_id, customer_id, kind, due_at, all_day, created_at)
SELECT r.tenant_id, r.id, p.kind, p.due_at, true, p.now
FROM customer.customers_v AS r
CROSS JOIN p
WHERE r.id = r.root_id
  AND r.deleted_at IS NULL
  AND NOT r.do_not_contact
  AND NOT r.no_ads
  AND r.last_purchase_at >= p.since
  AND r.last_purchase_at <= p.now - p.days * interval '1 day'
  AND r.delivered_count >= 1
  AND (p.kind = 'vip' OR (r.delivered_count = 1) = (p.kind = 'second'))
  AND (p.kind = 'second'
       OR (p.kind = 'vip') = (coalesce(r.last_purchase_at >= p.vip_since, false)
                              AND EXISTS (SELECT 1
                                          FROM customer.customer_tag_links_v AS l
                                          JOIN customer.customers_v AS lm ON lm.id = l.customer_id
                                          WHERE lm.root_id = r.id AND l.tag_id = p.vip_tag)))
  AND r.last_purchase_at <= p.now
      - 2 * (r.last_purchase_at - r.first_purchase_at) / greatest(r.delivered_count - 1, 1)
  AND NOT EXISTS (SELECT 1
                  FROM conversation.care_tasks AS t
                  JOIN customer.customers_v AS tm ON tm.id = t.customer_id
                  WHERE tm.root_id = r.id
                    AND ((t.kind = 'unhappy' AND t.status = 'open')
                         OR (p.kind = 'second' AND t.kind = 'second')
                         OR (t.kind IN ('second', 'winback', 'vip') AND t.created_at >= r.last_purchase_at)))
  AND NOT EXISTS (SELECT 1
                  FROM ord.orders_v AS o
                  JOIN customer.customers_v AS om ON om.id = o.customer_id
                  WHERE om.root_id = r.id AND o.deleted_at IS NULL AND o.order_type <> 'customer_return'
                    AND o.status NOT IN ('draft', 'cancelled', 'returned') AND o.created_at > r.last_purchase_at)
  AND (p.kind <> 'second'
       OR coalesce((SELECT c.happy
                    FROM conversation.care_results AS c
                    JOIN customer.customers_v AS cm ON cm.id = c.customer_id
                    WHERE cm.root_id = r.id AND c.happy IS NOT NULL
                    ORDER BY c.created_at DESC, c.id DESC
                    LIMIT 1), true))
ORDER BY r.id
ON CONFLICT DO NOTHING;

-- name: CloseStaleCareTasks :execrows
-- Đóng việc không còn phải làm. Việc đang có người ghi kết quả (bị khóa) để lượt sau.
WITH stale AS (
    SELECT t.id,
           CASE WHEN r.deleted_at IS NOT NULL THEN 'customer_deleted'
                WHEN r.do_not_contact THEN 'do_not_contact'
                WHEN r.no_ads AND t.kind IN ('second', 'winback', 'vip', 'sell') THEN 'no_ads'
                WHEN t.kind = 'ask' AND t.order_id IS NOT NULL AND NOT EXISTS (
                    SELECT 1 FROM ord.orders_v AS o
                    WHERE o.id = t.order_id AND o.status = 'delivered' AND o.deleted_at IS NULL) THEN 'order_changed'
                WHEN t.kind = 'ask' AND t.order_id IS NOT NULL AND (
                    EXISTS (SELECT 1 FROM ord.order_requests_v AS q
                            WHERE q.order_id = t.order_id AND q.kind IN ('exchange', 'return') AND q.status <> 'cancelled')
                    OR EXISTS (SELECT 1 FROM ord.returns_v AS p
                               WHERE p.order_id = t.order_id AND p.status <> 'cancelled')) THEN 'return_requested'
                WHEN t.kind IN ('second', 'winback', 'vip', 'sell') AND EXISTS (
                    SELECT 1 FROM ord.orders_v AS o
                    JOIN customer.customers_v AS om ON om.id = o.customer_id
                    WHERE om.root_id = r.id AND o.deleted_at IS NULL AND o.order_type <> 'customer_return'
                      AND o.status NOT IN ('draft', 'cancelled') AND o.created_at > t.created_at) THEN 'bought'
                WHEN t.kind = 'winback' AND EXISTS (
                    SELECT 1 FROM conversation.conversations AS c
                    JOIN customer.customers_v AS cm ON cm.id = c.customer_id
                    WHERE cm.root_id = r.id AND c.last_customer_message_at > t.created_at) THEN 'messaged'
                WHEN t.kind NOT IN ('sell', 'other') AND EXISTS (
                    SELECT 1 FROM conversation.care_tasks AS d
                    JOIN customer.customers_v AS dm ON dm.id = d.customer_id
                    WHERE dm.root_id = r.id AND d.kind = t.kind AND d.status = 'open' AND d.id < t.id) THEN 'merged'
           END AS reason
    FROM conversation.care_tasks AS t
    JOIN customer.customers_v AS m ON m.id = t.customer_id
    JOIN customer.customers_v AS r ON r.id = m.root_id
    WHERE t.status = 'open'
),
locked AS (
    SELECT t.id, s.reason
    FROM conversation.care_tasks AS t
    JOIN stale AS s ON s.id = t.id
    WHERE s.reason IS NOT NULL AND t.status = 'open'
    ORDER BY t.id
    FOR UPDATE OF t SKIP LOCKED
)
UPDATE conversation.care_tasks AS t
SET status = 'closed', close_reason = locked.reason, closed_at = @now::timestamptz
FROM locked
WHERE t.id = locked.id;

-- name: DeferSalesCareTasks :execrows
-- Khách đã được liên hệ đủ weekly_max lần từ đầu tuần: việc mời mua tới hạn trong tuần này lùi sang due_at của tuần sau.
-- Việc khách đã hẹn giờ thì giữ.
WITH locked AS (
    SELECT t.id
    FROM conversation.care_tasks AS t
    JOIN customer.customers_v AS m ON m.id = t.customer_id
    WHERE t.status = 'open' AND t.kind IN ('second', 'winback', 'vip') AND t.all_day AND t.due_at < @next_week
      AND ((SELECT count(*) FROM conversation.care_results AS c
            JOIN customer.customers_v AS cm ON cm.id = c.customer_id
            WHERE cm.root_id = m.root_id AND c.created_at >= @week)
           + (SELECT count(*) FROM conversation.call_logs AS l
              JOIN customer.customers_v AS lm ON lm.id = l.customer_id
              WHERE lm.root_id = m.root_id AND l.created_at >= @week)) >= @weekly_max::int
    ORDER BY t.id
    FOR UPDATE OF t SKIP LOCKED
)
UPDATE conversation.care_tasks AS t
SET due_at = @due_at
FROM locked
WHERE t.id = locked.id;

-- name: CloseCareTasksOfKind :exec
-- Tắt kịch bản và đóng hết việc đang mở của nó.
UPDATE conversation.care_tasks
SET status = 'closed', close_reason = 'rule_off', closed_at = @now::timestamptz
WHERE id IN (SELECT t.id FROM conversation.care_tasks AS t
             WHERE t.status = 'open' AND t.kind = @kind
             ORDER BY t.id
             FOR UPDATE);

-- name: ShiftAskCareTasks :exec
-- Đổi số ngày của kịch bản hỏi thăm: việc máy sinh mà chưa ai làm dời hạn theo.
WITH p AS (SELECT @days::int AS days)
UPDATE conversation.care_tasks AS k
SET due_at = k.due_at + p.days * interval '1 day'
FROM p
WHERE k.id IN (SELECT t.id FROM conversation.care_tasks AS t
             WHERE t.status = 'open' AND t.kind = 'ask' AND t.created_by IS NULL AND t.last_result_id IS NULL
             ORDER BY t.id
             FOR UPDATE);

-- name: PreviewOrderCare :one
-- Số khách có đơn sang trạng thái status từ since.
SELECT count(DISTINCT m.root_id)::int
FROM ord.order_status_history_v AS h
JOIN ord.orders_v AS o ON o.id = h.order_id AND o.status = h.to_status
JOIN customer.customers_v AS m ON m.id = o.customer_id
WHERE h.to_status = @status AND h.occurred_at >= @since AND o.deleted_at IS NULL AND o.order_type <> 'customer_return';

-- name: PreviewUnhappyCare :one
SELECT count(DISTINCT m.root_id)::int
FROM conversation.care_results AS c
JOIN customer.customers_v AS m ON m.id = c.customer_id
WHERE c.happy = false AND c.created_at >= @since;

-- name: PreviewSalesCare :one
-- Số khách tới lượt mời mua trong khoảng (since, now], nếu kịch bản bật với days ngày.
WITH p AS (
    SELECT @kind::text AS kind, @days::int AS days, @since::timestamptz AS since, @now::timestamptz AS now,
           sqlc.narg(vip_tag)::uuid AS vip_tag
),
d AS (
    SELECT r.last_purchase_at
           + greatest(p.days * interval '1 day',
                      2 * (r.last_purchase_at - r.first_purchase_at) / greatest(r.delivered_count - 1, 1)) AS at
    FROM customer.customers_v AS r
    CROSS JOIN p
    WHERE r.id = r.root_id AND r.deleted_at IS NULL AND NOT r.do_not_contact AND NOT r.no_ads
      AND r.last_purchase_at IS NOT NULL
      AND r.delivered_count >= 1 AND (p.kind = 'vip' OR (r.delivered_count = 1) = (p.kind = 'second'))
      AND (p.kind <> 'vip'
           OR EXISTS (SELECT 1
                      FROM customer.customer_tag_links_v AS l
                      JOIN customer.customers_v AS lm ON lm.id = l.customer_id
                      WHERE lm.root_id = r.id AND l.tag_id = p.vip_tag))
)
SELECT count(*)::int
FROM d
CROSS JOIN p
WHERE d.at > p.since AND d.at <= p.now;
