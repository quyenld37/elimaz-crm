-- Quy tắc hoa hồng có phiên bản (Task 292).

-- name: InsertRule :one
INSERT INTO affiliate.commission_rules (tenant_id, rule_key, rule_version, name, scope, affiliate_id, product_id, category_id,
                                        tier, rate_bp, valid_from, valid_to, created_by, created_at)
VALUES (current_setting('app.tenant_id')::uuid, @rule_key, @rule_version, @name, @scope, sqlc.narg(affiliate_id)::uuid,
        sqlc.narg(product_id)::uuid, sqlc.narg(category_id)::uuid, sqlc.narg(tier)::text, @rate_bp,
        sqlc.narg(valid_from)::timestamptz, sqlc.narg(valid_to)::timestamptz, @created_by, @now)
RETURNING *;

-- name: GetRule :one
SELECT * FROM affiliate.commission_rules WHERE id = @id;

-- name: LockRuleVersions :many
SELECT * FROM affiliate.commission_rules WHERE rule_key = @rule_key ORDER BY id FOR UPDATE;

-- name: ApproveRule :one
UPDATE affiliate.commission_rules
SET status = 'approved', valid_from = @valid_from::timestamptz, approved_by = @by::uuid, approved_at = @now::timestamptz
WHERE id = @id AND status = 'draft'
RETURNING *;

-- name: EndRule :exec
-- Rút ngắn quy tắc đã duyệt: hết hiệu lực từ lúc at.
UPDATE affiliate.commission_rules SET valid_to = greatest(@at::timestamptz, valid_from)
WHERE id = @id AND status = 'approved' AND (valid_to IS NULL OR valid_to > @at::timestamptz);

-- name: RetireRule :one
-- Ngừng: quy tắc đã duyệt hết hiệu lực từ now (đơn cũ giữ bản chụp); nháp chỉ đổi trạng thái.
UPDATE affiliate.commission_rules
SET status   = 'retired',
    valid_to = CASE WHEN status = 'draft' OR valid_to <= @now::timestamptz THEN valid_to
                    ELSE greatest(@now::timestamptz, valid_from) END
WHERE id = @id AND status <> 'retired'
RETURNING *;

-- name: ListRules :many
-- Kèm tên CTV, sản phẩm để hiện. Nháp trước, rồi mới nhất trước.
SELECT sqlc.embed(r), coalesce(a.code, '')::text AS affiliate_code, coalesce(p.name, '')::text AS product_name,
       coalesce((SELECT u.display_name FROM identity.users_v AS u WHERE u.id = r.approved_by), '')::text AS approved_by_name,
       (SELECT count(DISTINCT c.order_id) FROM affiliate.commissions AS c
        WHERE c.tenant_id = r.tenant_id AND c.rule_id = r.id AND c.created_at >= @since::timestamptz)::int AS orders_recent
FROM affiliate.commission_rules AS r
LEFT JOIN affiliate.affiliates AS a ON a.tenant_id = r.tenant_id AND a.id = r.affiliate_id
LEFT JOIN catalog.products_v AS p ON p.product_id = r.product_id
ORDER BY (r.status = 'draft') DESC, (r.status = 'approved') DESC, r.id DESC
LIMIT 500;

-- name: RulesAt :many
-- Quy tắc áp được cho thời điểm at: đã duyệt (kể cả đã ngừng sau at).
SELECT * FROM affiliate.commission_rules
WHERE approved_at IS NOT NULL AND valid_from <= @at::timestamptz AND (valid_to IS NULL OR valid_to > @at::timestamptz);

-- name: VariantProducts :many
SELECT v.variant_id, v.product_id, p.category_id
FROM catalog.variants_v AS v
JOIN catalog.products_v AS p ON p.product_id = v.product_id
WHERE v.variant_id = ANY (@variant_ids::uuid[]);

-- name: ProductCategory :one
SELECT category_id FROM catalog.products_v WHERE product_id = @product_id;
