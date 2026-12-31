package reporting

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// Tổng quan trong ngày (BC01, Task 229 = M6-06): đơn lên, doanh số, hủy, giao thành công, hoàn, khách trả, chờ xử lý,
// theo kênh, theo ngày. Mỗi ô là một Metric của danh sách chi tiết và tính bằng đúng orderSet (dashboard_dynsql.go).

// DashboardParams là tham số của tổng quan: kỳ from, to.
type DashboardParams struct {
	PeriodParams
	// now là đồng hồ của lần tính (zero: giờ thật); chỉ test đặt, tham số JSON không có trường này.
	now time.Time
}

// Amounts là số đơn, doanh số tiền hàng (tiền hàng sau giảm, Q3) và phí ship thu khách của một tập đơn.
type Amounts struct {
	Orders             int64 `json:"orders"`
	GoodsAmount        int64 `json:"goodsAmount"`
	ShippingFeeCharged int64 `json:"shippingFeeCharged"`
}

func (a Amounts) add(b Amounts) Amounts {
	return Amounts{a.Orders + b.Orders, a.GoodsAmount + b.GoodsAmount, a.ShippingFeeCharged + b.ShippingFeeCharged}
}

// CustomerReturns là đơn có phiếu khách trả nhận trong kỳ (Items: số đơn, Metric customer_returned) và tổng tiền hoàn
// của các phiếu đó.
type CustomerReturns struct {
	Items        int64 `json:"items"`
	RefundAmount int64 `json:"refundAmount"`
}

// Pending là số đơn chờ xử lý hiện tại, không theo kỳ: chờ xác nhận (new), chờ gửi hãng (confirmed chưa có vận đơn
// hiện hành), yêu cầu hủy.
type Pending struct {
	Confirm         int64 `json:"confirm"`
	Ship            int64 `json:"ship"`
	CancelRequested int64 `json:"cancelRequested"`
}

// ChannelRow là số của một kênh (facebook, zalo, web, manual, store, unknown): đơn lên và đơn lên chưa hủy.
type ChannelRow struct {
	Channel string  `json:"channel"`
	Placed  Amounts `json:"placed"`
	Active  Amounts `json:"active"`
}

// DayRow là số của một ngày giờ VN: đơn lên chưa hủy theo ngày lên, đơn giao thành công theo ngày giao.
type DayRow struct {
	Day       string  `json:"day"`
	Active    Amounts `json:"active"`
	Delivered Amounts `json:"delivered"`
}

// HourRow là số đơn lên chưa hủy (cùng tập với ô Active) của một giờ VN (0–23) của kỳ một ngày.
type HourRow struct {
	Hour   int     `json:"hour"`
	Active Amounts `json:"active"`
}

// DashboardReport là kết quả của tổng quan; JSON đúng SalesDashboardReport của hợp đồng (lần chạy nền dạng json).
// Placed: đơn lên trong kỳ; Active: Placed trừ đơn đang hủy; Cancelled: Placed đang hủy; Delivered, Returned: theo ngày
// hoàn tất; AvgGoodsAmount = Active.GoodsAmount / Active.Orders làm tròn nửa lên, nil khi 0 đơn; ByDay chỉ có khi kỳ
// dài hơn một ngày (đủ mọi ngày của kỳ).
type DashboardReport struct {
	Status          string          `json:"status"`
	Period          Period          `json:"period"`
	GeneratedAt     time.Time       `json:"generatedAt"`
	Placed          Amounts         `json:"placed"`
	Active          Amounts         `json:"active"`
	Cancelled       Amounts         `json:"cancelled"`
	Delivered       Amounts         `json:"delivered"`
	Returned        Amounts         `json:"returned"`
	AvgGoodsAmount  *int64          `json:"avgGoodsAmount"`
	CustomerReturns CustomerReturns `json:"customerReturns"`
	Pending         Pending         `json:"pending"`
	ByChannel       []ChannelRow    `json:"byChannel"`
	ByDay           []DayRow        `json:"byDay"`
	// ByHour: đủ 24 giờ VN, chỉ khi kỳ một ngày (Task 587, biểu đồ doanh số theo giờ); nil với kỳ dài hơn và ở kết quả
	// cũ đã lưu.
	ByHour []HourRow `json:"byHour,omitempty"`
	// Previous: kỳ liền trước cùng số ngày (Task 576, so ▲▼); nil ở kết quả cũ đã lưu trước Task 576.
	Previous *DashboardPrevious `json:"previous,omitempty"`
	// ReturnRate30: tỷ lệ hoàn 30 ngày kết thúc cuối kỳ (Task 601); nil ở kết quả cũ đã lưu.
	ReturnRate30 *ReturnRate30 `json:"returnRate30,omitempty"`
	// Profit: lợi nhuận gộp ước tính của đơn chưa hủy trong kỳ; nil khi người xem thiếu catalog.cost.read (doanh số trừ
	// lợi nhuận ra giá vốn) và ở kết quả cũ đã lưu.
	Profit *Profit `json:"profit,omitempty"`
}

