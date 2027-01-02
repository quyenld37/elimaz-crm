package queries

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ProductPromotion là một chương trình có sản phẩm: chiến dịch giảm giá (Kind "campaign", có Percent) hay đợt flash sale
// (Kind "flash", có SalePrice là giá thấp nhất trong các sản phẩm con).
type ProductPromotion struct {
	Kind             string
	ID               uuid.UUID
	Name             string
	Status           string // draft, paused, scheduled, active, ended
	StartsAt, EndsAt time.Time
	Percent          *int32
	SalePrice        *int64
}

// productPromotionsSQL ($1 người bán, $2 sản phẩm cha): chiến dịch phủ cả shop, phủ sản phẩm hay phủ danh mục của sản phẩm
// (chọn danh mục cha thì phủ cả danh mục con, như promotion.CampaignCovers); đợt flash sale có sản phẩm con. Câu cố định;
// nằm ở đây vì gói queries không có khối sqlc.
const productPromotionsSQL = `
WITH RECURSIVE prod AS (
    SELECT p.product_id, p.category_id FROM catalog.products_v AS p WHERE p.seller_id = $1 AND p.product_id = $2
), cats AS (
    SELECT c.category_id, c.parent_id FROM catalog.categories_v AS c JOIN prod ON prod.category_id = c.category_id
    UNION ALL
    SELECT c.category_id, c.parent_id FROM catalog.categories_v AS c JOIN cats ON cats.parent_id = c.category_id
), found AS (
    SELECT 'campaign'::text AS kind, w.id, w.name, w.status, w.starts_at, w.ends_at, w.percent::int AS percent,
           NULL::bigint AS sale_price
    FROM promotion.web_campaigns_v AS w
    CROSS JOIN prod
    WHERE w.seller_id = $1
      AND (w.scope = 'all' OR EXISTS (
          SELECT 1 FROM promotion.web_campaign_targets_v AS t
          WHERE t.campaign_id = w.id
            AND ((t.target_kind = 'product' AND t.target_id = prod.product_id)
                 OR (t.target_kind = 'category' AND t.target_id IN (SELECT cats.category_id FROM cats)))))
    UNION ALL
    SELECT 'flash', s.id, s.name, CASE s.status WHEN 'open' THEN 'active' WHEN 'closed' THEN 'ended' ELSE s.status END,
           s.starts_at, s.ends_at, NULL, min(i.sale_price)
    FROM promotion.flash_sales_v AS s
    JOIN promotion.flash_sale_items_v AS i ON i.flash_sale_id = s.id AND i.seller_id = $1
    JOIN catalog.variants_v AS v ON v.seller_id = i.seller_id AND v.variant_id = i.variant_id
    JOIN prod ON prod.product_id = v.product_id
    GROUP BY s.id, s.name, s.status, s.starts_at, s.ends_at
)
SELECT kind, id, name, status, starts_at, ends_at, percent, sale_price
FROM found
ORDER BY starts_at DESC, id DESC
LIMIT 100`

// ProductPromotions trả tối đa 100 chương trình có sản phẩm product của người bán seller, bắt đầu muộn nhất trước (tab Khuyến
// mại của chi tiết sản phẩm). Mã giảm giá áp cho cả đơn nên không có ở đây. Chạy trong tenancy.WithTenant.
func ProductPromotions(ctx context.Context, tx pgx.Tx, seller, product uuid.UUID) ([]ProductPromotion, error) {
	rows, err := tx.Query(ctx, productPromotionsSQL, seller, product)
	if err != nil {
		return nil, fmt.Errorf("đọc khuyến mại của sản phẩm: %w", err)
	}
	out, err := pgx.CollectRows(rows, pgx.RowToStructByPos[ProductPromotion])
	if err != nil {
		return nil, fmt.Errorf("đọc khuyến mại của sản phẩm: %w", err)
	}
	return out, nil
}
