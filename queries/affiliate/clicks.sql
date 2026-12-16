-- Link, lượt bấm (Task 291). Không IP, không user agent trong database.

-- name: InsertLink :one
-- Cùng đường dẫn chưa lưu trữ → trả link cũ (giữ nhãn cũ).
INSERT INTO affiliate.affiliate_links (tenant_id, affiliate_id, landing_path, label, created_at)
VALUES (current_setting('app.tenant_id')::uuid, @affiliate_id, @landing_path, @label, @now)
ON CONFLICT (tenant_id, affiliate_id, landing_path) WHERE archived_at IS NULL DO UPDATE SET archived_at = NULL
RETURNING *;

-- name: ArchiveLink :execrows
UPDATE affiliate.affiliate_links SET archived_at = @now::timestamptz
WHERE id = @id AND affiliate_id = @affiliate_id AND archived_at IS NULL;

-- name: CountLinks :one
SELECT count(*)::int FROM affiliate.affiliate_links WHERE affiliate_id = @affiliate_id AND archived_at IS NULL;

-- name: ListLinks :many
-- Kèm lượt bấm được tính từ mốc since.
SELECT sqlc.embed(l),
       (SELECT count(*) FROM affiliate.affiliate_clicks AS c
        WHERE c.tenant_id = l.tenant_id AND c.link_id = l.id AND c.not_counted_reason = ''
          AND c.clicked_at >= @since)::int AS clicks
FROM affiliate.affiliate_links AS l
WHERE l.affiliate_id = @affiliate_id AND l.archived_at IS NULL
ORDER BY l.id DESC
LIMIT 200;

-- name: LinkByPath :one
SELECT id FROM affiliate.affiliate_links
WHERE affiliate_id = @affiliate_id AND landing_path = @landing_path AND archived_at IS NULL;

-- name: GetClick :one
SELECT * FROM affiliate.affiliate_clicks WHERE id = @id;

-- name: SessionClicks :one
-- Lượt của phiên: cùng CTV từ dup_since, mọi CTV từ rate_since.
SELECT count(*) FILTER (WHERE affiliate_id = @affiliate_id AND not_counted_reason = ''
                          AND clicked_at > @dup_since::timestamptz)::int AS same_affiliate,
       count(*) FILTER (WHERE clicked_at > @rate_since::timestamptz)::int AS total
FROM affiliate.affiliate_clicks
WHERE session_key = @session_key AND clicked_at > least(@dup_since::timestamptz, @rate_since::timestamptz);

-- name: InsertClick :execrows
INSERT INTO affiliate.affiliate_clicks (id, tenant_id, affiliate_id, link_id, code_used, session_key, landing_path, ua_class,
                                        not_counted_reason, clicked_at, received_at)
VALUES (@id, current_setting('app.tenant_id')::uuid, @affiliate_id, sqlc.narg(link_id)::uuid, @code_used, @session_key,
        @landing_path, @ua_class, @not_counted_reason, @clicked_at, @received_at)
ON CONFLICT DO NOTHING;

-- name: CodeActiveAt :one
-- Mã còn hiệu lực lúc at và thuộc CTV này.
SELECT EXISTS (
    SELECT 1 FROM affiliate.affiliate_codes
    WHERE code = @code AND affiliate_id = @affiliate_id AND active_from <= @at::timestamptz
      AND (retired_at IS NULL OR retired_at > @at::timestamptz));

-- name: DeleteOldClicks :execrows
DELETE FROM affiliate.affiliate_clicks
WHERE (tenant_id, id) IN (
    SELECT c.tenant_id, c.id FROM affiliate.affiliate_clicks AS c
    WHERE c.clicked_at < @before
    ORDER BY c.clicked_at
    LIMIT 5000
    FOR UPDATE SKIP LOCKED);