// returnRateDays là độ dài cửa sổ của tỷ lệ hoàn.
const returnRateDays = 30

// Profit là Lợi nhuận gộp ước tính của các đơn chưa hủy trong kỳ (cùng tập đơn với Active): tiền hàng sau giảm trừ Giá
// vốn bình quân HIỆN TẠI của biến thể (inventory.variant_costs_v, không phải Giá nhập gõ tay; đơn không lưu giá vốn lúc
// bán, nên Giá vốn đổi thì đơn cũ đổi theo). Chưa trừ ship, phí sàn, chi phí khác; không tính tiền hoàn. Dòng đơn chưa có
// giá vốn không vào GrossProfit và được đếm ở LinesMissingCost;
// LinesWithCost = 0 thì chưa có lợi nhuận để báo (màn hiện "Chưa có giá vốn", không phải 0 đồng).
type Profit struct {
	GrossProfit      int64 `json:"grossProfit"`
	LinesWithCost    int64 `json:"linesWithCost"`
	LinesMissingCost int64 `json:"linesMissingCost"`
}

// ReturnRate30 là số đơn giao thành công và đơn hoàn (theo ngày hoàn tất, cùng tập ô Delivered, Returned) của 30 ngày
// kết thúc cuối kỳ đang xem, và của 30 ngày liền trước nó. Tỷ lệ = Returned / (Delivered + Returned); không đổi theo
// độ dài kỳ, cùng phạm vi người xem.
type ReturnRate30 struct {
	Period            Period `json:"period"`
	Delivered         int64  `json:"delivered"`
	Returned          int64  `json:"returned"`
	PreviousDelivered int64  `json:"previousDelivered"`
	PreviousReturned  int64  `json:"previousReturned"`
}

// trailingPeriod là kỳ days ngày kết thúc ngay trước end (end là đầu ngày giờ VN).
func trailingPeriod(end time.Time, days int) Period {
	start := end.AddDate(0, 0, -days)
	return Period{
		FromDay: start.In(VN).Format(dayLayout), ToDay: end.Add(-time.Nanosecond).In(VN).Format(dayLayout),
		Start: start, End: end,
	}
}

// returnRate30 tính ReturnRate30 cho cửa sổ kết thúc cuối kỳ period.
func returnRate30(ctx context.Context, tx pgx.Tx, s DataScope, period Period) (*ReturnRate30, error) {
	win := trailingPeriod(period.End, returnRateDays)
	cur, err := returnRateCells(ctx, tx, s, win)
	if err != nil {
		return nil, err
	}
	prev, err := returnRateCells(ctx, tx, s, PreviousPeriod(win))
	if err != nil {
		return nil, err
	}
	var c, p DashboardReport
	fillCells(&c, cur)
	fillCells(&p, prev)
	return &ReturnRate30{
		Period: win, Delivered: c.Delivered.Orders, Returned: c.Returned.Orders,
		PreviousDelivered: p.Delivered.Orders, PreviousReturned: p.Returned.Orders,
	}, nil
}

