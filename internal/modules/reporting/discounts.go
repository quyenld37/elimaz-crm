package reporting

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// Báo cáo chiết khấu (Task 578, N5; rà UI 29/11 đối chiếu Nhanh): tiền giảm của các đơn lên trong kỳ và chưa hủy
// (cùng tập đơn "lên đơn" của báo cáo đơn), theo nguồn giảm: mã giảm giá (một dòng mỗi mã), chiến dịch web (một dòng
// mỗi chiến dịch), giảm tay và giảm khác (một dòng). Tỷ lệ chiết khấu = tiền giảm ÷ tiền hàng (subtotal, trước giảm).

// Loại dòng của báo cáo chiết khấu.
const (
	DiscountCoupon   = "coupon"
	DiscountCampaign = "campaign"
	DiscountManual   = "manual"
)

// DiscountsParams là tham số của báo cáo chiết khấu: kỳ from, to.
type DiscountsParams struct {
	PeriodParams
}

// DiscountRow là một dòng: Kind coupon (Key là mã, Name là tên đợt mã), campaign (Key là mã chiến dịch, Name rỗng khi
// chiến dịch đã xóa), manual (Key "manual", Name rỗng). Orders là số đơn có khoản giảm này (một đơn có thể có ở nhiều
// dòng: mã và chiến dịch cùng lúc), Goods là tiền hàng (subtotal) của các đơn đó, Discount là tiền giảm của nguồn này.
// Dòng manual là phần còn lại của đơn sau khi trừ mã và chiến dịch (giảm tay cả đơn, giảm tay theo dòng, giảm khác),
// tính từng đơn và không âm. RateBp = Discount × 10000 / Goods làm tròn xuống; AvgDiscount = Discount / Orders làm
// tròn nửa lên; nil khi mẫu số 0.
type DiscountRow struct {
	Kind, Key, Name string
	Orders          int64
	Goods, Discount int64
	RateBp          *int32
	AvgDiscount     *int64
}

// DiscountTotals là số của cả kỳ: Orders là mọi đơn lên trong kỳ chưa hủy, DiscountedOrders là số đơn có giảm, Goods là
// tiền hàng của mọi đơn, Discount là tổng discount_total của các đơn. RateBp = Discount × 10000 / Goods (nil khi Goods
// 0). Tổng Discount của các dòng bằng Totals.Discount khi phần giảm của đơn đều giải thích được (không âm từng đơn).
type DiscountTotals struct {
	Orders, DiscountedOrders int64
	Goods, Discount          int64
	RateBp                   *int32
	AvgDiscount              *int64
}

// DiscountsReport là kết quả: Status "ready", kỳ, các dòng (mã giảm giá, chiến dịch, giảm tay; mỗi loại giảm nhiều
// trước) và tổng.
type DiscountsReport struct {
	Status string
	Period Period
	Rows   []DiscountRow
	Totals DiscountTotals
}

// ReportRows là số dòng cho thuộc tính report.rows của span.
func (r DiscountsReport) ReportRows() int { return len(r.Rows) }

func discountsDef() Def {
	d := newDef[DiscountsParams](KeyDiscounts, FamilySales, permRevenueRead)
	d.JSON = func(ctx context.Context, tx pgx.Tx, s DataScope, p Params) (any, error) {
		dp, ok := p.(*DiscountsParams)
		if !ok {
			return nil, fmt.Errorf("tham số báo cáo chiết khấu kiểu %T: %w", p, ErrBadParams)
		}
		return discountsReport(ctx, tx, s, *dp)
	}
	d.Rows, d.Columns, d.FileName = discountsRows, discountsColumns, periodFile("chiet-khau")
	return d
}

// discountsReport đọc các dòng và tổng (discountRows) rồi tính tỷ lệ, trung bình trong Go.
func discountsReport(ctx context.Context, tx pgx.Tx, s DataScope, p DiscountsParams) (DiscountsReport, error) {
	period, err := p.Period()
	if err != nil {
		return DiscountsReport{}, err
	}
	rows, tot, err := discountRows(ctx, tx, s, period)
	if err != nil {
		return DiscountsReport{}, err
	}
	for i := range rows {
		rows[i].RateBp = rateBp(rows[i].Discount, rows[i].Goods)
		rows[i].AvgDiscount = avgHalfUp(rows[i].Discount, rows[i].Orders)
	}
	tot.RateBp = rateBp(tot.Discount, tot.Goods)
	tot.AvgDiscount = avgHalfUp(tot.Discount, tot.DiscountedOrders)
	return DiscountsReport{Status: "ready", Period: period, Rows: rows, Totals: tot}, nil
}
