-- Tệp nhân viên tải thẳng lên kênh (HC-5, ADR-54). Giờ "bây giờ" do Go truyền vào (một đồng hồ cho ghi, đọc, dọn).

-- name: InsertOutgoingMedia :one
-- Ghi mã tệp kênh vừa trả cho hội thoại; hội thoại không còn → 0 dòng.
INSERT INTO conversation.outgoing_media (tenant_id, conversation_id, channel_account_id, content_id, kind, size,
                                         created_by, created_at, expires_at)
SELECT c.tenant_id, c.id, c.channel_account_id, @content_id, @kind, @size, @created_by, @created_at, @expires_at
FROM conversation.conversations AS c
WHERE c.id = @conversation_id
RETURNING id;

-- name: GetOutgoingMediaKind :one
-- Loại của tệp id thuộc hội thoại (kể cả đã hết hạn: lệnh gửi báo hết hạn dưới tin).
SELECT kind
FROM conversation.outgoing_media
WHERE id = @id
  AND conversation_id = @conversation_id;

-- name: GetSendableMedia :one
-- Mã tệp của kênh còn hạn lúc now; hết hạn hay đã dọn → 0 dòng.
SELECT content_id
FROM conversation.outgoing_media
WHERE id = @id
  AND conversation_id = @conversation_id
  AND expires_at > @now;

-- name: DeleteOldOutgoingMedia :execrows
-- Dọn mã tệp ghi trước mốc before.
DELETE FROM conversation.outgoing_media
WHERE created_at < @before;

-- name: KeepSentMediaLink :one
-- Bản sao của tin external_id tới sau khi tin của CRM đã sent: chép link của kênh vào tệp tải thẳng còn thiếu link.
-- Không phải tin gửi bằng mã tệp, hay đã có link → 0 dòng.
UPDATE conversation.messages
SET attachments = jsonb_set(attachments, '{0}',
                            (attachments -> 0) || jsonb_build_object('status', 'link', 'url', @url::text))
WHERE channel_account_id = @channel_account_id
  AND external_id = @external_id
  AND attachments #>> '{0,mediaId}' IS NOT NULL
  AND attachments #>> '{0,status}' = 'pending'
RETURNING conversation_id;