// DashboardPrevious là các ô theo kỳ của tổng quan tính cho kỳ liền trước cùng số ngày (cùng câu, cùng phạm vi).
type DashboardPrevious struct {
	Period         Period  `json:"period"`
	Placed         Amounts `json:"placed"`
	Active         Amounts `json:"active"`
	Cancelled      Amounts `json:"cancelled"`
	Delivered      Amounts `json:"delivered"`
	Returned       Amounts `json:"returned"`
	AvgGoodsAmount *int64  `json:"avgGoodsAmount"`
	// ByHour: như DashboardReport.ByHour của kỳ trước (hôm qua khi kỳ là một ngày).
	ByHour []HourRow `json:"byHour,omitempty"`
	// SameHourUntil (Task 636): khi kỳ đang xem là đúng một ngày và hôm nay giờ VN nằm trong kỳ, các ô số của kỳ trước
	// chỉ tính tới mốc này (cùng giờ phút của hôm qua, loại trừ) để so "hôm nay tới 14h" với "hôm qua tới 14h"; nil:
	// các ô số là cả kỳ trước. Period và ByHour của kỳ trước vẫn là cả ngày.
	SameHourUntil *time.Time `json:"sameHourUntil,omitempty"`
	// Profit: như DashboardReport.Profit của kỳ trước (cùng cửa sổ với các ô số, kể cả SameHourUntil); nil khi
	// DashboardReport.Profit nil.
	Profit *Profit `json:"profit,omitempty"`
}

// PreviousPeriod là kỳ liền trước p cùng số ngày (kết thúc ngay trước ngày đầu của p).
func PreviousPeriod(p Period) Period {
	start := p.Start.AddDate(0, 0, -p.Days())
	return Period{
		FromDay: start.In(VN).Format(dayLayout), ToDay: p.Start.Add(-time.Nanosecond).In(VN).Format(dayLayout),
		Start: start, End: p.Start,
	}
}

// sameHourWindow là phần của kỳ trước prev tính tới cùng giờ phút với now của kỳ p (xem DashboardPrevious.SameHourUntil):
// chỉ khi p đúng một ngày và now nằm trong p; ngược lại trả prev và nil.
func sameHourWindow(p, prev Period, now time.Time) (Period, *time.Time) {
	if p.Days() != 1 || now.Before(p.Start) || !now.Before(p.End) {
		return prev, nil
	}
	cut := prev.Start.Add(now.Sub(p.Start))
	w := prev
	w.End = cut
	return w, &cut
}

// ReportRows là số dòng của kết quả cho thuộc tính report.rows của span.
func (r DashboardReport) ReportRows() int { return len(r.ByChannel) + len(r.ByDay) }

// StatusReady là trạng thái của kết quả xem được ngay.
const StatusReady = "ready"

// channelOrder là thứ tự các dòng kênh (C03: kênh rỗng là unknown, không tự gán Facebook).
//
//nolint:gochecknoglobals // bảng hằng chỉ đọc
var channelOrder = []string{"facebook", "zalo", "web", "manual", "store", UnknownKey}

func dashboardDef() Def {
	d := newDef[DashboardParams](KeyDashboard, FamilySales, permRevenueRead)
	d.JSON = func(ctx context.Context, tx pgx.Tx, s DataScope, p Params) (any, error) {
		dp, ok := p.(*DashboardParams)
		if !ok {
			return nil, fmt.Errorf("tham số tổng quan %T: %w", p, ErrBadParams)
		}
		return dashboard(ctx, tx, s, dp)
	}
	d.Rows, d.Columns, d.FileName = dashboardRows, dashboardColumns, periodFile("tong-quan")
	return d
}

func newDashboardReport(p Period) DashboardReport {
	return DashboardReport{Status: StatusReady, Period: p, GeneratedAt: time.Now().UTC(), ByChannel: []ChannelRow{}, ByDay: []DayRow{}}
}

