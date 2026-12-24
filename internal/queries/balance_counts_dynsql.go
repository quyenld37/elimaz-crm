package queries

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Ô tóm tắt, nhãn lọc nhanh có số và dòng gom theo mẫu của màn Tồn kho (Task 597, rà UI 29/11 mục 6, HV18). Đơn vị là
// MÃ (biến thể) có dòng số dư ở một kho, khác ProductCounts (đơn vị là mẫu). Điều kiện đặt trên bí danh a
// (inventory.stock_available_v) và v (catalog.variants_v) như balancesSQL.

// Lọc nhanh của BalanceFilter.Stock.
const (
	BalanceStockLow = "low" // mã đang bán còn 1..LowStockMax cái có thể bán
	BalanceStockOut = "out" // mã đang bán có thể bán đúng 0 (âm là thiếu, đếm riêng)
)

// balanceShortCond: có thể bán âm (thiếu so với phần giữ, Q8), mọi mã kể cả ngừng bán.
const balanceShortCond = "a.available < 0"

// balanceOutCond: mã nhân viên bán được (mẫu Mới hay Đang bán) có thể bán đúng 0.
const balanceOutCond = "(v.staff_sellable AND a.available = 0)"

// balanceLowCond: mã nhân viên bán được còn 1..LowStockMax cái có thể bán.
func balanceLowCond() string {
	return fmt.Sprintf("(v.staff_sellable AND a.available BETWEEN 1 AND %d)", LowStockMax)
}

// balanceStockCond trả điều kiện SQL của lọc nhanh st. Lọc lạ → ErrInvalidInput. Cùng điều kiện với số đếm
// (balanceCountsSQL).
func balanceStockCond(st string) (string, error) {
	switch st {
	case BalanceStockLow:
		return balanceLowCond(), nil
	case BalanceStockOut:
		return balanceOutCond, nil
	}
	return "", fmt.Errorf("lọc tồn %q: %w", st, ErrInvalidInput)
}

// BalanceCountsResult là số của các ô tóm tắt và nhãn lọc nhanh ở một kho. Variants: số mã có dòng số dư;
// AvailableUnits, AvailableVariants: tổng cái và số mã đang bán có thể bán > 0; HeldUnits: tổng đang giữ cho đơn; Low,
// Out: như lọc BalanceStockLow, BalanceStockOut; Shortage: như OnlyShort.
type BalanceCountsResult struct {
	Variants          int
	AvailableUnits    int64
	AvailableVariants int
	HeldUnits         int64
	Low, Out          int
	Shortage          int
}

// BalanceCounts đếm trên mọi mã của người bán sellerID có số dư ở kho warehouseID (bên gọi đã kiểm quyền xem kho), không
// chỉ một trang. Một câu theo index stock_balances_warehouse. Chạy trong tenancy.WithTenant. Thiếu kho, người bán →
// ErrInvalidInput.
func BalanceCounts(ctx context.Context, tx pgx.Tx, sellerID, warehouseID uuid.UUID) (BalanceCountsResult, error) {
	if sellerID == uuid.Nil || warehouseID == uuid.Nil {
		return BalanceCountsResult{}, fmt.Errorf("thiếu kho hoặc người bán: %w", ErrInvalidInput)
	}
	var n [7]int64
	if err := tx.QueryRow(ctx, balanceCountsSQL(), sellerID, warehouseID).Scan(&n[0], &n[1], &n[2], &n[3], &n[4], &n[5], &n[6]); err != nil {
		return BalanceCountsResult{}, fmt.Errorf("đếm tồn kho: %w", err)
	}
	return BalanceCountsResult{
		Variants: int(n[0]), AvailableUnits: n[1], AvailableVariants: int(n[2]), HeldUnits: n[3],
		Low: int(n[4]), Out: int(n[5]), Shortage: int(n[6]),
	}, nil
}

// balanceCountsSQL: $1 người bán, $2 kho.
func balanceCountsSQL() string {
	return `SELECT count(*),
	coalesce(sum(a.available) FILTER (WHERE v.staff_sellable AND a.available > 0), 0)::bigint,
	count(*) FILTER (WHERE v.staff_sellable AND a.available > 0),
	coalesce(sum(a.held), 0)::bigint,
	count(*) FILTER (WHERE ` + balanceLowCond() + `),
	count(*) FILTER (WHERE ` + balanceOutCond + `),
	count(*) FILTER (WHERE ` + balanceShortCond + `)
FROM inventory.stock_available_v AS a
JOIN catalog.variants_v AS v ON v.variant_id = a.variant_id AND v.seller_id = a.seller_id
WHERE a.seller_id = $1 AND a.warehouse_id = $2`
}

