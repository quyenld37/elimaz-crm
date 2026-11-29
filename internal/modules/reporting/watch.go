package reporting

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/reporting/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/metrics"
	"elimaz.com.vn/crm/internal/platform/observability"
	"elimaz.com.vn/crm/internal/platform/observability/alertjobs"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/schedules"
)

// Theo dõi sát 14 ngày sau mở bán (kế hoạch M7, Task 271 = M7-26; Q15). Ngày i của theo dõi là ngày giờ Việt Nam thứ i
// sau ngày của điểm không quay lại (ngày mở bán là ngày 0, không tính). Một ngày "xanh" khi đối chiếu tồn và đối chiếu COD
// của ngày đều đạt và không có việc in_doubt quá 24 giờ; thiếu số liệu thì không xanh. Kết thúc theo dõi khi đã đủ 14
// ngày và 7 ngày gần nhất liền nhau đều xanh. Hàm ghi chạy trong transaction tenant của bên gọi, không giữ trạng thái
// (chạy lại được trong db.RetryTx).

// Hằng số của theo dõi sát.
const (
	// WatchKindName là tên việc giao dịch và lịch tính số liệu một ngày (theo tenant).
	WatchKindName = "reporting.watch_day"
	// WatchAlertKindName là tên lệnh cảnh báo thường "watch:<ngày>".
	WatchAlertKindName = "reporting.watch_alert"

	// WatchEvery là chu kỳ của lịch; ngày chỉ được tính một lần (dòng đã có thì bỏ qua) nên chạy dày không tốn.
	WatchEvery = 30 * time.Minute
	// watchDueAfter: ngày D được tính từ 07:30 giờ VN (00:30 UTC) sáng hôm sau, sau khi hai lần đối chiếu đêm xong.
	watchDueAfter = 7*time.Hour + 30*time.Minute
	// WatchMaxCatchUp là số ngày tối đa một lượt tính bù.
	WatchMaxCatchUp = 3
	// WatchExitDays, WatchExitGreen: tiêu chí kết thúc.
	WatchExitDays  = 14
	WatchExitGreen = 7

	watchAlertTimeout = 10 * time.Second
	// watchInboxMetric: p95 hộp chat của ngày là p95 webhook_to_signal_ms chung mọi Page (cùng số với báo cáo T2).
	watchInboxMetric = "webhook_to_signal_ms"
)

// WatchDeps là phụ thuộc của việc ghi một ngày: pool (số liệu vận hành của platform, p95) và hàng đợi (lệnh cảnh báo).
type WatchDeps struct {
	DB    *db.DB
	Queue queue.JobQueue
}

// WatchDay là một ngày theo dõi. StockOK, CodOK, InboxP95Ms nil: thiếu số liệu.
type WatchDay struct {
	Day                                                                                string
	StockOK, CodOK                                                                     *bool
	InDoubtOver24h, DeadOpen, UrgentAlerts                                             int
	InboxP95Ms                                                                         *int
	MsgMissing, UnmatchedCarrierEvents, LegacyReturns, AdjustmentsSinceOpening, Orders int
	Green                                                                              bool
}

// Watch là tình trạng theo dõi sát. RunID nil: chưa có lượt live hoàn tất (chưa mở bán). DaysSinceOpen là số ngày đã
// kết thúc kể từ ngày mở bán; ConsecutiveGreen là số ngày xanh liền tính từ ngày DaysSinceOpen lùi về.
type Watch struct {
	RunID            *uuid.UUID
	Days             []WatchDay
	DaysSinceOpen    int
	ConsecutiveGreen int
	ExitReady        bool
	ClosedAt         *time.Time
}

// WatchGreen cho biết một ngày xanh: xanh khi và chỉ khi đối chiếu tồn và COD cùng đạt (không thiếu) và không có việc in_doubt quá 24 giờ.
func WatchGreen(stockOK, codOK *bool, inDoubtOver24h int) bool {
	return stockOK != nil && *stockOK && codOK != nil && *codOK && inDoubtOver24h == 0
}

// WatchStatus tính số ngày xanh liền (từ ngày n lùi về ngày 1) và exitReady (n ≥ 14 và ngày n-6..n đều xanh) từ
// greens: chỉ số ngày → xanh; ngày thiếu dòng coi như không xanh.
func WatchStatus(n int, greens map[int]bool) (consecutive int, ready bool) {
	for i := n; i >= 1 && greens[i]; i-- {
		consecutive++
	}
	return consecutive, n >= WatchExitDays && consecutive >= WatchExitGreen
}

