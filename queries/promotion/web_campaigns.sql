-- Chiến dịch giảm giá web (kế hoạch M5, Task 452). Mọi câu chạy trong tx tenant của bên gọi (RLS lọc theo tenant).
-- Đọc catalog chỉ qua view products_v, variants_v, categories_v. Ghi chiến dịch, đích chỉ sau khi khóa dòng chiến
-- dịch (ADR-46 nhóm 10: web_campaigns → web_campaign_targets).

-- name: InsertWebCampaign :one
-- id do bên gọi sinh (uuid v4); trùng id hay link_key → 0 dòng (không hỏng tx), bên gọi sinh lại.
INSERT INTO promotion.web_campaigns (id, tenant_id, seller_id, name, percent, scope, allow_coupon, clearance, applies_to,
                                     starts_at, ends_at, created_by)
VALUES (@id, NULLIF(current_setting('app.tenant_id', true), '')::uuid, @seller_id, @name, @percent, @scope,
        @allow_coupon, @clearance, @applies_to, @starts_at, @ends_at, @created_by)
ON CONFLICT DO NOTHING
RETURNING id, seller_id, name, percent, scope, allow_coupon, clearance, applies_to, starts_at, ends_at, state, link_key, revision,
          preview_revision, preview_models, preview_variants, created_by, created_at, updated_by, updated_at;

-- name: WebCampaignByID :one
SELECT id, seller_id, name, percent, scope, allow_coupon, clearance, applies_to, starts_at, ends_at, state, link_key, revision,
       preview_revision, preview_models, preview_variants, created_by, created_at, updated_by, updated_at
FROM promotion.web_campaigns
WHERE id = @id AND seller_id = @seller_id AND deleted_at IS NULL;

-- name: WebCampaignByIDForUpdate :one
-- Mọi lệnh ghi: khóa dòng chiến dịch trước đích của nó (ADR-46 nhóm 10).
SELECT id, seller_id, name, percent, scope, allow_coupon, clearance, applies_to, starts_at, ends_at, state, link_key, revision,
       preview_revision, preview_models, preview_variants, created_by, created_at, updated_by, updated_at
FROM promotion.web_campaigns
WHERE id = @id AND seller_id = @seller_id AND deleted_at IS NULL
FOR UPDATE;

-- name: UpdateWebCampaign :one
-- Lưu nội dung (bên gọi đã khóa dòng, so revision): revision + 1; bản xem trước cũ tự hết hiệu lực (preview_revision
-- khác revision mới).
UPDATE promotion.web_campaigns
SET name = @name, percent = @percent, scope = @scope, allow_coupon = @allow_coupon, clearance = @clearance,
    applies_to = @applies_to, starts_at = @starts_at, ends_at = @ends_at, revision = revision + 1, updated_by = @updated_by, updated_at = now()
WHERE id = @id AND revision = @revision AND deleted_at IS NULL
RETURNING id, seller_id, name, percent, scope, allow_coupon, clearance, applies_to, starts_at, ends_at, state, link_key, revision,
          preview_revision, preview_models, preview_variants, created_by, created_at, updated_by, updated_at;

-- name: SetWebCampaignPreview :exec
-- Ghi bản xem trước cho đúng revision hiện tại (không tăng revision, không phát sự kiện).
UPDATE promotion.web_campaigns
SET preview_revision = revision, preview_models = @preview_models, preview_variants = @preview_variants
WHERE id = @id AND revision = @revision AND deleted_at IS NULL;

-- name: SetWebCampaignState :one
UPDATE promotion.web_campaigns
SET state = @state, revision = revision + 1, updated_by = @updated_by, updated_at = now()
WHERE id = @id AND revision = @revision AND deleted_at IS NULL
RETURNING id, seller_id, name, percent, scope, allow_coupon, clearance, applies_to, starts_at, ends_at, state, link_key, revision,
          preview_revision, preview_models, preview_variants, created_by, created_at, updated_by, updated_at;

