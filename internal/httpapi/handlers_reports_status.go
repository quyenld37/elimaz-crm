package httpapi

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Vùng báo cáo: Đơn hàng theo trạng thái, Kênh bán và nguồn (PR BC-4), và phần lọc của danh sách đơn mở từ một ô.

// GetOrderStatusMatrix (GET /api/v1/reports/sales/status-matrix).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetOrderStatusMatrix(ctx context.Context, params gen.GetOrderStatusMatrixParams) (gen.GetOrderStatusMatrixRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	period, rows, total, err := h.d.Reports.StatusMatrix(ctx, u,
		reporting.PeriodParams{From: reportDay(params.From), To: reportDay(params.To)},
		reporting.MatrixParams{Basis: dateBasis(params.Basis), RowBy: string(params.RowBy), WarehouseIDs: params.WarehouseIds})
	if err != nil {
		return nil, fmt.Errorf("đơn hàng theo trạng thái: %w", err)
	}
	from, to, err := periodDates(period)
	if err != nil {
		return nil, err
	}
	out := &gen.OrderStatusMatrix{From: from, To: to, Rows: make([]gen.OrderStatusMatrixRow, 0, len(rows)), Total: matrixRowOut(total)}
	for _, r := range rows {
		out.Rows = append(out.Rows, matrixRowOut(r))
	}
	return out, nil
}

// Báo cáo Theo nguồn và Theo kênh bán dùng chung getOrderSourceFunnel, nên handler kiểm (PQ-1).
const (
	permSourceReport  = identity.Permission("report.source.read")
	permChannelReport = identity.Permission("report.channel.read")
)

// GetOrderSourceFunnel (GET /api/v1/reports/sales/source-funnel, report.sales.read kèm report.source.read hay
// report.channel.read): thiếu cả hai, hay lọc theo phần không có quyền → 403; có một thì chỉ trả dòng của phần đó.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetOrderSourceFunnel(ctx context.Context, params gen.GetOrderSourceFunnelParams) (gen.GetOrderSourceFunnelRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	bySource, byChannel := identity.Can(u, permSourceReport, nil), identity.Can(u, permChannelReport, nil)
	if (!bySource && (!byChannel || len(params.SourceId) > 0)) || (!byChannel && len(params.Channel) > 0) {
		return nil, fmt.Errorf("kênh bán và nguồn: %w", reporting.ErrForbidden)
	}
	p := reporting.FunnelParams{
		Basis: dateBasis(params.Basis), WarehouseIDs: params.WarehouseIds, PageIDs: params.PageId, SourceIDs: params.SourceId,
	}
	for _, c := range params.Channel {
		p.Channels = append(p.Channels, string(c))
	}
	period, rows, total, err := h.d.Reports.SourceFunnel(ctx, u,
		reporting.PeriodParams{From: reportDay(params.From), To: reportDay(params.To)}, p)
	if err != nil {
		return nil, fmt.Errorf("kênh bán và nguồn: %w", err)
	}
	from, to, err := periodDates(period)
	if err != nil {
		return nil, err
	}
	out := &gen.OrderSourceFunnel{From: from, To: to, Rows: make([]gen.OrderSourceFunnelRow, 0, len(rows)), Total: funnelRowOut(total)}
	for _, r := range rows {
		if isSource := r.SourceID != nil || r.NoSource; (isSource && bySource) || (!isSource && byChannel) {
			out.Rows = append(out.Rows, funnelRowOut(r))
		}
	}
	return out, nil
}

// dateBasis đọc cơ sở ngày, mặc định ngày tạo.
func dateBasis(v gen.OptOrderDateBasis) orderview.DateBasis {
	return orderview.DateBasis(v.Or(gen.OrderDateBasisCreated))
}

// periodDates là ngày đầu, ngày cuối của kỳ p trong thân trả về.
func periodDates(p reporting.Period) (from, to time.Time, err error) {
	if from, err = reportDate(p.FromDay); err != nil {
		return time.Time{}, time.Time{}, err
	}
	if to, err = reportDate(p.ToDay); err != nil {
		return time.Time{}, time.Time{}, err
	}
	return from, to, nil
}