func vnDate(t time.Time) time.Time {
	y, m, d := t.In(VN).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// watchIndex là chỉ số ngày (số ngày lịch sau ngày mở bán) của day (giờ VN).
func watchIndex(opened time.Time, day time.Time) int {
	return int(vnDate(day).Sub(vnDate(opened)).Hours() / 24)
}

// daysSinceOpen là số ngày đã kết thúc kể từ ngày mở bán tại now (hôm nay chưa tính, ngày mở bán là ngày 0).
func daysSinceOpen(opened, now time.Time) int {
	return max(0, watchIndex(opened, now)-1)
}

// WatchDaysDue là các ngày (YYYY-MM-DD giờ VN) cần tính tại now: sau ngày mở bán, đã qua 07:30 sáng hôm sau, chưa có
// trong have; tăng dần, tối đa limit.
func WatchDaysDue(opened, now time.Time, have map[string]bool, limit int) []string {
	var out []string
	for d := vnDate(opened).AddDate(0, 0, 1); len(out) < limit; d = d.AddDate(0, 0, 1) {
		start := time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, VN)
		if start.AddDate(0, 0, 1).Add(watchDueAfter).After(now) {
			break
		}
		if day := d.Format(dayLayout); !have[day] {
			out = append(out, day)
		}
	}
	return out
}

type watchRun struct {
	ID       uuid.UUID
	Decider  uuid.UUID
	Opened   time.Time
	ClosedAt *time.Time
}

func liveRunForWatch(ctx context.Context, q *store.Queries) (watchRun, bool, error) {
	r, err := q.GetLiveRunForWatch(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return watchRun{}, false, nil
	}
	if err != nil {
		return watchRun{}, false, fmt.Errorf("đọc lượt mở bán thật: %w", err)
	}
	return watchRun{ID: r.ID, Decider: r.DeciderUserID, Opened: r.PointOfNoReturnAt.Time, ClosedAt: optTime(r.WatchClosedAt)}, true, nil
}

// RecordWatchDay tính và ghi (upsert theo (tenant, ngày)) số liệu của ngày day (giờ VN), rồi ghi lệnh cảnh báo
// "watch:<ngày>" cùng transaction (worker gửi sau commit; ghi lần hai cùng ngày không tạo cảnh báo thứ hai). Chưa có
// lượt live hoàn tất → ErrRunNotFound; day sai dạng hay không sau ngày mở bán → ErrBadParams.
func RecordWatchDay(ctx context.Context, tx pgx.Tx, deps WatchDeps, tenantID uuid.UUID, day string, now time.Time) (WatchDay, error) {
	q := store.New(tx)
	run, ok, err := liveRunForWatch(ctx, q)
	switch {
	case err != nil:
		return WatchDay{}, err
	case !ok:
		return WatchDay{}, ErrRunNotFound
	}
	start, err := time.ParseInLocation(dayLayout, day, VN)
	if err != nil || start.Format(dayLayout) != day || watchIndex(run.Opened, start) < 1 {
		return WatchDay{}, ErrBadParams
	}
	end := start.AddDate(0, 0, 1)
	w := WatchDay{Day: day}
	if err := watchReconcile(ctx, q, start, end, &w); err != nil {
		return WatchDay{}, err
	}
	ops, err := observability.TenantOpsSummary(ctx, deps.DB, tenantID, start, end)
	if err != nil {
		return WatchDay{}, fmt.Errorf("số liệu vận hành của ngày: %w", err)
	}
	w.InDoubtOver24h, w.DeadOpen, w.UrgentAlerts = ops.InDoubtOver24h, ops.DeadOpen, ops.UrgentAlerts
	p95, err := metrics.DailyP95(ctx, deps.DB, watchInboxMetric, "", start, start, VN)
	if err != nil {
		return WatchDay{}, fmt.Errorf("p95 hộp chat của ngày: %w", err)
	}
	if len(p95) == 1 && p95[0].Count > 0 {
		v := int(p95[0].P95Ms)
		w.InboxP95Ms = &v
	}
	c, err := q.WatchDayCounts(ctx, store.WatchDayCountsParams{FromAt: start.UTC(), ToAt: end.UTC(), OpenedAt: run.Opened.UTC()})
	if err != nil {
		return WatchDay{}, fmt.Errorf("đếm số liệu của ngày: %w", err)
	}
	w.MsgMissing, w.UnmatchedCarrierEvents, w.LegacyReturns = int(c.MsgMissing), int(c.UnmatchedCarrierEvents), int(c.LegacyReturns)
	w.AdjustmentsSinceOpening, w.Orders = int(c.AdjustmentsSinceOpening), int(c.Orders)
	w.Green = WatchGreen(w.StockOK, w.CodOK, w.InDoubtOver24h)
	if err := q.UpsertWatchDay(ctx, upsertParams(tenantID, start, now, w)); err != nil {
		return WatchDay{}, fmt.Errorf("ghi ngày theo dõi: %w", err)
	}
	if deps.Queue != nil {
		_, _, err := deps.Queue.Enqueue(ctx, tx, watchAlertKind(), queue.NewJob{
			TenantID: &tenantID, DedupeKey: "watch:" + day, Payload: alertPayloadOf(w),
		})
		if err != nil {
			return WatchDay{}, fmt.Errorf("ghi lệnh cảnh báo theo dõi: %w", err)
		}
	}
	return w, nil
}