-- name: SoftDeleteWebCampaign :one
UPDATE promotion.web_campaigns
SET deleted_at = now(), revision = revision + 1, updated_by = @updated_by, updated_at = now()
WHERE id = @id AND revision = @revision AND deleted_at IS NULL
RETURNING revision;

-- name: DeleteWebCampaignTargets :exec
DELETE FROM promotion.web_campaign_targets
WHERE campaign_id = @campaign_id;

-- name: InsertWebCampaignTargets :exec
INSERT INTO promotion.web_campaign_targets (tenant_id, campaign_id, target_kind, target_id)
SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid, @campaign_id::uuid, @target_kind::text, t
FROM unnest(sqlc.arg(target_ids)::uuid[]) AS t;

-- name: WebCampaignTargets :many
SELECT campaign_id, target_id
FROM promotion.web_campaign_targets
WHERE campaign_id = ANY(sqlc.arg(campaign_ids)::uuid[])
ORDER BY campaign_id, target_id;

-- name: WebCampaignCover :many
-- Danh mục mà chiến dịch theo danh mục phủ (KM-4): các danh mục đã chọn cộng mọi danh mục con cháu còn dùng. UNION bỏ
-- trùng (chọn cả cha lẫn con) và dừng được kể cả khi cây có vòng.
WITH RECURSIVE cover AS (
    SELECT t.campaign_id, t.target_id AS category_id
    FROM promotion.web_campaign_targets AS t
    WHERE t.campaign_id = ANY(sqlc.arg(campaign_ids)::uuid[]) AND t.target_kind = 'category'
    UNION
    SELECT cover.campaign_id, c.category_id
    FROM cover
    JOIN catalog.categories_v AS c ON c.parent_id = cover.category_id AND c.status = 'active'
)
SELECT cover.campaign_id::uuid AS campaign_id, cover.category_id::uuid AS category_id
FROM cover
ORDER BY 1, 2;

-- name: OverlappingWebCampaigns :many
-- Chiến dịch khác của người bán đã bật, chưa hết giờ và chồng giờ với [@starts_at, @ends_at) (xem trước: báo trùng).
SELECT id, seller_id, name, percent, scope, allow_coupon, clearance, applies_to, starts_at, ends_at, state, link_key, revision,
       preview_revision, preview_models, preview_variants, created_by, created_at, updated_by, updated_at
FROM promotion.web_campaigns
WHERE seller_id = @seller_id AND id <> @id AND state = 'enabled' AND deleted_at IS NULL AND ends_at > now()
  AND starts_at < @ends_at AND ends_at > @starts_at
ORDER BY id;

-- name: ListWebCampaigns :many
-- Mới nhất trước (created_at, id giảm dần), con trỏ là id của dòng cuối trang trước. status tính như
-- promotion.CampaignStatus với mốc @now của bên gọi; q tìm trong tên (không phân biệt hoa thường).
SELECT id, seller_id, name, percent, scope, allow_coupon, clearance, applies_to, starts_at, ends_at, state, link_key, revision,
       preview_revision, preview_models, preview_variants, created_by, created_at, updated_by, updated_at
FROM promotion.web_campaigns AS c
WHERE c.seller_id = @seller_id AND c.deleted_at IS NULL
  AND (sqlc.narg(q)::text IS NULL OR c.name ILIKE '%' || sqlc.narg(q)::text || '%')
  AND (sqlc.narg(status)::text IS NULL OR sqlc.narg(status)::text = CASE
          WHEN c.state IN ('draft', 'paused') THEN c.state
          WHEN @now::timestamptz < c.starts_at THEN 'scheduled'
          WHEN @now::timestamptz >= c.ends_at THEN 'ended'
          ELSE 'active' END)
  AND (sqlc.narg(after)::uuid IS NULL OR (c.created_at, c.id) < (
          SELECT a.created_at, a.id FROM promotion.web_campaigns AS a WHERE a.id = sqlc.narg(after)::uuid))
ORDER BY c.created_at DESC, c.id DESC
LIMIT @row_limit;

