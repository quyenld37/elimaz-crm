package httpapi

import (
	"context"
	"fmt"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/reporting"
)

// Vùng báo cáo: báo cáo chiết khấu (Task 578, N5). Đọc kỳ, chạy tại chỗ qua runReport (hết chỗ, quá hạn →
// run_in_background), đổi reporting.DiscountsReport sang gen.SalesDiscountsReport.

// GetSalesDiscountsReport (GET /api/v1/reports/sales/discounts).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetSalesDiscountsReport(ctx context.Context, params gen.GetSalesDiscountsReportParams) (gen.GetSalesDiscountsReportRes, error) {
	p := &reporting.DiscountsParams{PeriodParams: reporting.PeriodParams{From: reportDay(params.From), To: reportDay(params.To)}}
	res, bg, err := h.runReport(ctx, reporting.KeyDiscounts, p)
	if err != nil {
		return nil, err
	}
	if bg != nil {
		r := gen.NewRunInBackgroundSalesDiscountsReportResponse(*bg)
		return &r, nil
	}
	out, err := discountsOut(res)
	if err != nil {
		return nil, err
	}
	r := gen.NewSalesDiscountsReportSalesDiscountsReportResponse(out)
	return &r, nil
}

// discountsOut đổi báo cáo chiết khấu sang kiểu của hợp đồng (GET và lần chạy nền dùng chung).
func discountsOut(res any) (gen.SalesDiscountsReport, error) {
	rep, ok := res.(reporting.DiscountsReport)
	if !ok {
		return gen.SalesDiscountsReport{}, fmt.Errorf("báo cáo chiết khấu: kết quả kiểu %T", res)
	}
	t := rep.Totals
	out := gen.SalesDiscountsReport{
		Status: gen.SalesDiscountsReportStatusReady,
		Period: reportPeriod(rep.Period),
		Rows:   make([]gen.SalesDiscountRow, 0, len(rep.Rows)),
		Totals: gen.SalesDiscountsTotals{
			Orders: gen.ReportCount(t.Orders), DiscountedOrders: gen.ReportCount(t.DiscountedOrders),
			Goods: gen.Money(t.Goods), Discount: gen.Money(t.Discount),
			RateBp: rateOut(t.RateBp), AvgDiscount: moneyOrNullOut(t.AvgDiscount),
		},
	}
	for _, r := range rep.Rows {
		out.Rows = append(out.Rows, gen.SalesDiscountRow{
			Kind: gen.SalesDiscountRowKind(r.Kind), Key: r.Key, Name: r.Name, Orders: gen.ReportCount(r.Orders),
			Goods: gen.Money(r.Goods), Discount: gen.Money(r.Discount),
			RateBp: rateOut(r.RateBp), AvgDiscount: moneyOrNullOut(r.AvgDiscount),
		})
	}
	return out, nil
}

// rateOut đổi tỷ lệ phần vạn (nil → null) sang kiểu của hợp đồng.
func rateOut(v *int32) gen.NilReportRateBp {
	if v == nil {
		return gen.NilReportRateBp{Null: true}
	}
	return gen.NewNilReportRateBp(gen.ReportRateBp(*v))
}

// moneyOrNullOut đổi tiền trung bình (nil → null) sang kiểu của hợp đồng.
func moneyOrNullOut(v *int64) gen.NilReportMoneyOrNull {
	if v == nil {
		return gen.NilReportMoneyOrNull{Null: true}
	}
	return gen.NewNilReportMoneyOrNull(gen.ReportMoneyOrNull(*v))
}
