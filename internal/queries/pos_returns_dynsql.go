package queries

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Phiếu trả hàng tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-4). Quyền xem là pos.return, không theo giới hạn Page.
// Tên khách, SĐT, ghi chú không vào lỗi, log.

// PosReturn là một phiếu trả tại quầy kèm dòng hàng. CustomerID nil, CustomerName rỗng là Khách lẻ. Goods là tiền hàng trả,
// RefundAmount = Goods − Fee. CreditUsedBy là hóa đơn đã trừ tiền từ phiếu (đổi hàng).
type PosReturn struct {
	ID                                        uuid.UUID
	Code                                      string
	At                                        time.Time
	CreatedByName                             string
	Sale                                      PosRef
	CustomerID                                *uuid.UUID
	CustomerCode, CustomerName, CustomerPhone string
	Goods, Fee, RefundAmount                  int64
	Method, Note                              string
	ShiftID                                   uuid.UUID
	CreditUsedBy                              *PosRef
	Lines                                     []PosReturnLine
}

// PosReturnLine là một dòng phiếu trả; UnitPrice như PosSaleLine, Refund là tiền hàng trả của dòng, chưa trừ phí.
type PosReturnLine struct {
	ID, SaleLineID         uuid.UUID
	SKU, Name, Color, Size string
	UnitPrice, Qty, Refund int64
	Thumb                  *OrderThumb
}

// PosReturns trả một trang phiếu trả của người bán seller, mới nhất trước, và con trỏ trang sau (nil khi hết). Bộ lọc như PosSales;
// Code khớp mã phiếu hay mã hóa đơn, Product khớp hàng trả. Chạy trong tenancy.WithTenant.
func PosReturns(ctx context.Context, tx pgx.Tx, seller uuid.UUID, f PosSaleFilter) ([]PosReturn, *PosSaleCursor, error) {
	a := &sqlArgs{}
	conds, err := posSaleConds(f, a, a.add(seller), posCols{
		code: "(t.code || ' ' || o.code)", at: "pr.returned_at", id: "pr.return_id",
		item: " AND EXISTS (SELECT 1 FROM ord.return_items_v AS x WHERE x.return_id = pr.return_id AND x.order_item_id = i.id)",
	})
	if err != nil {
		return nil, nil, err
	}
	out, err := readPosReturns(ctx, tx, seller, conds+" ORDER BY pr.returned_at DESC, pr.return_id DESC LIMIT "+a.add(f.Limit+1), a.args)
	if err != nil {
		return nil, nil, err
	}
	page, next := posPage(out, f.Limit, func(r PosReturn) (time.Time, uuid.UUID) { return r.At, r.ID })
	return page, next, nil
}

// PosReturnByID trả phiếu trả id của người bán seller; không có → pgx.ErrNoRows. Lệnh trả gọi ngay sau khi lập phiếu.
func PosReturnByID(ctx context.Context, tx pgx.Tx, seller, id uuid.UUID) (PosReturn, error) {
	out, err := readPosReturns(ctx, tx, seller, " AND pr.return_id = $2", []any{seller, id})
	if err != nil {
		return PosReturn{}, err
	}
	if len(out) == 0 {
		return PosReturn{}, fmt.Errorf("phiếu trả tại quầy %s: %w", id, pgx.ErrNoRows)
	}
	return out[0], nil
}

// posReturnsSQL: $1 người bán. o là hóa đơn gốc, u là hóa đơn đã trừ tiền từ phiếu.
const posReturnsSQL = `SELECT pr.return_id, t.code, pr.returned_at, coalesce(cb.display_name, ''), o.id, o.code,
       ` + posCustomerCols + `, t.return_fee, pr.refund_amount, pr.method, t.reason, pr.shift_id, u.id, coalesce(u.code, '')
FROM pos.returns_v AS pr
JOIN ord.returns_v AS t ON t.id = pr.return_id
JOIN ord.orders_v AS o ON o.id = t.order_id AND o.seller_id = $1` + posCustomerJoins + `LEFT JOIN identity.users_v AS cb ON cb.id = pr.cashier_id
LEFT JOIN ord.orders_v AS u ON u.id = pr.credit_used_by AND u.seller_id = $1
WHERE o.deleted_at IS NULL AND o.order_type <> 'customer_return'`

// posReturnLinesSQL: $1 người bán, $2 mã các phiếu.
const posReturnLinesSQL = `SELECT x.return_id, x.id, i.id, ` + posLineCols + `, x.quantity::bigint, x.refund_amount
FROM ord.return_items_v AS x
JOIN ord.order_items_v AS i ON i.id = x.order_item_id AND i.seller_id = $1` + posLineJoins + `
WHERE x.return_id = ANY ($2::uuid[])
ORDER BY x.return_id, i.position, i.id`

// readPosReturns chạy posReturnsSQL nối tail rồi đọc dòng hàng. Lỗi không mang tham số (có thể là tên khách).
func readPosReturns(ctx context.Context, tx pgx.Tx, seller uuid.UUID, tail string, args []any) ([]PosReturn, error) {
	rows, err := tx.Query(ctx, posReturnsSQL+tail, args...)
	if err != nil {
		return nil, fmt.Errorf("đọc phiếu trả tại quầy: %w", err)
	}
	out, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (r PosReturn, err error) {
		var used *uuid.UUID
		var usedCode string
		err = row.Scan(&r.ID, &r.Code, &r.At, &r.CreatedByName, &r.Sale.ID, &r.Sale.Code, &r.CustomerID, &r.CustomerCode, &r.CustomerName,
			&r.CustomerPhone, &r.Fee, &r.RefundAmount, &r.Method, &r.Note, &r.ShiftID, &used, &usedCode)
		r.CreditUsedBy = posRef(used, usedCode)
		return r, err //nolint:wrapcheck // bọc ở dưới
	})
	if err != nil {
		return nil, fmt.Errorf("đọc phiếu trả tại quầy: %w", err)
	}
	ids, at := make([]uuid.UUID, len(out)), make(map[uuid.UUID]int, len(out))
	for i, r := range out {
		ids[i], at[r.ID] = r.ID, i
	}
	if rows, err = tx.Query(ctx, posReturnLinesSQL, seller, ids); err != nil {
		return nil, fmt.Errorf("đọc dòng phiếu trả tại quầy: %w", err)
	}
	var id uuid.UUID
	var l PosReturnLine
	var image, file *uuid.UUID
	if _, err := pgx.ForEachRow(rows, []any{
		&id, &l.ID, &l.SaleLineID, &l.SKU, &l.Name, &l.Color, &l.Size, &l.UnitPrice, &image, &file, &l.Qty, &l.Refund,
	}, func() error {
		l.Thumb = posThumb(image, file)
		r := &out[at[id]]
		r.Goods += l.Refund
		r.Lines = append(r.Lines, l)
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc dòng phiếu trả tại quầy: %w", err)
	}
	return out, nil
}