// BalanceProductTotals là số cộng của MỌI mã của một mẫu có số dư ở một kho (dòng gom theo mẫu). Available cộng cả mã
// âm; ShortCount: số mã âm; Discontinued: mọi mã đều ngừng bán (mẫu hay biến thể). CoverImageID, CoverFileID: ảnh đang
// hiện đứng đầu của mẫu (catalog.product_images_v), nil khi chưa có ảnh.
type BalanceProductTotals struct {
	Code                             string
	VariantCount                     int
	OnHand, Held, InTransit, Damaged int64
	Available                        int64
	ShortCount                       int
	Discontinued                     bool
	CoverImageID, CoverFileID        *uuid.UUID
}

// BalanceProducts trả số cộng theo mẫu ở kho warehouseID (bên gọi đã kiểm quyền xem kho) của các mẫu productIDs của
// người bán sellerID (thường là các mẫu của một trang ListBalances; trùng mã được). Mẫu không có mã nào có số dư ở kho,
// mẫu của người bán khác, tenant khác: không có khóa. Chạy trong tenancy.WithTenant.
func BalanceProducts(ctx context.Context, tx pgx.Tx, sellerID, warehouseID uuid.UUID, productIDs []uuid.UUID) (map[uuid.UUID]BalanceProductTotals, error) {
	out := make(map[uuid.UUID]BalanceProductTotals, len(productIDs))
	if len(productIDs) == 0 {
		return out, nil
	}
	rows, err := tx.Query(ctx, balanceProductsSQL, sellerID, productIDs, warehouseID)
	if err != nil {
		return nil, fmt.Errorf("đọc tồn theo mẫu: %w", err)
	}
	var (
		id    uuid.UUID
		p     BalanceProductTotals
		n, sh int64
	)
	if _, err := pgx.ForEachRow(rows, []any{
		&id, &p.Code, &n, &p.OnHand, &p.Held, &p.InTransit, &p.Damaged, &p.Available,
		&sh, &p.Discontinued, &p.CoverImageID, &p.CoverFileID,
	}, func() error {
		p.VariantCount, p.ShortCount = int(n), int(sh)
		out[id] = p
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc tồn theo mẫu: %w", err)
	}
	return out, nil
}

// balanceProductsSQL: $1 người bán, $2 các mẫu, $3 kho. Mỗi mẫu đọc biến thể của nó bằng LATERAL (index biến thể theo
// mẫu), số dư theo khóa (biến thể, kho); mẫu không có số dư ở kho bị bỏ (HAVING).
const balanceProductsSQL = `SELECT k.product_id, t.code, t.n, t.on_hand, t.held, t.in_transit, t.damaged, t.available, t.short,
	t.discontinued, cov.image_id, cov.file_id
FROM (SELECT DISTINCT product_id FROM unnest($2::uuid[]) AS u(product_id)) AS k
CROSS JOIN LATERAL (
    SELECT min(v.product_code) AS code, count(*) AS n, sum(a.on_hand)::bigint AS on_hand, sum(a.held)::bigint AS held,
        sum(a.in_transit)::bigint AS in_transit, sum(a.damaged)::bigint AS damaged, sum(a.available)::bigint AS available,
        count(*) FILTER (WHERE a.available < 0) AS short,
        bool_and(v.product_status = 'discontinued' OR v.variant_status = 'discontinued') AS discontinued
    FROM catalog.variants_v AS v
    JOIN inventory.stock_available_v AS a ON a.variant_id = v.variant_id AND a.seller_id = v.seller_id AND a.warehouse_id = $3
    WHERE v.seller_id = $1 AND v.product_id = k.product_id
    HAVING count(*) > 0
) AS t
LEFT JOIN LATERAL (
    SELECT i.image_id, i.file_id
    FROM catalog.product_images_v AS i
    WHERE i.product_id = k.product_id
    ORDER BY i.position, i.image_id
    LIMIT 1
) AS cov ON true`
