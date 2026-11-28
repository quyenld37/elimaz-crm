package metrics

import (
	"context"
	"errors"
	"fmt"
	"time"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/internal/store"
)

// Đọc chỉ số theo ngày (báo cáo T2, kế hoạch M7 Task 266): cộng các phút đã ghi (metrics_minute) theo ngày dương lịch
// của loc. Ngày là khoảng tròn 24 giờ kể từ nửa đêm của from nên loc không được có đổi giờ mùa hè (giờ Việt Nam không
// có). Mọi tiến trình cộng chung; label rỗng nghĩa là mọi nhãn.

// ErrBadDayRange báo from sau to hay loc nil.
var ErrBadDayRange = errors.New("metrics: khoảng ngày sai")

// DayP95 là p95 của một chỉ số histogram trong một ngày: Day dạng 2006-01-02, Count số lần đo, P95Ms cận trên của ngăn
// chứa phân vị 95 (QuantileFromHist; +Inf khi rơi ngăn "lớn hơn 5000", 0 khi ngày không có lần đo).
type DayP95 struct {
	Day   string
	Count int64
	P95Ms float64
}

// DayCount là tổng một counter trong một ngày.
type DayCount struct {
	Day   string
	Count int64
}

// dayWindow trả đầu ngày đầu, đầu ngày sau ngày cuối và nhãn của từng ngày trong [from, to] (theo lịch của loc).
func dayWindow(from, to time.Time, loc *time.Location) (start, end time.Time, days []string, err error) {
	if loc == nil {
		return time.Time{}, time.Time{}, nil, fmt.Errorf("%w: thiếu múi giờ", ErrBadDayRange)
	}
	f, t := from.In(loc), to.In(loc)
	start = time.Date(f.Year(), f.Month(), f.Day(), 0, 0, 0, 0, loc)
	last := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, loc)
	if last.Before(start) {
		return time.Time{}, time.Time{}, nil, fmt.Errorf("%w: from sau to", ErrBadDayRange)
	}
	for d := start; !d.After(last); d = d.AddDate(0, 0, 1) {
		days = append(days, d.Format(time.DateOnly))
	}
	return start, start.AddDate(0, 0, len(days)), days, nil
}

// DailyP95 trả p95 của histogram name (nhãn label; rỗng: mọi nhãn) cho từng ngày từ ngày của from tới ngày của to,
// theo lịch của loc, kể cả ngày không có số liệu (Count 0, P95Ms 0): cộng mảng hist của các phút trong ngày rồi lấy
// phân vị 95 (QuantileFromHist).
func DailyP95(ctx context.Context, d *db.DB, name, label string, from, to time.Time, loc *time.Location) ([]DayP95, error) {
	start, end, days, err := dayWindow(from, to, loc)
	if err != nil {
		return nil, err
	}
	rows, err := store.New(d.Pool).MetricHistByDay(ctx, store.MetricHistByDayParams{FromAt: start.UTC(), Name: name, Label: label, ToAt: end.UTC()})
	if err != nil {
		return nil, fmt.Errorf("đọc chỉ số %s theo ngày: %w", name, err)
	}
	hists := make([][]int, len(days))
	for i := range hists {
		hists[i] = make([]int, len(HistBoundsMs)+1)
	}
	for _, r := range rows {
		if r.DayIdx < 0 || int(r.DayIdx) >= len(days) || r.Bin < 0 || int(r.Bin) >= len(HistBoundsMs)+1 {
			continue
		}
		hists[r.DayIdx][r.Bin] = int(r.N)
	}
	out := make([]DayP95, len(days))
	for i, day := range days {
		var n int64
		for _, c := range hists[i] {
			n += int64(c)
		}
		out[i] = DayP95{Day: day, Count: n, P95Ms: QuantileFromHist(hists[i], 95)}
	}
	return out, nil
}

// DailyCount trả tổng counter name (nhãn label; rỗng: mọi nhãn) cho từng ngày như DailyP95; ngày không có dòng: 0.
func DailyCount(ctx context.Context, d *db.DB, name, label string, from, to time.Time, loc *time.Location) ([]DayCount, error) {
	start, end, days, err := dayWindow(from, to, loc)
	if err != nil {
		return nil, err
	}
	rows, err := store.New(d.Pool).MetricCountByDay(ctx, store.MetricCountByDayParams{FromAt: start.UTC(), Name: name, Label: label, ToAt: end.UTC()})
	if err != nil {
		return nil, fmt.Errorf("đọc chỉ số %s theo ngày: %w", name, err)
	}
	out := make([]DayCount, len(days))
	for i, day := range days {
		out[i].Day = day
	}
	for _, r := range rows {
		if r.DayIdx >= 0 && int(r.DayIdx) < len(days) {
			out[r.DayIdx].Count = r.Total
		}
	}
	return out, nil
}
