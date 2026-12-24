package reporting

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

// discountsTemplate là câu chiết khấu; {…} được thay bằng tên CTE tập đơn và tham số $n của người bán (không giá trị
// người dùng nào được ghép vào câu). Một câu trả mọi dòng: loại coupon, campaign, manual và một dòng total.
//
// - base: tập đơn (orderSet, cơ sở placed, chưa hủy) nối đơn để lấy tiền; mọi chỗ nhắc view có seller_id (ADR-29).
// - camp: giảm của từng chiến dịch trên từng đơn (một đơn có nhiều dòng cùng chiến dịch → cộng lại).
// - rest: phần giảm còn lại của đơn sau khi trừ mã (coupon_discount của đơn) và chiến dịch, không âm.
// Lượt dùng mã chỉ tính khi còn active; mỗi đơn tối đa một lượt active (chỉ mục duy nhất của bảng gốc).
const discountsTemplate = `WITH {order_set_cte},
base AS (
	SELECT o.id, o.subtotal, o.discount_total, o.coupon_discount
	FROM {order_set} os
	JOIN ord.orders_v o ON o.id = os.order_id AND o.seller_id = {seller} AND o.deleted_at IS NULL
),
camp AS (
	SELECT cl.order_id, cl.web_campaign_id, sum(cl.web_campaign_discount)::bigint AS discount
	FROM ord.order_campaign_lines_v cl
	JOIN base b ON b.id = cl.order_id
	WHERE cl.seller_id = {seller}
	GROUP BY cl.order_id, cl.web_campaign_id
),
rest AS (
	SELECT b.id, b.subtotal,
		greatest(b.discount_total - b.coupon_discount - coalesce(
			(SELECT sum(c.discount) FROM camp c WHERE c.order_id = b.id), 0), 0)::bigint AS discount
	FROM base b
),
result AS (
SELECT 'coupon' AS kind, cp.code::text AS key, cp.name, count(*) AS orders, sum(b.subtotal)::bigint AS goods,
	sum(r.discount)::bigint AS discount, 0::bigint AS discounted
FROM base b
JOIN promotion.coupon_redemptions_v r ON r.order_id = b.id AND r.status = 'active'
JOIN promotion.coupons_v cp ON cp.id = r.coupon_id
GROUP BY cp.code, cp.name
UNION ALL
SELECT 'campaign', g.web_campaign_id::text, coalesce(w.name, ''), count(*), sum(b.subtotal)::bigint, sum(g.discount)::bigint, 0
FROM camp g
JOIN base b ON b.id = g.order_id
LEFT JOIN promotion.web_campaigns_v w ON w.id = g.web_campaign_id AND w.seller_id = {seller}
GROUP BY g.web_campaign_id, w.name
UNION ALL
SELECT 'manual', 'manual', '', count(*), coalesce(sum(subtotal), 0)::bigint, coalesce(sum(discount), 0)::bigint, 0
FROM rest WHERE discount > 0
HAVING count(*) > 0
UNION ALL
SELECT 'total', '', '', count(*), coalesce(sum(subtotal), 0)::bigint, coalesce(sum(discount_total), 0)::bigint,
	count(*) FILTER (WHERE discount_total > 0)
FROM base
)
SELECT kind, key, name, orders, goods, discount, discounted FROM result
ORDER BY CASE kind WHEN 'coupon' THEN 1 WHEN 'campaign' THEN 2 WHEN 'manual' THEN 3 ELSE 4 END, discount DESC, key`

// discountsSQL dựng câu chiết khấu của người bán s.SellerID trong kỳ period (tập đơn orderSet: lên đơn trong kỳ, chưa
// hủy, trong phạm vi Page của s).
func discountsSQL(s DataScope, period Period) (string, []any, error) {
	b := &sqlBuilder{}
	cte, err := orderSet(s, OrderFilter{Period: period, Basis: BasisPlaced}, MetricPlacedActive, nil, b)
	if err != nil {
		return "", nil, err
	}
	seller := b.Arg(s.SellerID)
	sql := strings.NewReplacer("{order_set_cte}", cte, "{order_set}", orderSetName, "{seller}", seller).Replace(discountsTemplate)
	return sql, b.args, nil
}

// discountRows đọc các dòng (chưa tính tỷ lệ, trung bình) và dòng tổng của kỳ.
func discountRows(ctx context.Context, tx pgx.Tx, s DataScope, period Period) ([]DiscountRow, DiscountTotals, error) {
	sql, args, err := discountsSQL(s, period)
	if err != nil {
		return nil, DiscountTotals{}, err
	}
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return nil, DiscountTotals{}, fmt.Errorf("đọc báo cáo chiết khấu: %w", err)
	}
	out := []DiscountRow{}
	var tot DiscountTotals
	for rows.Next() {
		var r DiscountRow
		var discounted int64
		if err := rows.Scan(&r.Kind, &r.Key, &r.Name, &r.Orders, &r.Goods, &r.Discount, &discounted); err != nil {
			rows.Close()
			return nil, DiscountTotals{}, fmt.Errorf("đọc dòng báo cáo chiết khấu: %w", err)
		}
		if r.Kind == "total" {
			tot = DiscountTotals{Orders: r.Orders, DiscountedOrders: discounted, Goods: r.Goods, Discount: r.Discount}
			continue
		}
		out = append(out, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, DiscountTotals{}, fmt.Errorf("đọc dòng báo cáo chiết khấu: %w", err)
	}
	return out, tot, nil
}