// dashboard tính tổng quan của kỳ p cho phạm vi s: một câu cho mọi ô số, cùng câu đó cho kỳ liền trước (Previous),
// một câu cho ByDay khi kỳ dài hơn một ngày.
func dashboard(ctx context.Context, tx pgx.Tx, s DataScope, p *DashboardParams) (DashboardReport, error) {
	period, err := p.Period()
	if err != nil {
		return DashboardReport{}, err
	}
	rows, err := dashboardCells(ctx, tx, s, period)
	if err != nil {
		return DashboardReport{}, err
	}
	r := newDashboardReport(period)
	fillCells(&r, rows)
	prev := PreviousPeriod(period)
	now := p.now
	if now.IsZero() {
		now = time.Now()
	}
	window, until := sameHourWindow(period, prev, now.UTC())
	var prevRows []cellRow // đúng 0:00 giờ VN: chưa có phút nào của hôm qua để so, kỳ trước rỗng
	if window.Start.Before(window.End) {
		if prevRows, err = dashboardCells(ctx, tx, s, window); err != nil {
			return DashboardReport{}, err
		}
	}
	pr := newDashboardReport(prev)
	fillCells(&pr, prevRows)
	r.Previous = &DashboardPrevious{
		Period: prev, Placed: pr.Placed, Active: pr.Active, Cancelled: pr.Cancelled, Delivered: pr.Delivered,
		Returned: pr.Returned, AvgGoodsAmount: pr.AvgGoodsAmount, SameHourUntil: until,
	}
	if s.CostRead {
		if err = fillProfit(ctx, tx, s, &r, period, window); err != nil {
			return DashboardReport{}, err
		}
	}
	if r.ReturnRate30, err = returnRate30(ctx, tx, s, period); err != nil {
		return DashboardReport{}, err
	}
	if period.Days() == 1 {
		if r.ByHour, err = dashboardHours(ctx, tx, s, period); err != nil {
			return DashboardReport{}, err
		}
		if r.Previous.ByHour, err = dashboardHours(ctx, tx, s, prev); err != nil {
			return DashboardReport{}, err
		}
	}
	if period.Days() > 1 {
		days, err := dashboardDays(ctx, tx, s, period)
		if err != nil {
			return DashboardReport{}, err
		}
		r.ByDay = fillDays(period, days)
	}
	return r, nil
}

// fillProfit điền Profit của kỳ đang xem và của kỳ trước (cửa sổ prevWindow; rỗng thì kỳ trước chưa có phút nào để so).
func fillProfit(ctx context.Context, tx pgx.Tx, s DataScope, r *DashboardReport, period, prevWindow Period) error {
	cur, err := dashboardProfit(ctx, tx, s, period)
	if err != nil {
		return err
	}
	r.Profit = &cur
	prev := Profit{}
	if prevWindow.Start.Before(prevWindow.End) {
		if prev, err = dashboardProfit(ctx, tx, s, prevWindow); err != nil {
			return err
		}
	}
	r.Previous.Profit = &prev
	return nil
}

// cellRow là một dòng của câu ô số: tập (Metric) × kênh.
type cellRow struct {
	Metric  Metric
	Channel string
	Amounts Amounts
	Refund  int64
}

// withoutProfit bỏ khóa profit của kỳ đang xem và kỳ trước khỏi kết quả tổng quan đã lưu của lần chạy nền: người mở lần
// chạy có thể không phải người tạo, hoặc đã mất quyền xem giá sau khi chạy.
func withoutProfit(raw json.RawMessage) (json.RawMessage, error) {
	var report map[string]json.RawMessage
	if err := json.Unmarshal(raw, &report); err != nil {
		return nil, fmt.Errorf("đọc kết quả tổng quan đã lưu: %w", err)
	}
	delete(report, "profit")
	if prev, ok := report["previous"]; ok {
		var p map[string]json.RawMessage
		if err := json.Unmarshal(prev, &p); err != nil {
			return nil, fmt.Errorf("đọc kỳ trước của kết quả tổng quan đã lưu: %w", err)
		}
		delete(p, "profit")
		b, err := json.Marshal(p)
		if err != nil {
			return nil, fmt.Errorf("ghi lại kỳ trước của kết quả tổng quan: %w", err)
		}
		report["previous"] = b
	}
	out, err := json.Marshal(report)
	if err != nil {
		return nil, fmt.Errorf("ghi lại kết quả tổng quan: %w", err)
	}
	return out, nil
}

