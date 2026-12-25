package httpapi

import (
	"context"
	"fmt"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/reporting"
)

// Vùng báo cáo: số của màn Tổng quan theo kênh bán, theo ngày (PR TQ-1).

// GetSalesOverview (GET /api/v1/reports/sales/overview).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetSalesOverview(ctx context.Context, params gen.GetSalesOverviewParams) (gen.GetSalesOverviewRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	period, o, err := h.d.Reports.Overview(ctx, u,
		reporting.PeriodParams{From: reportDay(params.From), To: reportDay(params.To)}, params.WarehouseIds)
	if err != nil {
		return nil, fmt.Errorf("tổng quan theo kênh: %w", err)
	}
	return overviewOut(period, o)
}

// overviewOut đổi kết quả của module sang kiểu của hợp đồng.
func overviewOut(p reporting.Period, o reporting.Overview) (*gen.SalesOverview, error) {
	from, err := reportDate(p.FromDay)
	if err != nil {
		return nil, err
	}
	to, err := reportDate(p.ToDay)
	if err != nil {
		return nil, err
	}
	out := &gen.SalesOverview{
		From: from, To: to,
		Total:    gen.SalesOverviewTotal{Now: overviewTrio(o.Total.Now), Previous: overviewTrio(o.Total.Previous)},
		Channels: make([]gen.SalesOverviewChannelRow, 0, len(o.Channels)),
		Days:     make([]gen.SalesOverviewDayRow, 0, len(o.Days)),
	}
	for _, c := range o.Channels {
		out.Channels = append(out.Channels, gen.SalesOverviewChannelRow{
			Channel: gen.SalesOverviewChannelKey(c.Channel), Now: overviewTrio(c.Now), Previous: overviewTrio(c.Previous),
		})
	}
	for _, d := range o.Days {
		date, err := reportDate(d.Date)
		if err != nil {
			return nil, err
		}
		out.Days = append(out.Days, gen.SalesOverviewDayRow{
			Date: date, Channel: gen.SalesOverviewChannelKey(d.Channel), Revenue: gen.Money(d.Revenue), Orders: gen.ReportCount(d.Orders),
		})
	}
	return out, nil
}

func overviewTrio(t reporting.OverviewTrio) gen.SalesOverviewTrio {
	return gen.SalesOverviewTrio{Revenue: gen.Money(t.Revenue), Orders: gen.ReportCount(t.Orders), Items: gen.ReportCount(t.Items)}
}
