package httpapi

import (
	"context"
	"fmt"
	"time"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/reporting"
)

// Vùng báo cáo: sổ doanh thu của Sổ kế toán (docs/plan/ke-toan.md việc 3). Chạy tại chỗ qua runReport (hết chỗ, quá hạn →
// run_in_background).

// GetSalesLedger (GET /api/v1/reports/sales/ledger).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetSalesLedger(ctx context.Context, params gen.GetSalesLedgerParams) (gen.GetSalesLedgerRes, error) {
	p := &reporting.LedgerReportParams{PeriodParams: reporting.PeriodParams{From: reportDay(params.From), To: reportDay(params.To)}}
	for _, c := range params.Channel {
		p.Channels = append(p.Channels, string(c))
	}
	if v, ok := params.VatRate.Get(); ok {
		p.VatRate = new(int(v))
	}
	if v, ok := params.PitRate.Get(); ok {
		p.PitRate = new(int(v))
	}
	res, bg, err := h.runReport(ctx, reporting.KeyLedger, p)
	if err != nil {
		return nil, err
	}
	if bg != nil {
		r := gen.NewRunInBackgroundSalesLedgerReportResponse(*bg)
		return &r, nil
	}
	out, err := salesLedgerOut(res)
	if err != nil {
		return nil, err
	}
	r := gen.NewSalesLedgerReportSalesLedgerReportResponse(out)
	return &r, nil
}

// salesLedgerOut đổi sổ doanh thu sang kiểu của hợp đồng (GET và lần chạy nền dùng chung). vat, pit chỉ có khi sổ có thuế suất đó.
func salesLedgerOut(res any) (gen.SalesLedgerReport, error) {
	rep, ok := res.(reporting.LedgerResult)
	if !ok {
		return gen.SalesLedgerReport{}, fmt.Errorf("sổ doanh thu: kết quả kiểu %T", res)
	}
	tax := func(has *int, v int64) gen.OptSignedMoney {
		if has == nil {
			return gen.OptSignedMoney{}
		}
		return gen.NewOptSignedMoney(gen.SignedMoney(v))
	}
	out := gen.SalesLedgerReport{
		Status: gen.SalesLedgerReportStatusReady, Period: reportPeriod(rep.Period),
		Rows: make([]gen.SalesLedgerRow, 0, len(rep.Rows)),
		Total: gen.SalesLedgerTotal{
			Amount: gen.SignedMoney(rep.Total.Amount), Shipping: gen.SignedMoney(rep.Total.Shipping),
			Vat: tax(rep.VatRate, rep.Total.Vat), Pit: tax(rep.PitRate, rep.Total.Pit),
		},
	}
	for _, r := range rep.Rows {
		day, err := time.Parse(reportDayLayout, r.Day)
		if err != nil {
			return gen.SalesLedgerReport{}, fmt.Errorf("sổ doanh thu: ngày của dòng %s: %w", r.Code, err)
		}
		out.Rows = append(out.Rows, gen.SalesLedgerRow{
			ID: r.ID, Kind: gen.SalesLedgerRowKind(r.Kind), Code: r.Code, Date: day, Channel: gen.OrderChannel(r.Channel),
			OrderId: r.OrderID, Amount: gen.SignedMoney(r.Amount), Shipping: gen.SignedMoney(r.Shipping),
			Vat: tax(rep.VatRate, r.Vat), Pit: tax(rep.PitRate, r.Pit),
		})
	}
	return out, nil
}
