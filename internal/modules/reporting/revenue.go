package reporting

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Doanh thu theo thời gian (docs/plan/ky-thuat/bao-cao-may-chu.md, PR BC-2): hàng khách đã nhận trừ hàng khách trả, theo ngày
// giao cuối và ngày kho nhận lại, Giá vốn đã lưu lúc giao. Khác Tổng quan (overview.go), nơi doanh thu là mọi đơn tạo trong kỳ,
// kể cả hủy và hoàn, và giá vốn là giá hiện tại.

// RevenueParams là kỳ, cách chia dòng (RowByDay, RowByMonth) và các kho của đơn (rỗng: mọi kho).
type RevenueParams struct {
	Period       Period
	GroupBy      string
	WarehouseIDs []uuid.UUID
}

// RevenueRow là một ngày (YYYY-MM-DD), một tháng (YYYY-MM) hay dòng Tổng (TotalKey). Placed: tiền hàng sau giảm giá của đơn tạo trong
// kỳ còn sống (không gồm Thất bại), trừ hàng trả của phiếu tạo trong kỳ. Delivered: tiền hàng đã giao trừ hàng khách trả, trước giảm giá.
// Points: phần giảm do khách tiêu điểm; Discount: mọi khoản giảm khác. Revenue = Delivered − Discount − Points.
// ReturnFee: phí trả hàng của phiếu kho nhận trong kỳ. Cost chỉ của các dòng có Giá vốn; Profit = doanh thu của các dòng đó − Cost +
// ReturnFee; MissingCost là số dòng bán, dòng trả thiếu Giá vốn. Mọi số có thể âm (ngày chỉ có hàng trả), trừ MissingCost,
// ReturnFee. Người xem thiếu DataScope.CostRead: Cost, Profit, MissingCost không được trả ra ngoài.
type RevenueRow struct {
	Key                                                                                string
	Placed, Delivered, Discount, Points, Revenue, Cost, Profit, MissingCost, ReturnFee int64
}

// RevenueReport là các dòng có số (mới nhất trước) và Tổng.
type RevenueReport struct {
	Rows  []RevenueRow
	Total RevenueRow
}

// revenueSums là một dòng của revenueSQL, thứ tự trường theo thứ tự cột. Priced là doanh thu của các dòng có Giá vốn.
type revenueSums struct {
	Key                                                                   string
	Placed, Delivered, Discount, Points, Cost, Priced, Missing, ReturnFee int64
}

// row tính các số suy ra. Đây là chỗ duy nhất tính Lợi nhuận.
func (a revenueSums) row() RevenueRow {
	return RevenueRow{
		Key: a.Key, Placed: a.Placed, Delivered: a.Delivered, Discount: a.Discount, Points: a.Points,
		Revenue: a.Delivered - a.Discount - a.Points, Cost: a.Cost, Profit: a.Priced - a.Cost + a.ReturnFee,
		MissingCost: a.Missing, ReturnFee: a.ReturnFee,
	}
}

func checkRevenueGroup(by string) error {
	if by != RowByDay && by != RowByMonth {
		return fmt.Errorf("doanh thu chia theo %q: %w", by, ErrBadParams)
	}
	return nil
}

// SalesRevenue tính Doanh thu của kỳ cho phạm vi s bằng một câu; Tổng là cộng các dòng. Thiếu người bán, thiếu kỳ, cách chia lạ →
// ErrBadParams.
func SalesRevenue(ctx context.Context, tx pgx.Tx, s DataScope, p RevenueParams) (RevenueReport, error) {
	rows, err := revenueRows(ctx, tx, s, p)
	if err != nil {
		return RevenueReport{}, err
	}
	return foldRevenue(rows), nil
}

func foldRevenue(rows []revenueSums) RevenueReport {
	out := RevenueReport{Rows: make([]RevenueRow, 0, len(rows))}
	total := revenueSums{Key: TotalKey}
	for _, r := range rows {
		out.Rows = append(out.Rows, r.row())
		total = revenueSums{
			TotalKey, total.Placed + r.Placed, total.Delivered + r.Delivered, total.Discount + r.Discount, total.Points + r.Points,
			total.Cost + r.Cost, total.Priced + r.Priced, total.Missing + r.Missing, total.ReturnFee + r.ReturnFee,
		}
	}
	out.Total = total.row()
	return out
}

// RevenueReportParams là tham số JSON của báo cáo (GET và lần chạy nền).
type RevenueReportParams struct {
	PeriodParams
	GroupBy      string      `json:"groupBy"`
	WarehouseIDs []uuid.UUID `json:"warehouseIds,omitempty"`
}

// Validate kiểm kỳ và cách chia dòng.
func (p *RevenueReportParams) Validate() error {
	if err := checkRevenueGroup(p.GroupBy); err != nil {
		return err
	}
	return p.PeriodParams.Validate()
}

// RevenueResult là báo cáo kèm kỳ; CostRead sai thì Cost, Profit, MissingCost không được trả ra ngoài.
type RevenueResult struct {
	RevenueReport
	Period   Period
	CostRead bool
}

// ReportRows là số dòng cho thuộc tính report.rows của span.
func (r RevenueResult) ReportRows() int { return len(r.Rows) }

func revenueDef() Def {
	d := newDef[RevenueReportParams](KeyRevenue, FamilySales, permRevenueRead)
	d.JSON = func(ctx context.Context, tx pgx.Tx, s DataScope, p Params) (any, error) {
		rp, err := typed[RevenueReportParams](p)
		if err != nil {
			return nil, err
		}
		period, err := rp.Period()
		if err != nil {
			return nil, err
		}
		r, err := SalesRevenue(ctx, tx, s, RevenueParams{Period: period, GroupBy: rp.GroupBy, WarehouseIDs: rp.WarehouseIDs})
		if err != nil {
			return nil, err
		}
		return RevenueResult{RevenueReport: r, Period: period, CostRead: s.CostRead}, nil
	}
	return d
}

// withoutRevenueCost bỏ cost, profit, missingCost ở mọi dòng và dòng Tổng của kết quả đã lưu (xem withoutProfit).
func withoutRevenueCost(raw json.RawMessage) (json.RawMessage, error) {
	type row = map[string]json.RawMessage
	var report row
	var parts struct {
		Rows  []row `json:"rows"`
		Total row   `json:"total"`
	}
	if err := json.Unmarshal(raw, &report); err != nil {
		return nil, fmt.Errorf("đọc kết quả doanh thu đã lưu: %w", err)
	}
	if err := json.Unmarshal(raw, &parts); err != nil {
		return nil, fmt.Errorf("đọc dòng của kết quả doanh thu đã lưu: %w", err)
	}
	for _, r := range append(parts.Rows, parts.Total) {
		for _, k := range []string{"cost", "profit", "missingCost"} {
			delete(r, k)
		}
	}
	for k, v := range map[string]any{"rows": parts.Rows, "total": parts.Total} {
		b, err := json.Marshal(v)
		if err != nil {
			return nil, fmt.Errorf("ghi lại kết quả doanh thu: %w", err)
		}
		report[k] = b
	}
	out, err := json.Marshal(report)
	if err != nil {
		return nil, fmt.Errorf("ghi lại kết quả doanh thu: %w", err)
	}
	return out, nil
}
