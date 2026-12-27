-- Website của shop (WS-1). Chạy trong ngữ cảnh tenant (RLS); gói internal/platform/websites là chỗ duy nhất dùng.

-- name: ListWebsites :many
SELECT id, code, name, domain, blocks, is_default, version
FROM platform.websites
ORDER BY is_default DESC, created_at, id;

-- name: EnsureDefaultWebsite :exec
-- Chủ bảng gọi lúc tạo shop. Shop đã có website mặc định (kể cả mã khác) thì không đổi gì.
INSERT INTO platform.websites (tenant_id, code, name, domain, blocks, is_default)
VALUES (@tenant_id, @code, @name, @domain, @blocks::text[], true)
ON CONFLICT (tenant_id) WHERE is_default DO NOTHING;