func statusCellOut(c reporting.StatusCell) gen.OrderStatusCell {
	return gen.OrderStatusCell{Orders: gen.ReportCount(c.Orders), Amount: gen.Money(c.Amount)}
}

func matrixRowOut(r reporting.MatrixRow) gen.OrderStatusMatrixRow {
	cell := func(c orderview.ReportColumn) gen.OrderStatusCell { return statusCellOut(r.Cells[string(c)]) }
	return gen.OrderStatusMatrixRow{Key: r.Key, Label: r.Label, Cells: gen.OrderStatusCells{
		New: cell(orderview.ReportNew), Awaiting: cell(orderview.ReportAwaiting), Confirmed: cell(orderview.ReportConfirmed),
		OutOfStock: cell(orderview.ReportOutOfStock), Transfer: cell(orderview.ReportTransfer),
		Packing: cell(orderview.ReportPacking), Packed: cell(orderview.ReportPacked),
		AwaitingPickup: cell(orderview.ReportAwaitingPickup), Shipping: cell(orderview.ReportShipping),
		Delivered: cell(orderview.ReportDelivered), Failed: cell(orderview.ReportFailed),
		CancelCustomer: cell(orderview.ReportCancelCustomer), CancelSystem: cell(orderview.ReportCancelSystem),
		CancelCarrier: cell(orderview.ReportCancelCarrier), Returning: cell(orderview.ReportReturning),
		ReturnConfirm: cell(orderview.ReportReturnConfirm), Returned: cell(orderview.ReportReturned),
	}}
}

func funnelRowOut(r reporting.FunnelRow) gen.OrderSourceFunnelRow {
	out := gen.OrderSourceFunnelRow{
		Channel: r.Channel, Label: r.Label, Created: statusCellOut(r.Created), Lost: statusCellOut(r.Lost),
		Net: statusCellOut(r.Net), Delivered: statusCellOut(r.Delivered),
		CreatedReturns: gen.Money(r.CreatedReturns), DeliveredReturns: gen.Money(r.DeliveredReturns),
	}
	switch {
	case r.SourceID != nil:
		out.SourceId = gen.NewOptString(r.SourceID.String())
	case r.NoSource:
		out.SourceId = gen.NewOptString(reporting.NoneKey)
	}
	return out
}

// orderReport đọc phần "mở từ một ô báo cáo" của listOrders, countOrders cho người gọi u: có một trong reportColumn,
// dateBasis, reportFrom, reportTo thì danh sách theo đúng điều kiện và phạm vi Page của ma trận trạng thái; không có thì
// nil. Kỳ sai hay thiếu một đầu → order.ErrInvalidInput; không có quyền xem báo cáo bán hàng → reporting.ErrForbidden.
func orderReport(u identity.AuthUser, p gen.ListOrdersParams) (*queries.OrderReport, error) {
	if len(p.ReportColumn) == 0 && !p.DateBasis.IsSet() && !p.ReportFrom.IsSet() && !p.ReportTo.IsSet() {
		return nil, nil //nolint:nilnil // nil: danh sách không mở từ báo cáo
	}
	out := &queries.OrderReport{Basis: dateBasis(p.DateBasis)}
	for _, c := range p.ReportColumn {
		out.Columns = append(out.Columns, orderview.ReportColumn(c))
	}
	if p.ReportFrom.IsSet() != p.ReportTo.IsSet() {
		return nil, fmt.Errorf("%w: reportFrom và reportTo phải đi cùng nhau", order.ErrInvalidInput)
	}
	if from, ok := p.ReportFrom.Get(); ok {
		period, err := reporting.ParsePeriod(reportDay(from), reportDay(p.ReportTo.Value), reporting.MaxDays)
		if err != nil {
			return nil, fmt.Errorf("%w: kỳ báo cáo: %w", order.ErrInvalidInput, err)
		}
		out.From, out.To = period.Start, period.End
	}
	s := reporting.ScopeFor(u, uuid.Nil)
	if s.NoSales() {
		return nil, fmt.Errorf("danh sách đơn từ báo cáo: %w", reporting.ErrForbidden)
	}
	if !s.AllPages {
		out.Pages = s.PageIDs
	}
	return out, nil
}
