-- Nhắn xin tài khoản nhận tiền hoàn (màn Cần hoàn khách). Chạy trong tenancy.WithTenant, trong tx của bên gọi.

-- name: AccountAsks :many
-- Lần gần nhất shop nhắn xin tài khoản cho từng dòng hỏi (key, khách gốc, mã đơn, mốc bắt đầu): tin hộp thư đã ra tới
-- khách (không phải ghi chú, không phải tin đang chờ hay gửi hỏng, chưa thu hồi), gửi từ mốc bắt đầu, có mã đơn và chữ
-- "tài khoản" (không phân biệt hoa thường). Tính mọi hồ sơ đã gộp vào khách gốc và mọi Page: chỉ trả mốc giờ, không trả
-- nội dung, nên không lọc theo Page người gọi được xem. Dòng hỏi chưa có tin nào khớp thì không có trong kết quả.
SELECT a.key::uuid AS key, max(m.sent_at)::timestamptz AS asked_at
FROM (SELECT unnest(@keys::uuid[])         AS key,
             unnest(@roots::uuid[])        AS root,
             unnest(@codes::text[])        AS code,
             unnest(@since::timestamptz[]) AS since) AS a
JOIN customer.customers_v AS cu ON cu.root_id = a.root
JOIN conversation.conversations AS c ON c.customer_id = cu.id AND c.kind = 'inbox'
JOIN conversation.messages AS m ON m.conversation_id = c.id
WHERE m.direction = 'out'
  AND m.kind = 'message'
  AND coalesce(m.send_status, 'sent') = 'sent'
  AND m.removed_at IS NULL
  AND m.sent_at >= a.since
  AND a.code <> ''
  AND strpos(lower(m.body), lower(a.code)) > 0
  AND strpos(lower(m.body), 'tài khoản') > 0
GROUP BY a.key;
