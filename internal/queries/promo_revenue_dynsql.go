package queries

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Doanh số mang về của chiến dịch web và đợt flash sale (Task 636), cùng định nghĩa với mã giảm giá (DeliveredGoods):
// tiền hàng sau giảm (subtotal − discount_total) của các đơn ĐÃ GIAO của người bán có ít nhất một dòng thuộc chiến dịch
// hay đợt, mỗi đơn một lần cho mỗi chiến dịch hay đợt (DISTINCT: nhiều dòng cùng chiến dịch không nhân đôi). Chiến dịch,
// đợt không có đơn giao: không có khóa. Chạy trong tenancy.WithTenant.

const campaignGoodsSQL = `SELECT d.web_campaign_id, sum(o.subtotal - o.discount_total)::bigint
FROM (SELECT DISTINCT cl.order_id, cl.web_campaign_id
      FROM ord.order_campaign_lines_v AS cl
      WHERE cl.seller_id = $1 AND cl.web_campaign_id = ANY ($2::uuid[])) AS d
JOIN ord.orders_v AS o ON o.id = d.order_id AND o.seller_id = $1 AND o.status = 'delivered'
  AND o.deleted_at IS NULL
GROUP BY d.web_campaign_id`

const flashGoodsSQL = `SELECT d.flash_sale_id, sum(o.subtotal - o.discount_total)::bigint
FROM (SELECT DISTINCT fl.order_id, it.flash_sale_id
      FROM promotion.flash_sale_items_v AS it
      JOIN ord.order_flash_lines_v AS fl ON fl.flash_sale_item_id = it.id
      WHERE it.flash_sale_id = ANY ($2::uuid[])) AS d
JOIN ord.orders_v AS o ON o.id = d.order_id AND o.seller_id = $1 AND o.status = 'delivered'
  AND o.deleted_at IS NULL
GROUP BY d.flash_sale_id`

// CampaignDeliveredGoods trả doanh số mang về của các chiến dịch web campaignIDs của người bán sellerID.
func CampaignDeliveredGoods(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, campaignIDs []uuid.UUID) (map[uuid.UUID]int64, error) {
	return promoGoods(ctx, tx, campaignGoodsSQL, sellerID, campaignIDs, "chiến dịch")
}

// FlashSaleDeliveredGoods trả doanh số mang về của các đợt flash sale flashSaleIDs của người bán sellerID.
func FlashSaleDeliveredGoods(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, flashSaleIDs []uuid.UUID) (map[uuid.UUID]int64, error) {
	return promoGoods(ctx, tx, flashGoodsSQL, sellerID, flashSaleIDs, "đợt flash sale")
}

func promoGoods(ctx context.Context, tx pgx.Tx, sql string, sellerID uuid.UUID, ids []uuid.UUID, what string) (map[uuid.UUID]int64, error) {
	out := make(map[uuid.UUID]int64, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	if err := idAmounts(ctx, tx, out, sql, sellerID, ids); err != nil {
		return nil, fmt.Errorf("đọc doanh số mang về của %s: %w", what, err)
	}
	return out, nil
}