// fillCells cộng các dòng (Metric × kênh) vào các ô và dựng ByChannel theo channelOrder (chỉ kênh có đơn lên).
func fillCells(r *DashboardReport, rows []cellRow) {
	placed, active := map[string]Amounts{}, map[string]Amounts{}
	for _, row := range rows {
		a := row.Amounts
		switch row.Metric {
		case MetricPlaced:
			r.Placed = r.Placed.add(a)
			placed[row.Channel] = placed[row.Channel].add(a)
		case MetricPlacedActive:
			r.Active = r.Active.add(a)
			active[row.Channel] = active[row.Channel].add(a)
		case MetricCancelled:
			r.Cancelled = r.Cancelled.add(a)
		case MetricDelivered:
			r.Delivered = r.Delivered.add(a)
		case MetricReturned:
			r.Returned = r.Returned.add(a)
		case MetricCustomerReturned:
			r.CustomerReturns.Items += a.Orders
			r.CustomerReturns.RefundAmount += row.Refund
		case MetricPendingConfirm:
			r.Pending.Confirm += a.Orders
		case MetricPendingShip:
			r.Pending.Ship += a.Orders
		case MetricCancelRequested:
			r.Pending.CancelRequested += a.Orders
		}
	}
	r.AvgGoodsAmount = avgGoods(r.Active)
	for _, c := range channelOrder {
		if p, ok := placed[c]; ok {
			r.ByChannel = append(r.ByChannel, ChannelRow{Channel: c, Placed: p, Active: active[c]})
		}
	}
}

// dayRow là một dòng của câu theo ngày: tập (placed_active hay delivered) × ngày giờ VN.
type dayRow struct {
	Metric  Metric
	Day     string
	Amounts Amounts
}

// fillDays dựng đủ mọi ngày của kỳ (ngày không có đơn là 0).
func fillDays(p Period, rows []dayRow) []DayRow {
	out := make([]DayRow, 0, p.Days())
	idx := map[string]int{}
	for d := p.Start.In(VN); d.Before(p.End); d = d.AddDate(0, 0, 1) {
		idx[d.Format(dayLayout)] = len(out)
		out = append(out, DayRow{Day: d.Format(dayLayout)})
	}
	for _, row := range rows {
		i, ok := idx[row.Day]
		if !ok {
			continue // không xảy ra: mốc của tập nằm trong kỳ
		}
		switch row.Metric {
		case MetricPlacedActive:
			out[i].Active = out[i].Active.add(row.Amounts)
		case MetricDelivered:
			out[i].Delivered = out[i].Delivered.add(row.Amounts)
		default:
		}
	}
	return out
}

// hoursPerDay là số dòng của ByHour.
const hoursPerDay = 24

// fillHours dựng đủ 24 giờ (giờ không có đơn là 0) từ các dòng (giờ, số) của câu theo giờ.
func fillHours(rows []hourRow) []HourRow {
	out := make([]HourRow, hoursPerDay)
	for h := range out {
		out[h].Hour = h
	}
	for _, row := range rows {
		if row.Hour >= 0 && row.Hour < hoursPerDay {
			out[row.Hour].Active = out[row.Hour].Active.add(row.Amounts)
		}
	}
	return out
}

// avgGoods là doanh số trung bình một đơn làm tròn nửa lên tới đồng (số nguyên, tiền không âm); 0 đơn → nil.
func avgGoods(a Amounts) *int64 {
	if a.Orders <= 0 {
		return nil
	}
	v := (2*a.GoodsAmount + a.Orders) / (2 * a.Orders)
	return &v
}
