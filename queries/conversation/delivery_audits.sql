-- Đối chiếu tin nhắn mỗi giờ khi Page chạy chỉ xem (kế hoạch M7, Task 266; MO03, T2). Mọi câu chạy trong
-- tenancy.WithTenant (RLS); không nội dung tin.

-- Ghi khung cần đối chiếu; đã có (lịch chạy hai lần trong một giờ) → không dòng nào trả về.
-- name: InsertDeliveryAudit :one
INSERT INTO conversation.delivery_audits (tenant_id, channel_account_id, window_start, window_end)
VALUES (@tenant_id, @channel_account_id, @window_start, @window_end)
ON CONFLICT (tenant_id, channel_account_id, window_start) DO NOTHING
RETURNING id;

-- Đọc không khóa (lệnh đối chiếu đọc trước khi gọi Meta).
-- name: GetDeliveryAudit :one
SELECT id, tenant_id, channel_account_id, window_start, window_end, status
FROM conversation.delivery_audits
WHERE id = @id;

-- Khóa dòng khi ghi kết quả (OnDone).
-- name: GetDeliveryAuditForUpdate :one
SELECT id, tenant_id, channel_account_id, window_start, window_end, status
FROM conversation.delivery_audits
WHERE id = @id
FOR UPDATE;

-- Chỉ đổi dòng còn pending: lệnh xong sau khi dòng đã failed (hết hạn) không ghi đè.
-- name: FinishDeliveryAudit :execrows
UPDATE conversation.delivery_audits
SET status = 'done', checked = @checked, missing = @missing, truncated = @truncated, finished_at = @now::timestamptz
WHERE id = @id AND status = 'pending';

-- name: FailDeliveryAudit :execrows
UPDATE conversation.delivery_audits
SET status = 'failed', finished_at = @now::timestamptz
WHERE id = @id AND status = 'pending';

-- Mã ngoài (tin, comment) đã có trong CRM của Page; chạy trong tx của OnDone.
-- name: ExistingExternalIDs :many
SELECT external_id::text AS external_id
FROM conversation.messages
WHERE channel_account_id = @channel_account_id AND external_id = ANY(@ids::text[]);

-- Các khung của Page trong [from, to) cho báo cáo T2.
-- name: ListDeliveryAudits :many
SELECT window_start, status, checked, missing, truncated
FROM conversation.delivery_audits
WHERE channel_account_id = @channel_account_id AND window_start >= @from_at AND window_start < @to_at
ORDER BY window_start;
