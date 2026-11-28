package t2

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/metrics"
)

// Báo cáo T2 (MO03): mỗi ngày giờ Việt Nam đạt khi đủ 24 khung đối chiếu done, không thiếu tin, p95 tin tới màn dưới
// 2.000 ms, Page ở chế độ chỉ xem cả ngày. Pass7Days khi 7 ngày cuối của báo cáo đều đạt.
const (
	auditsPerDay = 24
	maxDays      = 31
	passP95Ms    = 2000
	passDays     = 7
	// sendModeAudit là hành động audit khi đổi chế độ gửi (channel.Writer).
	sendModeAudit = "channel.send_mode_changed"
)

// Giờ Việt Nam: UTC+7, không đổi giờ mùa hè.
//
//nolint:gochecknoglobals // múi giờ cố định, chỉ đọc
var vnZone = time.FixedZone("ICT", 7*3600)

// Day là kết quả một ngày. P95Ms là p95 webhook_to_signal_ms chung mọi Page; rơi ngăn "lớn hơn 5000" thì ghi 5000.
type Day struct {
	Day                                      string
	AuditsExpected, AuditsDone, AuditsFailed int
	Checked, Missing                         int
	P95Ms                                    float64
	ReadOnlyAllDay                           bool
	BlockedSends                             int64
	Pass                                     bool
}

// ReportResult là báo cáo T2 của một Page.
type ReportResult struct {
	Days      []Day
	Pass7Days bool
}

// Report dựng báo cáo T2 của Page accID cho các ngày từ ngày của from tới ngày của to (giờ Việt Nam, gồm cả hai đầu,
// tối đa 31 ngày). tx đọc khung đối chiếu, tài khoản, lịch sử đổi chế độ gửi; d đọc chỉ số (metrics_minute, toàn hệ
// thống). Page không có → channel.ErrAccountNotFound. Khoảng sai → ErrBadRange, ErrRangeTooLong.
func Report(ctx context.Context, tx pgx.Tx, d *db.DB, accID uuid.UUID, from, to time.Time) (ReportResult, error) {
	f, t := from.In(vnZone), to.In(vnZone)
	start := time.Date(f.Year(), f.Month(), f.Day(), 0, 0, 0, 0, vnZone)
	last := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, vnZone)
	if last.Before(start) {
		return ReportResult{}, ErrBadRange
	}
	n := int(last.Sub(start).Hours()/24) + 1
	if n > maxDays {
		return ReportResult{}, ErrRangeTooLong
	}
	end := start.AddDate(0, 0, n)
	days := make([]Day, n)
	for i := range days {
		days[i] = Day{Day: start.AddDate(0, 0, i).Format(time.DateOnly), AuditsExpected: auditsPerDay}
	}
	if err := addAudits(ctx, tx, accID, start, end, days); err != nil {
		return ReportResult{}, err
	}
	p95, err := metrics.DailyP95(ctx, d, MetricWebhookToSignal, "", start, last, vnZone)
	if err != nil {
		return ReportResult{}, fmt.Errorf("đọc p95 tin tới màn: %w", err)
	}
	blocked, err := metrics.DailyCount(ctx, d, MetricBlockedSends, accID.String(), start, last, vnZone)
	if err != nil {
		return ReportResult{}, fmt.Errorf("đọc số lần gửi bị chặn: %w", err)
	}
	spans, err := enabledSpans(ctx, tx, accID)
	if err != nil {
		return ReportResult{}, err
	}
	for i := range days {
		ds := start.AddDate(0, 0, i)
		days[i].finish(p95[i], blocked[i].Count, spans, ds, ds.AddDate(0, 0, 1))
	}
	res := ReportResult{Days: days}
	if n >= passDays {
		res.Pass7Days = !slices.ContainsFunc(days[n-passDays:], func(x Day) bool { return !x.Pass })
	}
	return res, nil
}