// watchReconcile điền StockOK, CodOK từ lần đối chiếu cuối cùng trong ngày; không có lần nào → nil.
func watchReconcile(ctx context.Context, q *store.Queries, start, end time.Time, w *WatchDay) error {
	stock, err := q.WatchStockRun(ctx, store.WatchStockRunParams{FromAt: start.UTC(), ToAt: end.UTC()})
	switch {
	case err == nil:
		w.StockOK = &stock
	case !errors.Is(err, pgx.ErrNoRows):
		return fmt.Errorf("đọc đối chiếu tồn của ngày: %w", err)
	}
	cod, err := q.WatchCodRun(ctx, store.WatchCodRunParams{FromAt: start.UTC(), ToAt: end.UTC()})
	switch {
	case err == nil:
		w.CodOK = &cod
	case !errors.Is(err, pgx.ErrNoRows):
		return fmt.Errorf("đọc đối chiếu COD của ngày: %w", err)
	}
	return nil
}

func pgBool(b *bool) pgtype.Bool { return pgtype.Bool{Bool: b != nil && *b, Valid: b != nil} }

func upsertParams(tenantID uuid.UUID, start, now time.Time, w WatchDay) store.UpsertWatchDayParams {
	p95 := pgtype.Int4{}
	if w.InboxP95Ms != nil {
		p95 = pgtype.Int4{Int32: int32(*w.InboxP95Ms), Valid: true} //nolint:gosec // p95 ≤ 5000 ms
	}
	return store.UpsertWatchDayParams{
		TenantID: tenantID, Day: pgtype.Date{Time: time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, time.UTC), Valid: true},
		ComputedAt: now.UTC(), StockOk: pgBool(w.StockOK), CodOk: pgBool(w.CodOK),
		InDoubtOver24h: int32(w.InDoubtOver24h), DeadOpen: int32(w.DeadOpen), UrgentAlerts: int32(w.UrgentAlerts), //nolint:gosec // số đếm
		InboxP95Ms: p95, MsgMissing: int32(w.MsgMissing), UnmatchedCarrierEvents: int32(w.UnmatchedCarrierEvents), //nolint:gosec // số đếm
		LegacyReturns: int32(w.LegacyReturns), AdjustmentsSinceOpening: int32(w.AdjustmentsSinceOpening), //nolint:gosec // số đếm
		Orders: int32(w.Orders), Green: w.Green, //nolint:gosec // số đếm
	}
}

// GetWatch trả tình trạng theo dõi tại now. Chưa có lượt live hoàn tất: RunID nil, Days rỗng (không nil), ExitReady false.
func GetWatch(ctx context.Context, tx pgx.Tx, now time.Time) (Watch, error) {
	q := store.New(tx)
	run, ok, err := liveRunForWatch(ctx, q)
	if err != nil || !ok {
		return Watch{Days: []WatchDay{}}, err
	}
	return assembleWatch(ctx, q, run, now)
}