-- name: LiveWebCampaigns :many
-- Chiến dịch đã bật, chưa xóa, chưa hết giờ ở @now (đang chạy hoặc đã hẹn giờ); seller_id rỗng = mọi người bán.
SELECT id, seller_id, name, percent, scope, allow_coupon, clearance, applies_to, starts_at, ends_at, state, link_key, revision,
       preview_revision, preview_models, preview_variants, created_by, created_at, updated_by, updated_at
FROM promotion.web_campaigns
WHERE state = 'enabled' AND deleted_at IS NULL AND ends_at > @now::timestamptz
  AND (sqlc.narg(seller_id)::uuid IS NULL OR seller_id = sqlc.narg(seller_id)::uuid)
ORDER BY id;

-- name: WebCampaignByLinkKey :one
SELECT id, seller_id, name, percent, scope, allow_coupon, clearance, applies_to, starts_at, ends_at, state, link_key, revision,
       preview_revision, preview_models, preview_variants, created_by, created_at, updated_by, updated_at
FROM promotion.web_campaigns
WHERE link_key = @link_key AND deleted_at IS NULL;

-- name: CoveredVariants :many
-- Biến thể đang bán của người bán thuộc phạm vi (all; mẫu trong product_ids; danh mục của mẫu trong category_ids),
-- theo mẫu rồi biến thể. Xem trước, bật chiến dịch đếm trên tập này.
SELECT v.product_id, p.category_id, v.product_name, v.variant_id, v.sku, v.price
FROM catalog.variants_v AS v
JOIN catalog.products_v AS p ON p.product_id = v.product_id AND p.seller_id = v.seller_id
WHERE v.seller_id = @seller_id AND v.sellable AND p.deleted_at IS NULL
  AND (@scope::text = 'all'
       OR (@scope::text = 'products' AND v.product_id = ANY(sqlc.arg(product_ids)::uuid[]))
       OR (@scope::text = 'categories' AND p.category_id = ANY(sqlc.arg(category_ids)::uuid[])))
ORDER BY v.product_id, v.variant_id;

-- name: ExistingProducts :many
-- Mã mẫu (chưa xóa) của người bán trong ids: kiểm đích khi lưu.
SELECT product_id
FROM catalog.products_v
WHERE seller_id = @seller_id AND deleted_at IS NULL AND product_id = ANY(sqlc.arg(ids)::uuid[]);

-- name: ExistingCategories :many
SELECT category_id
FROM catalog.categories_v
WHERE category_id = ANY(sqlc.arg(ids)::uuid[]);

-- name: TargetProducts :many
-- Chọn đích loại mẫu: mẫu chưa xóa của người bán, q theo mã hoặc tên (không dấu), theo id; con trỏ là id cuối trang.
SELECT product_id AS id, code, name
FROM catalog.products_v
WHERE seller_id = @seller_id AND deleted_at IS NULL
  AND (sqlc.narg(q)::text IS NULL OR code ILIKE '%' || sqlc.narg(q)::text || '%'
       OR name_search LIKE '%' || sqlc.narg(q_folded)::text || '%')
  AND (sqlc.narg(after)::uuid IS NULL OR product_id > sqlc.narg(after)::uuid)
ORDER BY product_id
LIMIT @row_limit;

-- name: TargetCategories :many
-- model_count: số mẫu đang bán, chưa xóa của người bán trong danh mục và mọi danh mục con còn dùng (Task 487, KM-4).
WITH RECURSIVE tree AS (
    SELECT r.category_id AS root_id, r.category_id FROM catalog.categories_v AS r
    UNION
    SELECT tree.root_id, k.category_id
    FROM tree
    JOIN catalog.categories_v AS k ON k.parent_id = tree.category_id AND k.status = 'active'
)
SELECT c.category_id AS id, c.slug AS code, c.name,
       (SELECT count(*) FROM catalog.products_v AS p
        WHERE p.seller_id = @seller_id AND p.deleted_at IS NULL AND p.status = 'active'
          AND p.category_id IN (SELECT tree.category_id FROM tree WHERE tree.root_id = c.category_id))::int AS model_count