// finish điền p95, số lần gửi bị chặn, ReadOnlyAllDay và Pass của ngày [ds, de) từ số liệu đã đọc.
func (x *Day) finish(p95 metrics.DayP95, blocked int64, spans []span, ds, de time.Time) {
	x.BlockedSends = blocked
	x.P95Ms = min(p95.P95Ms, metrics.HistBoundsMs[len(metrics.HistBoundsMs)-1])
	x.ReadOnlyAllDay = !slices.ContainsFunc(spans, func(s span) bool { return s.overlaps(ds, de) })
	latencyOK := p95.P95Ms < passP95Ms
	if p95.Count == 0 {
		latencyOK = x.Checked == 0 // không có tin thì không có gì để đo; có tin mà không có số đo thì không đạt
	}
	x.Pass = x.AuditsDone == auditsPerDay && x.Missing == 0 && latencyOK && x.ReadOnlyAllDay
}

// addAudits cộng khung đối chiếu của Page trong [start, end) vào từng ngày.
func addAudits(ctx context.Context, tx pgx.Tx, accID uuid.UUID, start, end time.Time, days []Day) error {
	rows, err := store.New(tx).ListDeliveryAudits(ctx, store.ListDeliveryAuditsParams{
		ChannelAccountID: accID, FromAt: start.UTC(), ToAt: end.UTC(),
	})
	if err != nil {
		return fmt.Errorf("đọc khung đối chiếu: %w", err)
	}
	for _, r := range rows {
		i := int(r.WindowStart.Sub(start).Hours() / 24)
		if i < 0 || i >= len(days) {
			continue
		}
		switch r.Status {
		case "done":
			days[i].AuditsDone++
			days[i].Checked += int(r.Checked)
			days[i].Missing += int(r.Missing)
		case "failed":
			days[i].AuditsFailed++
		}
	}
	return nil
}

// span là một đoạn thời gian Page ở chế độ gửi thật; zero from = từ trước; zero to = tới nay.
type span struct{ from, to time.Time }

func (s span) overlaps(a, b time.Time) bool {
	return (s.from.IsZero() || s.from.Before(b)) && (s.to.IsZero() || s.to.After(a))
}

// enabledSpans dựng các đoạn Page ở enabled từ lịch sử đổi chế độ (audit channel.send_mode_changed; mỗi dòng là một lần
// đổi thật nên chế độ lật qua lại) và chế độ hiện tại: đi ngược từ hiện tại.
func enabledSpans(ctx context.Context, tx pgx.Tx, accID uuid.UUID) ([]span, error) {
	acc, err := channel.Account(ctx, tx, accID)
	if err != nil {
		return nil, err //nolint:wrapcheck // channel đã bọc việc đang làm
	}
	recs, err := identity.ListEntityAudit(ctx, tx, channel.EntityAccount, accID.String())
	if err != nil {
		return nil, fmt.Errorf("đọc lịch sử đổi chế độ gửi: %w", err)
	}
	var at []time.Time
	for _, r := range recs {
		if r.Action == sendModeAudit {
			at = append(at, r.CreatedAt)
		}
	}
	slices.SortFunc(at, func(a, b time.Time) int { return a.Compare(b) })
	cur := acc.SendMode == channel.SendModeEnabled
	if len(at) == 0 {
		if cur {
			return []span{{}}, nil
		}
		return nil, nil
	}
	after := make([]bool, len(at)) // chế độ enabled sau lần đổi k
	after[len(at)-1] = cur
	for k := len(at) - 2; k >= 0; k-- {
		after[k] = !after[k+1]
	}
	var out []span
	if !after[0] { // trước lần đổi đầu là lật của sau lần đầu: enabled khi sau lần đầu là read_only
		out = append(out, span{to: at[0]})
	}
	for k := range at {
		if !after[k] {
			continue
		}
		s := span{from: at[k]}
		if k+1 < len(at) {
			s.to = at[k+1]
		}
		out = append(out, s)
	}
	return out, nil
}