func assembleWatch(ctx context.Context, q *store.Queries, run watchRun, now time.Time) (Watch, error) {
	rows, err := q.ListWatchDays(ctx)
	if err != nil {
		return Watch{}, fmt.Errorf("đọc các ngày theo dõi: %w", err)
	}
	w := Watch{RunID: &run.ID, Days: make([]WatchDay, 0, len(rows)), DaysSinceOpen: daysSinceOpen(run.Opened, now), ClosedAt: run.ClosedAt}
	greens := make(map[int]bool, len(rows))
	for _, r := range rows {
		d := WatchDay{
			Day: r.Day.Time.Format(dayLayout), InDoubtOver24h: int(r.InDoubtOver24h), DeadOpen: int(r.DeadOpen),
			UrgentAlerts: int(r.UrgentAlerts), MsgMissing: int(r.MsgMissing), UnmatchedCarrierEvents: int(r.UnmatchedCarrierEvents),
			LegacyReturns: int(r.LegacyReturns), AdjustmentsSinceOpening: int(r.AdjustmentsSinceOpening), Orders: int(r.Orders), Green: r.Green,
		}
		if r.StockOk.Valid {
			d.StockOK = &r.StockOk.Bool
		}
		if r.CodOk.Valid {
			d.CodOK = &r.CodOk.Bool
		}
		if r.InboxP95Ms.Valid {
			v := int(r.InboxP95Ms.Int32)
			d.InboxP95Ms = &v
		}
		w.Days = append(w.Days, d)
		greens[watchIndex(run.Opened, r.Day.Time)] = r.Green
	}
	w.ConsecutiveGreen, w.ExitReady = WatchStatus(w.DaysSinceOpen, greens)
	return w, nil
}

// CloseWatch kết thúc theo dõi sát: chỉ người quyết của lượt live (ErrNotDecider, kiểm trước); lượt đã đóng theo dõi →
// ErrRunClosed; chưa đủ tiêu chí → ErrExitNotMet; chưa mở bán → ErrRunNotFound. Khóa dòng launch_runs trước khi kiểm
// (hai lần đóng cùng lúc: một thành công, một ErrRunClosed).
func CloseWatch(ctx context.Context, tx pgx.Tx, actor uuid.UUID, now time.Time) (Watch, error) {
	q := store.New(tx)
	locked, err := q.LockLiveRunForWatch(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return Watch{}, ErrRunNotFound
	}
	if err != nil {
		return Watch{}, fmt.Errorf("khóa lượt mở bán thật: %w", err)
	}
	run := watchRun{ID: locked.ID, Decider: locked.DeciderUserID, Opened: locked.PointOfNoReturnAt.Time, ClosedAt: optTime(locked.WatchClosedAt)}
	switch {
	case run.Decider != actor:
		return Watch{}, ErrNotDecider
	case run.ClosedAt != nil:
		return Watch{}, ErrRunClosed
	}
	w, err := assembleWatch(ctx, q, run, now)
	if err != nil {
		return Watch{}, err
	}
	if !w.ExitReady {
		return Watch{}, ErrExitNotMet
	}
	n, err := q.CloseWatchRun(ctx, store.CloseWatchRunParams{Now: tsz(now), By: pgUUID(actor), ID: run.ID})
	if err != nil {
		return Watch{}, fmt.Errorf("đóng theo dõi sát: %w", err)
	}
	if n != 1 {
		return Watch{}, ErrRunClosed
	}
	t := now.UTC().Truncate(time.Microsecond)
	w.ClosedAt = &t
	return w, nil
}

// --- việc theo lịch và cảnh báo ---

// WatchKind là loại việc tính số liệu theo dõi: chính sách mặc định, để lỗi mãi đi tới dead và bắn cảnh báo dead: của M0.
func WatchKind() queue.Kind { return queue.Kind{Name: WatchKindName, Policy: queue.DefaultPolicy} }

func watchAlertKind() queue.Kind {
	return commands.CommandKind(WatchAlertKindName, 0, watchAlertTimeout)
}

func watchSchedules() []schedules.Schedule {
	return []schedules.Schedule{{Name: WatchKindName, Every: WatchEvery, PerTenant: true, Kind: WatchKind()}}
}

// WatchHandler tính các ngày theo dõi đến hạn (việc reporting.watch_day). Chỉ chạy khi shop có lượt live hoàn tất và
// chưa đóng theo dõi; ngày đã có dòng thì không tính lại.
type WatchHandler struct {
	deps WatchDeps
	now  func() time.Time
}

// NewWatchHandler dựng việc; đồng hồ là d.Now (nil: time.Now).
func NewWatchHandler(d Deps) *WatchHandler {
	now := d.Now
	if now == nil {
		now = time.Now
	}
	return &WatchHandler{deps: WatchDeps{DB: d.DB, Queue: d.Queue}, now: now}
}

// Kind là WatchKind.
func (*WatchHandler) Kind() queue.Kind { return WatchKind() }

