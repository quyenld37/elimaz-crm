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

-- name: GetWebsiteSettings :one
SELECT hotline, email, support_hours, zalo_url, facebook_url, instagram_url, tiktok_url, household, business_name, tax_code,
    coalesce(to_char(registered_on, 'YYYY-MM-DD'), '')::text AS registered_on, registered_at, address, representative,
    moit_url, version
FROM platform.website_settings
WHERE website_id = @website_id;

-- name: SaveWebsiteSettings :one
-- @expected là version người sửa đang thấy (0: chưa lưu lần nào). Không khớp → 0 dòng. Hai lần lưu đầu cùng lúc: lần sau
-- chờ lần trước rồi rơi vào nhánh UPDATE, version không khớp.
INSERT INTO platform.website_settings AS s (tenant_id, website_id, hotline, email, support_hours, zalo_url, facebook_url,
    instagram_url, tiktok_url, household, business_name, tax_code, registered_on, registered_at, address, representative,
    moit_url, updated_by, updated_at)
VALUES (@tenant_id, @website_id, @hotline, @email, @support_hours, @zalo_url, @facebook_url,
    @instagram_url, @tiktok_url, @household, @business_name, @tax_code, nullif(@registered_on::text, '')::date,
    @registered_at, @address, @representative, @moit_url, @updated_by, @updated_at)
ON CONFLICT (tenant_id, website_id) DO UPDATE
SET hotline = excluded.hotline, email = excluded.email, support_hours = excluded.support_hours,
    zalo_url = excluded.zalo_url, facebook_url = excluded.facebook_url, instagram_url = excluded.instagram_url,
    tiktok_url = excluded.tiktok_url, household = excluded.household, business_name = excluded.business_name,
    tax_code = excluded.tax_code, registered_on = excluded.registered_on, registered_at = excluded.registered_at,
    address = excluded.address, representative = excluded.representative, moit_url = excluded.moit_url,
    version = s.version + 1, updated_by = excluded.updated_by, updated_at = excluded.updated_at
WHERE s.version = @expected::int
RETURNING version;
