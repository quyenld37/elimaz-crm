package reporting

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Tóm tắt và số theo size của báo cáo bán chạy (Task 701, mockup ux-1612 Báo cáo bán chạy, ca 8–12 của
// docs/yeu-cau/2026-12-16-tong-quan-bao-cao-khuyen-mai.md). Cùng tập đơn, dòng hàng, nhóm (bestSellersQuery) với dòng.

// CoverWarnDays là ngưỡng: mẫu "bán chạy sắp hết" khi còn ÷ tốc độ bán của kỳ < số ngày này (màn tô vàng dưới 10, đỏ dưới 3).
const CoverWarnDays = 10

// BestSellersSummary là ba ô đầu báo cáo. Quantity: tổng cái của mọi dòng (không theo Limit); PreviousQuantity: của kỳ
// liền trước cùng số ngày. LowCover, UnsoldInStock chỉ khi có kho (WarehouseID): số dòng đã bán mà còn × số ngày của
// kỳ < CoverWarnDays × đã bán (còn ≤ 0 cũng tính), và số mẫu còn tồn (> 0) ở kho mà không bán cái nào trong kỳ.
type BestSellersSummary struct {
	Quantity, PreviousQuantity int64
	LowCover, UnsoldInStock    *int64 `json:",omitempty"`
}

// SizeQty là số cái đã bán của một size của mẫu (mức product), theo thứ tự biến thể.
type SizeQty struct {
	Size     string
	Quantity int64
}

// availSQL: có thể bán ở kho wh của dòng g (mức sku: biến thể; mức product: mọi biến thể của mẫu), như ItemExtras.
func availSQL(level, wh, seller string) string {
	if level == LevelProduct {
		return `(SELECT coalesce(sum(a.available), 0) FROM catalog.variants_v sv
		JOIN inventory.stock_available_v a ON a.variant_id = sv.variant_id AND a.warehouse_id = ` + wh + `
		WHERE sv.seller_id = ` + seller + ` AND sv.product_id = g.product_id)`
	}
	return `(SELECT coalesce(sum(a.available), 0) FROM inventory.stock_available_v a
		WHERE a.variant_id = g.variant_id AND a.warehouse_id = ` + wh + `)`
}

// bestSellersSummarySQL: tổng cái; có kho thêm số dòng sắp hết và số mẫu còn tồn không bán.
func bestSellersSummarySQL(s DataScope, p *BestSellersParams, period Period, wh *uuid.UUID) (string, []any, error) {
	return bestSellersQuery(s, p, period, func(b *sqlBuilder, seller string) string {
		if wh == nil {
			return "SELECT coalesce(sum(g.quantity), 0)::bigint, NULL::bigint, NULL::bigint FROM {grouped} g"
		}
		w, days, warn := b.Arg(*wh), b.Arg(period.Days()), b.Arg(CoverWarnDays)
		return `SELECT coalesce(sum(g.quantity), 0)::bigint,
	count(*) FILTER (WHERE g.quantity > 0 AND ` + availSQL(p.level(), w, seller) + ` * ` + days + `::bigint < ` + warn + `::bigint * g.quantity)::bigint,
	(SELECT count(*) FROM (
		SELECT sv.product_id FROM catalog.variants_v sv
		JOIN inventory.stock_available_v a ON a.variant_id = sv.variant_id AND a.warehouse_id = ` + w + `
		WHERE sv.seller_id = ` + seller + `
		GROUP BY sv.product_id HAVING sum(a.available) > 0
	) st WHERE NOT EXISTS (SELECT 1 FROM {grouped} gp WHERE gp.product_id = st.product_id AND gp.quantity > 0))::bigint
FROM {grouped} g`
	})
}

// bestSellersSummary đọc tóm tắt của kỳ p và tổng cái của kỳ liền trước. p đã Validate.
func bestSellersSummary(ctx context.Context, tx pgx.Tx, s DataScope, p *BestSellersParams) (BestSellersSummary, error) {
	period, err := p.Period()
	if err != nil {
		return BestSellersSummary{}, err
	}
	var out BestSellersSummary
	sql, args, err := bestSellersSummarySQL(s, p, period, p.WarehouseID)
	if err != nil {
		return out, err
	}
	if err := tx.QueryRow(ctx, sql, args...).Scan(&out.Quantity, &out.LowCover, &out.UnsoldInStock); err != nil {
		return out, fmt.Errorf("đọc tóm tắt bán chạy: %w", err)
	}
	sql, args, err = bestSellersSummarySQL(s, p, PreviousPeriod(period), nil)
	if err != nil {
		return out, err
	}
	var none1, none2 *int64
	if err := tx.QueryRow(ctx, sql, args...).Scan(&out.PreviousQuantity, &none1, &none2); err != nil {
		return out, fmt.Errorf("đọc bán chạy kỳ trước: %w", err)
	}
	return out, nil
}

// bestSellerSizes: số cái đã bán theo size của các mẫu productIDs (mức product), size theo thứ tự biến thể.
func bestSellerSizes(ctx context.Context, tx pgx.Tx, s DataScope, p *BestSellersParams, productIDs []uuid.UUID) (map[uuid.UUID][]SizeQty, error) {
	out := map[uuid.UUID][]SizeQty{}
	if len(productIDs) == 0 {
		return out, nil
	}
	period, err := p.Period()
	if err != nil {
		return nil, err
	}
	sql, args, err := bestSellersQuery(s, p, period, func(b *sqlBuilder, seller string) string {
		return `SELECT v.product_id, coalesce(v.size, ''), sum(l.quantity)::bigint
FROM {lines} l
JOIN catalog.variants_v v ON v.variant_id = l.variant_id AND v.seller_id = ` + seller + `
WHERE l.quantity > 0 AND v.product_id = ANY (` + b.Arg(productIDs) + `::uuid[])
GROUP BY v.product_id, coalesce(v.size, '')
ORDER BY v.product_id, min(v.position), coalesce(v.size, '')`
	})
	if err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return nil, fmt.Errorf("đọc bán chạy theo size: %w", err)
	}
	var (
		id uuid.UUID
		sq SizeQty
	)
	if _, err := pgx.ForEachRow(rows, []any{&id, &sq.Size, &sq.Quantity}, func() error {
		out[id] = append(out[id], sq)
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc dòng bán chạy theo size: %w", err)
	}
	return out, nil
}
