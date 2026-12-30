package httpapi

import (
	"context"
	"fmt"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/reporting"
)

// Vùng báo cáo: Doanh thu theo thời gian (PR BC-2). Chạy tại chỗ qua runReport (hết chỗ, quá hạn → run_in_background).

// GetSalesRevenue (GET /api/v1/reports/sales/revenue).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetSalesRevenue(ctx context.Context, params gen.GetSalesRevenueParams) (gen.GetSalesRevenueRes, error) {
	res, bg, err := h.runReport(ctx, reporting.KeyRevenue, &reporting.RevenueReportParams{
		PeriodParams: reporting.PeriodParams{From: reportDay(params.From), To: reportDay(params.To)},
		GroupBy:      string(params.GroupBy), WarehouseIDs: params.WarehouseIds,
	})
	if err != nil {
		return nil, err
	}
	if bg != nil {
		r := gen.NewRunInBackgroundSalesRevenueReportResponse(*bg)
		return &r, nil
	}
	out, err := revenueOut(res)
	if err != nil {
		return nil, err
	}
	r := gen.NewSalesRevenueReportSalesRevenueReportResponse(out)
	return &r, nil
}

// revenueOut đổi báo cáo doanh thu sang kiểu của hợp đồng (GET và lần chạy nền dùng chung).
func revenueOut(res any) (gen.SalesRevenueReport, error) {
	rep, ok := res.(reporting.RevenueResult)
	if !ok {
		return gen.SalesRevenueReport{}, fmt.Errorf("báo cáo doanh thu: kết quả kiểu %T", res)
	}
	out := gen.SalesRevenueReport{
		Status: gen.SalesRevenueReportStatusReady, Period: reportPeriod(rep.Period),
		Rows: make([]gen.SalesRevenueRow, 0, len(rep.Rows)), Total: revenueRowOut(rep.Total, rep.CostRead),
	}
	for _, r := range rep.Rows {
		out.Rows = append(out.Rows, revenueRowOut(r, rep.CostRead))
	}
	return out, nil
}

// revenueRowOut đổi một dòng; seeCost sai thì không có khóa cost, profit, missingCost.
func revenueRowOut(r reporting.RevenueRow, seeCost bool) gen.SalesRevenueRow {
	out := gen.SalesRevenueRow{
		Key: r.Key, Placed: gen.SignedMoney(r.Placed), Delivered: gen.SignedMoney(r.Delivered),
		Discount: gen.SignedMoney(r.Discount), Points: gen.SignedMoney(r.Points), Revenue: gen.SignedMoney(r.Revenue),
		ReturnFee: gen.Money(r.ReturnFee),
	}
	if seeCost {
		out.Cost = gen.NewOptSignedMoney(gen.SignedMoney(r.Cost))
		out.Profit = gen.NewOptSignedMoney(gen.SignedMoney(r.Profit))
		out.MissingCost = gen.NewOptReportCount(gen.ReportCount(r.MissingCost))
	}
	return out
}