FROM catalog.categories_v AS c
WHERE (sqlc.narg(q)::text IS NULL OR c.name ILIKE '%' || sqlc.narg(q)::text || '%' OR c.slug ILIKE '%' || sqlc.narg(q)::text || '%')
  AND c.status = 'active' -- danh mục đã cất không cho chọn mới; chiến dịch cũ đọc tên qua TargetCategoriesByIDs
  AND (sqlc.narg(after)::uuid IS NULL OR c.category_id > sqlc.narg(after)::uuid)
ORDER BY c.category_id
LIMIT @row_limit;

-- name: TargetProductsByIDs :many
-- Đích loại mẫu của một chiến dịch (Task 487): mẫu chưa xóa của người bán trong ids.
SELECT product_id AS id, code, name
FROM catalog.products_v
WHERE seller_id = @seller_id AND deleted_at IS NULL AND product_id = ANY(sqlc.arg(ids)::uuid[]);

-- name: TargetCategoriesByIDs :many
-- Đích loại danh mục của một chiến dịch (Task 487) kèm số mẫu như TargetCategories.
WITH RECURSIVE tree AS (
    SELECT r.category_id AS root_id, r.category_id FROM catalog.categories_v AS r
    UNION
    SELECT tree.root_id, k.category_id
    FROM tree
    JOIN catalog.categories_v AS k ON k.parent_id = tree.category_id AND k.status = 'active'
)
SELECT c.category_id AS id, c.slug AS code, c.name,
       (SELECT count(*) FROM catalog.products_v AS p
        WHERE p.seller_id = @seller_id AND p.deleted_at IS NULL AND p.status = 'active'
          AND p.category_id IN (SELECT tree.category_id FROM tree WHERE tree.root_id = c.category_id))::int AS model_count
FROM catalog.categories_v AS c
WHERE c.category_id = ANY(sqlc.arg(ids)::uuid[]);

-- name: InsertImportedWebCampaign :one
-- Nhập chiến dịch từ website (Task 467): giữ id, trạng thái (draft/paused), ngày tạo; revision 1. Trùng id hay link_key
-- → 0 dòng (không hỏng tx), bên gọi phân biệt bằng WebCampaignIDExists.
INSERT INTO promotion.web_campaigns (id, tenant_id, seller_id, name, percent, scope, allow_coupon, clearance, starts_at,
                                     ends_at, state, created_by, created_at, updated_at)
VALUES (@id, NULLIF(current_setting('app.tenant_id', true), '')::uuid, @seller_id, @name, @percent, @scope,
        @allow_coupon, @clearance, @starts_at, @ends_at, @state, @created_by, @created_at, @created_at)
ON CONFLICT DO NOTHING
RETURNING id, seller_id, name, percent, scope, allow_coupon, clearance, applies_to, starts_at, ends_at, state, link_key, revision,
          preview_revision, preview_models, preview_variants, created_by, created_at, updated_by, updated_at;

-- name: WebCampaignIDExists :one
-- Chiến dịch id có ở tenant này không (mọi người bán, kể cả đã xóa).
SELECT EXISTS (SELECT 1 FROM promotion.web_campaigns WHERE id = @id) AS found;

-- name: WebCampaignStatusCounts :one
-- Số chiến dịch (chưa xóa) của người bán theo trạng thái hiển thị tại @now, cùng cách tính với ListWebCampaigns (Task
-- 637, thẻ lọc màn Chiến dịch giảm giá); draft + paused + scheduled + active + ended = total.
SELECT
    count(*)::int AS total,
    (count(*) FILTER (WHERE state = 'draft'))::int AS draft,
    (count(*) FILTER (WHERE state = 'paused'))::int AS paused,
    (count(*) FILTER (WHERE state = 'enabled' AND @now::timestamptz < starts_at))::int AS scheduled,
    (count(*) FILTER (WHERE state = 'enabled' AND @now::timestamptz >= starts_at AND @now::timestamptz < ends_at))::int AS active,
    (count(*) FILTER (WHERE state = 'enabled' AND @now::timestamptz >= ends_at))::int AS ended
FROM promotion.web_campaigns
WHERE seller_id = @seller_id AND deleted_at IS NULL;