// Handle tính tối đa WatchMaxCatchUp ngày đến hạn trong tx của việc (WithTenant); kết quả chỉ có các ngày đã ghi.
func (h *WatchHandler) Handle(ctx context.Context, j queue.Job, tx pgx.Tx) (json.RawMessage, error) {
	if j.TenantID == nil {
		return nil, fmt.Errorf("việc %s: thiếu tenant: %w", j.ID, queue.ErrPermanent)
	}
	out := struct {
		Days []string `json:"days"`
	}{Days: []string{}}
	q := store.New(tx)
	run, ok, err := liveRunForWatch(ctx, q)
	if err != nil {
		return nil, err
	}
	if ok && run.ClosedAt == nil {
		rows, err := q.ListWatchDays(ctx)
		if err != nil {
			return nil, fmt.Errorf("đọc các ngày theo dõi: %w", err)
		}
		have := make(map[string]bool, len(rows))
		for _, r := range rows {
			have[r.Day.Time.Format(dayLayout)] = true
		}
		now := h.now()
		for _, day := range WatchDaysDue(run.Opened, now, have, WatchMaxCatchUp) {
			if _, err := RecordWatchDay(ctx, tx, h.deps, *j.TenantID, day, now); err != nil {
				return nil, fmt.Errorf("tính ngày theo dõi %s: %w", day, err)
			}
			out.Days = append(out.Days, day)
		}
	}
	res, err := json.Marshal(out)
	if err != nil {
		return nil, fmt.Errorf("mã hóa kết quả theo dõi: %w", err)
	}
	return res, nil
}

// WatchAlertPayload là nội dung lệnh cảnh báo: chỉ ngày, cờ xanh, mã tiêu chí trượt và số đếm.
type WatchAlertPayload struct {
	Day            string   `json:"day"`
	Green          bool     `json:"green"`
	Failed         []string `json:"failed"`
	InDoubtOver24h int      `json:"inDoubtOver24h"`
	DeadOpen       int      `json:"deadOpen"`
	UrgentAlerts   int      `json:"urgentAlerts"`
	MsgMissing     int      `json:"msgMissing"`
	Orders         int      `json:"orders"`
}

func alertPayloadOf(w WatchDay) WatchAlertPayload {
	p := WatchAlertPayload{
		Day: w.Day, Green: w.Green, Failed: []string{}, InDoubtOver24h: w.InDoubtOver24h, DeadOpen: w.DeadOpen,
		UrgentAlerts: w.UrgentAlerts, MsgMissing: w.MsgMissing, Orders: w.Orders,
	}
	if w.StockOK == nil || !*w.StockOK {
		p.Failed = append(p.Failed, "stock_ok")
	}
	if w.CodOK == nil || !*w.CodOK {
		p.Failed = append(p.Failed, "cod_ok")
	}
	if w.InDoubtOver24h > 0 {
		p.Failed = append(p.Failed, "in_doubt")
	}
	return p
}

// WatchAlertText là văn bản cảnh báo: chỉ nhãn tiêu chí và số đếm, không dữ liệu khách.
func WatchAlertText(p WatchAlertPayload) string {
	status := "XANH"
	if !p.Green {
		names := map[string]string{"stock_ok": "đối chiếu tồn", "cod_ok": "đối chiếu COD", "in_doubt": "việc in_doubt quá 24 giờ"}
		labels := make([]string, 0, len(p.Failed))
		for _, f := range p.Failed {
			labels = append(labels, names[f])
		}
		status = "ĐỎ, trượt: " + strings.Join(slices.DeleteFunc(labels, func(s string) bool { return s == "" }), ", ")
	}
	return fmt.Sprintf("Theo dõi sát ngày %s: %s. Việc in_doubt quá 24 giờ %d, việc dead %d, cảnh báo gấp %d, tin thiếu %d, đơn %d.",
		p.Day, status, p.InDoubtOver24h, p.DeadOpen, p.UrgentAlerts, p.MsgMissing, p.Orders)
}

type watchAlert struct{ n observability.Alerter }

func (watchAlert) Kind() queue.Kind       { return watchAlertKind() }
func (watchAlert) AutoRetryNotSent() bool { return true }

// Execute gửi cảnh báo thường key "watch:<ngày>"; payload hỏng → rejected bad_payload.
func (a watchAlert) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	var p WatchAlertPayload
	if json.Unmarshal(j.Payload, &p) != nil || p.Day == "" {
		return commands.Outcome{Status: commands.StatusRejected, Reason: "bad_payload"}, nil
	}
	return alertjobs.Notify(ctx, a.n, nil, "watch:"+p.Day, observability.SeverityNormal, WatchAlertText(p)), nil
}

// NewWatchAlertCommand trả lệnh WatchAlertKindName gửi qua n. cmd/crm đăng ký cùng các lệnh cảnh báo khác (dùng chung
// Alerter của worker).
func NewWatchAlertCommand(n observability.Alerter) commands.Handler { //nolint:ireturn // Runner nhận Handler
	return watchAlert{n: n}
}
