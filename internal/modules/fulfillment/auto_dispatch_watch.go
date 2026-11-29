package fulfillment

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/schedules"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Canh chừng việc nền tự gửi (đề xuất tự gửi 29/11/2026 bản 2 mục 6 "Khi có sự cố"; Task 584 = Task E):
//
//   - Cầu dao theo hãng: BreakerThreshold lỗi LIÊN TIẾP của hãng mà việc nền thấy (báo phí quá hạn, 5xx, 429, khóa sai;
//     hãng chắc chưa nhận vận đơn; không rõ đã tạo) → dừng hãng đó BreakerOpenFor: không báo phí, không Ship, không gửi
//     lại; đơn đứng chờ (chưa chấm hay vẫn trong lô). Hết lúc dừng → nửa mở: đúng một lượt được thử một đơn; một lần
//     hãng trả lời được → đóng. Mở (từ đóng) và đóng lại (sau khi đã mở) mỗi lần một cảnh báo Telegram.
//   - Nút tắt theo hãng, theo kênh (khóa có trong cài đặt mà false): đơn đứng chờ như cầu dao mở, bật lại đi tiếp.
//   - Đơn lỗi lạ lặp lại: autoDispatchSeparateAfter lần lỗi không phải lỗi nghiệp vụ trên cùng đơn → tách sang "Cần
//     duyệt" (reason auto_failed), không nằm lại trong lô bị đếm lỗi mỗi lượt.
//   - Đơn rơi: chờ lô quá 60 phút kể từ lô đầu tiên lẽ ra đã nhận nó, hay đã gửi hãng quá 60 phút chưa có mã; cộng số
//     đơn vừa tách → một cảnh báo mỗi giờ.
//   - Tỷ lệ "Cần duyệt" > 40% số lần chấm trong 2 giờ (từ 10 lần chấm) → một cảnh báo mỗi 2 giờ (luật, ngưỡng có thể sai).
//   - Đối soát 07:00 (lịch riêng, chạy cả khi tự gửi tắt): đơn gửi thật trong 24 giờ tới 07:00 ↔ mã vận đơn ↔ trạng
//     thái hãng đã đồng bộ → một cảnh báo mỗi ngày.
//
// Văn bản cảnh báo chỉ có số đếm, tên hãng, mã lỗi. Lệnh cảnh báo ghi trong transaction (outbox), gửi ở lệnh
// AutoDispatchAlertKind do cmd/crm nối cùng Alerter của worker.

const (
	// BreakerThreshold là số lỗi liên tiếp của một hãng làm cầu dao mở.
	BreakerThreshold = 3
	// BreakerOpenFor là thời gian dừng hãng mỗi lần cầu dao mở (hay mở lại sau khi thử lỗi).
	BreakerOpenFor = 10 * time.Minute
	// breakerProbeTimeout: lượt thử chưa có kết quả quá thời gian này thì lượt khác được thử.
	breakerProbeTimeout = 10 * time.Minute

	// BreakerEventOpened là loại cảnh báo khi cầu dao mở (từ đóng).
	BreakerEventOpened = "breaker_open"
	// BreakerEventRecovered là loại cảnh báo khi cầu dao đóng lại sau khi đã mở.
	BreakerEventRecovered = "breaker_closed"
	// AutoDispatchAlertDropped là loại cảnh báo đơn rơi.
	AutoDispatchAlertDropped = "dropped"
	// AutoDispatchAlertReviewRate là loại cảnh báo tỷ lệ Cần duyệt bất thường.
	AutoDispatchAlertReviewRate = "review_rate"
	// AutoDispatchAlertReconcile là loại cảnh báo đối soát 07:00.
	AutoDispatchAlertReconcile = "reconcile"

	// AutoDispatchAlertKindName là loại lệnh gửi cảnh báo tự gửi.
	AutoDispatchAlertKindName = "fulfillment.auto_dispatch_alert"
	// AutoDispatchReconcileScheduleName là tên lịch đối soát 07:00 (và loại lệnh của nó).
	AutoDispatchReconcileScheduleName = "fulfillment.auto_dispatch_reconcile"

	autoDispatchSeparateAfter = 3
	autoDispatchDroppedAfter  = 60 * time.Minute
	autoDispatchDroppedLimit  = 200
	reviewRateWindowMinutes   = 120
	reviewRateMinTotal        = 10
	reviewRatePercent         = 40
	reconcileHour             = 7
	reconcileStaleAfter       = 12 * time.Hour
	reconcileEvery            = time.Hour
	reconcileTimeout          = 30 * time.Second
	autoDispatchAlertTimeout  = 10 * time.Second
	alertKeyPrefix            = "auto-dispatch:"
	codeInDoubt               = "in_doubt"
	codeCarrierNotSent        = "carrier_not_sent"
)

// Mã lý do mới của trạng thái tự gửi (AutoDispatchRecord.Reason).
const (
	// AutoDispatchReasonAutoFailed: lỗi lạ lặp lại autoDispatchSeparateAfter lần, đơn đã tách sang Cần duyệt.
	AutoDispatchReasonAutoFailed = "auto_failed"
	// AutoDispatchReasonInDoubt: vận đơn đã gửi đang "không rõ hãng đã tạo chưa" (đã đếm vào cầu dao; đơn vẫn sent).
	AutoDispatchReasonInDoubt = codeInDoubt
)

// BreakerState là cầu dao của một hãng. Failures: số lỗi liên tiếp; OpenUntil: hết lúc dừng (nil: chưa mở);
// OpenedAt: lúc mở đầu tiên của đợt lỗi; ProbeAt: lúc một lượt nhận thử khi nửa mở; LastFailure: mã lỗi cuối.
type BreakerState struct {
	CarrierKey                   string
	Failures                     int
	OpenedAt, OpenUntil, ProbeAt *time.Time
	LastFailure                  string
}

// BreakerAllows cho biết lúc now việc nền có được gọi hãng của b không: đóng (< BreakerThreshold lỗi) → được; đang mở
// → không; nửa mở (hết lúc dừng) → được nếu chưa ai thử hay lượt thử trước đã quá hạn, probe = true (bên gọi phải nhận
// lượt thử trước khi gọi).
func BreakerAllows(b BreakerState, now time.Time) (allow, probe bool) {
	switch {
	case b.Failures < BreakerThreshold:
		return true, false
	case b.OpenUntil != nil && now.Before(*b.OpenUntil):
		return false, false
	case b.ProbeAt != nil && now.Before(b.ProbeAt.Add(breakerProbeTimeout)):
		return false, false
	}
	return true, true
}

// BreakerOnFailure trả cầu dao sau một lỗi (mã code) lúc now: đủ BreakerThreshold lỗi → mở tới now + BreakerOpenFor
// (đang mở hay nửa mở: mở tiếp, giữ OpenedAt); event = BreakerEventOpened chỉ khi vừa mở từ đóng.
func BreakerOnFailure(b BreakerState, code string, now time.Time) (BreakerState, string) {
	n := b
	n.Failures++
	n.LastFailure, n.ProbeAt = code, nil
	if n.Failures < BreakerThreshold {
		return n, ""
	}
	until := now.Add(BreakerOpenFor)
	n.OpenUntil = &until
	if b.Failures < BreakerThreshold || b.OpenedAt == nil {
		opened := now
		n.OpenedAt = &opened
		return n, BreakerEventOpened
	}
	return n, ""
}

// BreakerOnSuccess trả cầu dao sau một lần hãng trả lời được: đóng, về 0; event = BreakerEventRecovered khi trước đó đã
// mở.
func BreakerOnSuccess(b BreakerState) (BreakerState, string) {
	ev := ""
	if b.Failures >= BreakerThreshold {
		ev = BreakerEventRecovered
	}
	return BreakerState{CarrierKey: b.CarrierKey}, ev
}

// NextBatchAfter trả lúc lô đầu tiên chạy sau t mà nhận đơn vào hàng lúc t (BatchBound đổi sang mốc > t), tìm trong 8
// ngày; ok = false: cài đặt không có lô nào.
func NextBatchAfter(s AutoDispatchSettings, t time.Time) (time.Time, bool) {
	every := s.BatchEveryMinutes
	if every <= 0 || s.WorkEndMinute <= s.WorkStartMinute {
		return time.Time{}, false
	}
	l := t.In(vietnamZone())
	day := time.Date(l.Year(), l.Month(), l.Day(), 0, 0, 0, 0, l.Location())
	for range 9 {
		for slot := s.WorkStartMinute; slot < s.WorkEndMinute; slot += every {
			run := day.Add(time.Duration(slot) * time.Minute)
			if !run.After(t) {
				continue
			}
			if b, ok := BatchBound(s, run); ok && b.After(t) {
				return run.UTC(), true
			}
		}
		day = day.AddDate(0, 0, 1)
	}
	return time.Time{}, false
}

// AutoDispatchReconcile là kết quả đối soát một ngày (Day: ngày Việt Nam yyyy-mm-dd): đơn gửi thật trong 24 giờ tới
// 07:00 và số theo nhóm (mỗi đơn một nhóm).
type AutoDispatchReconcile struct {
	Day        string `json:"day"`
	Sent       int    `json:"sent"`
	Matched    int    `json:"matched"`
	NoTracking int    `json:"noTracking"`
	Cancelled  int    `json:"cancelled"`
	Replaced   int    `json:"replaced"`
	NotSynced  int    `json:"notSynced"`
}

// AutoDispatchAlert là payload của lệnh cảnh báo tự gửi: Key (chống lặp của Alerter, cũng là DedupeKey của lệnh), loại
// và số đếm (không mã đơn, không dữ liệu cá nhân).
type AutoDispatchAlert struct {
	Key        string                 `json:"key"`
	Kind       string                 `json:"kind"`
	Carrier    string                 `json:"carrier,omitempty"`
	Code       string                 `json:"code,omitempty"`
	Queued     int                    `json:"queued,omitempty"`
	NoTracking int                    `json:"noTracking,omitempty"`
	Separated  int                    `json:"separated,omitempty"`
	Review     int                    `json:"review,omitempty"`
	Total      int                    `json:"total,omitempty"`
	Reconcile  *AutoDispatchReconcile `json:"reconcile,omitempty"`
}

func carrierName(key string) string {
	if key == "viettelpost" {
		return "Viettel Post"
	}
	return key
}

// AutoDispatchAlertText là văn bản tiếng Việt của cảnh báo a; không có gì để báo (số 0, loại lạ) → "".
func AutoDispatchAlertText(a AutoDispatchAlert) string {
	switch a.Kind {
	case BreakerEventOpened:
		return fmt.Sprintf("Tự gửi hãng: %s lỗi %d lần liền (mã %s) — dừng tự gửi hãng này %d phút, đơn vẫn chờ trong "+
			"lô; hệ thống tự thử lại 1 đơn. Lỗi kéo dài: tắt hãng trong Tự gửi hãng và gửi tay.",
			carrierName(a.Carrier), BreakerThreshold, a.Code, int(BreakerOpenFor/time.Minute))
	case BreakerEventRecovered:
		return fmt.Sprintf("Tự gửi hãng: %s đã hoạt động lại, đơn chờ đi tiếp.", carrierName(a.Carrier))
	case AutoDispatchAlertDropped:
		return droppedText(a)
	case AutoDispatchAlertReviewRate:
		if a.Total <= 0 {
			return ""
		}
		return fmt.Sprintf("Tự gửi hãng: %d/%d đơn (%d%%) bị giữ lại Cần duyệt trong 2 giờ qua — bất thường, có thể luật "+
			"hay ngưỡng sai: xem Cần duyệt và Cài đặt tự gửi.", a.Review, a.Total, (a.Review*100+a.Total/2)/a.Total)
	case AutoDispatchAlertReconcile:
		return reconcileText(a.Reconcile)
	}
	return ""
}

func droppedText(a AutoDispatchAlert) string {
	parts := []string{}
	if a.Queued > 0 {
		parts = append(parts, fmt.Sprintf("%d đơn chờ lô quá 60 phút chưa gửi", a.Queued))
	}
	if a.NoTracking > 0 {
		parts = append(parts, fmt.Sprintf("%d đơn đã gửi hãng quá 60 phút chưa có mã vận đơn", a.NoTracking))
	}
	if a.Separated > 0 {
		parts = append(parts, fmt.Sprintf("%d đơn lỗi lặp lại đã tách sang Cần duyệt", a.Separated))
	}
	if len(parts) == 0 {
		return ""
	}
	return "Tự gửi hãng — đơn rơi: " + strings.Join(parts, "; ") + ". Xem màn Tự gửi hãng, gửi tay nếu cần."
}

func reconcileText(r *AutoDispatchReconcile) string {
	if r == nil || r.Sent <= 0 {
		return ""
	}
	day := r.Day
	if t, err := time.Parse(time.DateOnly, r.Day); err == nil {
		day = t.Format("02/01")
	}
	head := fmt.Sprintf("Tự gửi hãng — đối soát 07:00 ngày %s: %d đơn tự gửi trong 24 giờ qua", day, r.Sent)
	if r.Matched == r.Sent {
		return head + ", khớp hết."
	}
	parts := []string{fmt.Sprintf("khớp %d", r.Matched)}
	for _, p := range []struct {
		n    int
		text string
	}{
		{r.NoTracking, "chưa có mã vận đơn"},
		{r.Cancelled, "vận đơn đã hủy"},
		{r.Replaced, "đơn không còn mang vận đơn tự gửi (hủy đơn, gửi tay lại)"},
		{r.NotSynced, "hãng chưa cập nhật 12 giờ"},
	} {
		if p.n > 0 {
			parts = append(parts, fmt.Sprintf("%s %d", p.text, p.n))
		}
	}
	return head + ": " + strings.Join(parts, ", ") + ". Xem từng đơn ở Vận chuyển."
}

// AutoDispatchAlertKind là Kind của lệnh cảnh báo tự gửi: không hết hạn, mỗi lần gửi tối đa 10 s.
func AutoDispatchAlertKind() queue.Kind {
	return commands.CommandKind(AutoDispatchAlertKindName, 0, autoDispatchAlertTimeout)
}

// enqueueAutoDispatchAlert ghi lệnh cảnh báo a (DedupeKey = a.Key: một lệnh mỗi key) trong tx của bên gọi.
func (s *Service) enqueueAutoDispatchAlert(ctx context.Context, tx pgx.Tx, tenant uuid.UUID, a AutoDispatchAlert) error {
	if _, _, err := s.queue().Enqueue(ctx, tx, AutoDispatchAlertKind(), queue.NewJob{
		TenantID: &tenant, Payload: a, DedupeKey: a.Key,
	}); err != nil {
		return fmt.Errorf("ghi lệnh cảnh báo tự gửi: %w", err)
	}
	return nil
}

func alertKey(kind string, tenant uuid.UUID, parts ...string) string {
	return alertKeyPrefix + kind + ":" + tenant.String() + ":" + strings.Join(parts, ":")
}

// NewAutoDispatchAlertCommand trả lệnh AutoDispatchAlertKind: Notify(key của payload, normal, AutoDispatchAlertText);
// văn bản rỗng → done không gửi; payload hỏng, thiếu key hay tenant → rejected bad_payload; n nil → rejected
// alerter_missing; Notify lỗi → log một lần ở đây (logger nil: không log), not_sent và tự gửi lại. cmd/crm đăng ký cùng
// các lệnh cảnh báo khác (dùng chung Alerter).
func NewAutoDispatchAlertCommand(n Notifier, logger *slog.Logger) commands.Handler { //nolint:ireturn // Runner nhận Handler
	return autoDispatchAlertCommand{n: n, log: logger}
}

type autoDispatchAlertCommand struct {
	n   Notifier
	log *slog.Logger
}

func (autoDispatchAlertCommand) Kind() queue.Kind       { return AutoDispatchAlertKind() }
func (autoDispatchAlertCommand) AutoRetryNotSent() bool { return true }

func (c autoDispatchAlertCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	var p AutoDispatchAlert
	switch {
	case json.Unmarshal(j.Payload, &p) != nil || p.Key == "" || j.TenantID == nil:
		return rejected(reasonBadPayload), nil
	case c.n == nil:
		return rejected(reasonAlerter), nil
	}
	text := AutoDispatchAlertText(p)
	if text == "" {
		return commands.Outcome{Status: commands.StatusDone}, nil
	}
	return notifyNormal(ctx, c.n, c.log, p.Key, text, "gửi cảnh báo tự gửi hãng lỗi", slog.String("kind", p.Kind)), nil
}

// ReadAutoDispatchBreakers đọc mọi cầu dao của tenant (tx tenant của bên gọi), theo hãng.
func ReadAutoDispatchBreakers(ctx context.Context, tx pgx.Tx) ([]BreakerState, error) {
	rows, err := store.New(tx).ListAutoDispatchBreakers(ctx)
	if err != nil {
		return nil, fmt.Errorf("đọc cầu dao tự gửi: %w", err)
	}
	out := make([]BreakerState, 0, len(rows))
	for _, r := range rows {
		out = append(out, breakerOf(r.CarrierKey, r.Failures, r.OpenedAt, r.OpenUntil, r.ProbeAt, r.LastFailure))
	}
	return out, nil
}

func breakerOf(key string, failures int32, opened, until, probe pgtype.Timestamptz, last pgtype.Text) BreakerState {
	return BreakerState{
		CarrierKey: key, Failures: int(failures), OpenedAt: tsPtr(opened), OpenUntil: tsPtr(until), ProbeAt: tsPtr(probe),
		LastFailure: last.String,
	}
}

func optTS(t *time.Time) pgtype.Timestamptz {
	if t == nil {
		return pgtype.Timestamptz{}
	}
	return at(*t)
}

// pausedKey: khóa k có trong cài đặt mà đang tắt (nút tắt theo hãng/kênh: đơn đứng chờ). Không có khóa → không phải
// tắt tạm (bộ chấm LOẠI như cũ).
func pausedKey(m map[string]bool, k string) bool {
	v, ok := m[k]
	return ok && !v
}

// anyPaused: có hãng hay kênh đang tắt tạm.
func (r *adRun) anyPaused() bool {
	for _, m := range []map[string]bool{r.set.Carriers, r.set.Channels} {
		for k := range m {
			if pausedKey(m, k) {
				return true
			}
		}
	}
	return false
}

// paused: đơn của hãng carrier, kênh channel đang tắt tạm.
func (r *adRun) paused(carrier, channel string) bool {
	return pausedKey(r.set.Carriers, carrier) || pausedKey(r.set.Channels, channel)
}

// gate cho biết lượt có được gọi hãng carrier không (theo cầu dao đã đọc); nửa mở → nhận lượt thử (transaction riêng),
// không nhận được → không.
func (r *adRun) gate(ctx context.Context, carrier string) (bool, error) {
	allow, probe := BreakerAllows(r.breakers[carrier], r.now)
	if !allow || !probe {
		return allow, nil
	}
	var n int64
	if err := r.tx(ctx, func(tx pgx.Tx) (err error) {
		n, err = store.New(tx).ClaimAutoDispatchProbe(ctx, store.ClaimAutoDispatchProbeParams{
			Now: r.now, CarrierKey: carrier, Threshold: BreakerThreshold, ProbeStaleBefore: r.now.Add(-breakerProbeTimeout),
		})
		if err != nil {
			return fmt.Errorf("nhận lượt thử cầu dao: %w", err)
		}
		return nil
	}); err != nil {
		return false, err
	}
	if n == 0 {
		return false, nil
	}
	b := r.breakers[carrier]
	claimed := r.now
	b.ProbeAt = &claimed
	r.breakers[carrier] = b
	return true, nil
}

// signal ghi một tín hiệu của hãng carrier (failure rỗng: hãng trả lời được; khác: mã lỗi) vào cầu dao dưới khóa dòng,
// trong tx của bên gọi (sau ord.orders, auto_dispatch_orders; trước carrier_accounts), và ghi cảnh báo khi cầu dao vừa
// mở hay đóng lại. Trả trạng thái mới: bên gọi chỉ cập nhật r.breakers sau khi tx commit. Thành công khi cầu dao đã
// đọc đang 0 lỗi → không ghi (ok = false).
func (r *adRun) signal(ctx context.Context, tx pgx.Tx, carrier, failure string) (BreakerState, bool, error) {
	if carrier == "" || (failure == "" && r.breakers[carrier].Failures == 0) {
		return BreakerState{}, false, nil
	}
	q := store.New(tx)
	if err := q.EnsureAutoDispatchBreaker(ctx, store.EnsureAutoDispatchBreakerParams{TenantID: r.tenant, CarrierKey: carrier}); err != nil {
		return BreakerState{}, false, fmt.Errorf("tạo cầu dao tự gửi: %w", err)
	}
	row, err := q.LockAutoDispatchBreaker(ctx, carrier)
	if err != nil {
		return BreakerState{}, false, fmt.Errorf("khóa cầu dao tự gửi: %w", err)
	}
	cur := breakerOf(row.CarrierKey, row.Failures, row.OpenedAt, row.OpenUntil, row.ProbeAt, row.LastFailure)
	next, ev := BreakerOnSuccess(cur)
	if failure != "" {
		next, ev = BreakerOnFailure(cur, failure, r.now)
	}
	if err := q.UpdateAutoDispatchBreaker(ctx, store.UpdateAutoDispatchBreakerParams{
		CarrierKey: carrier, Failures: int32(min(next.Failures, 1<<30)), //nolint:gosec // đã chặn ≤ 1<<30
		OpenedAt:  optTS(next.OpenedAt),
		OpenUntil: optTS(next.OpenUntil), ProbeAt: optTS(next.ProbeAt), LastFailure: optText(next.LastFailure),
	}); err != nil {
		return BreakerState{}, false, fmt.Errorf("ghi cầu dao tự gửi: %w", err)
	}
	if ev != "" {
		opened := cur.OpenedAt
		if ev == BreakerEventOpened {
			opened = next.OpenedAt
		}
		stamp := ""
		if opened != nil {
			stamp = opened.UTC().Format(time.RFC3339)
		}
		if err := r.s.enqueueAutoDispatchAlert(ctx, tx, r.tenant, AutoDispatchAlert{
			Key: alertKey(ev, r.tenant, carrier, stamp), Kind: ev, Carrier: carrier, Code: next.LastFailure,
		}); err != nil {
			return BreakerState{}, false, err
		}
	}
	return next, true, nil
}

// signalTx ghi tín hiệu của hãng trong transaction riêng (bước chấm: báo phí đã gọi ngoài transaction).
func (r *adRun) signalTx(ctx context.Context, carrier, failure string) error {
	var (
		next  BreakerState
		wrote bool
	)
	if err := r.tx(ctx, func(tx pgx.Tx) (err error) {
		next, wrote, err = r.signal(ctx, tx, carrier, failure)
		return err
	}); err != nil {
		return err
	}
	if wrote {
		r.breakers[carrier] = next
	}
	return nil
}

// quoteFailure: mã báo phí là lỗi của hãng (quá hạn, 5xx, 429, khóa sai) → mã đó; hãng đã trả lời (có phí, từ chối
// tuyến) → ""; không gọi hãng (địa chỉ chưa khớp) → neutral.
func quoteFailure(code string) (failure string, neutral bool) {
	switch code {
	case QuoteErrTimeout, QuoteErrRateLimited, QuoteErrAuth:
		return code, false
	case QuoteErrAddressUnmapped:
		return "", true
	}
	return "", false
}

// fail đếm một lỗi lạ của đơn ở bước stage (evaluate, recheck, send) dưới khóa đơn và dòng trạng thái; đủ
// autoDispatchSeparateAfter lần thì tách đơn sang Cần duyệt (auto_failed, giữ mốc và vận đơn đã có), ghi nhật ký.
// Đơn đã ở trạng thái cuối (review, shadow_sent, done) hay lượt đã hết hạn → không đếm.
func (r *adRun) fail(ctx context.Context, stage string, sellerID, orderID uuid.UUID) {
	r.sum.Failed++
	if ctx.Err() != nil {
		return
	}
	separated := false
	if err := r.tx(ctx, func(tx pgx.Tx) error {
		separated = false
		q := store.New(tx)
		snap, ok, err := lockOrder(ctx, tx, sellerID, orderID)
		if err != nil || !ok {
			return err
		}
		cur, exists, err := lockState(ctx, q, orderID)
		if err != nil {
			return err
		}
		if exists && cur.State != AutoDispatchExcluded && cur.State != AutoDispatchQueued && cur.State != AutoDispatchSent {
			return nil
		}
		n, err := q.BumpAutoDispatchFailure(ctx, store.BumpAutoDispatchFailureParams{
			TenantID: r.tenant, OrderID: orderID, SellerID: sellerID, LastStage: stage, FailedAt: r.now,
		})
		if err != nil {
			return fmt.Errorf("đếm lỗi tự gửi của đơn: %w", err)
		}
		if n < autoDispatchSeparateAfter {
			return nil
		}
		st := adState{
			OrderID: orderID, SellerID: sellerID, State: AutoDispatchReview, Reason: AutoDispatchReasonAutoFailed,
			DecidedVersion: snap.Version,
		}
		if exists {
			st.DecidedVersion, st.QueuedAt, st.BatchAt, st.SentAt = cur.DecidedVersion, cur.QueuedAt, cur.BatchAt, cur.SentAt
			st.ShipmentID, st.Resent = uuid.UUID(cur.ShipmentID.Bytes), cur.Resent
		}
		if st.DecisionID, err = r.log(ctx, q, adEntry{
			orderID: orderID, sellerID: sellerID, stage: stage, outcome: OutcomeReview, orderVersion: snap.Version,
			batchAt: st.BatchAt, shipmentID: st.ShipmentID,
		}); err != nil {
			return err
		}
		separated = true
		return r.upsert(ctx, q, st)
	}); err == nil && separated {
		r.sum.Separated++
	}
}

// sentStep chạy fn trong một transaction, dưới khóa đơn rồi dòng trạng thái tự gửi đang sent với đúng vận đơn shipID
// (đơn không còn, dòng đã đổi hay skip(cur) → lượt khác đã xử lý, không làm gì). fn ghi tín hiệu cầu dao của hãng
// carrier qua sig (thứ tự khóa: sau auto_dispatch_orders); trạng thái cầu dao mới chỉ vào r.breakers sau khi commit.
func (r *adRun) sentStep(ctx context.Context, sellerID, orderID, shipID uuid.UUID, carrier string,
	skip func(store.LockAutoDispatchOrderRow) bool,
	fn func(tx pgx.Tx, q *store.Queries, snap order.Snapshot, cur store.LockAutoDispatchOrderRow, sig func(string) error) error,
) error {
	var (
		next  BreakerState
		wrote bool
	)
	if err := r.tx(ctx, func(tx pgx.Tx) error {
		wrote = false
		snap, ok, err := lockOrder(ctx, tx, sellerID, orderID)
		if err != nil || !ok {
			return err
		}
		q := store.New(tx)
		cur, exists, err := lockState(ctx, q, orderID)
		if err != nil || !exists || cur.State != AutoDispatchSent || uuid.UUID(cur.ShipmentID.Bytes) != shipID || skip(cur) {
			return err
		}
		sig := func(failure string) (err error) {
			next, wrote, err = r.signal(ctx, tx, carrier, failure)
			return err
		}
		return fn(tx, q, snap, cur, sig)
	}); err != nil {
		return err
	}
	if wrote {
		r.breakers[carrier] = next
	}
	return nil
}

// followInDoubt đếm vào cầu dao các vận đơn vừa thành "không rõ hãng đã tạo chưa" (mỗi vận đơn một lần: reason
// in_doubt, đơn vẫn sent; lệnh tạo tự tra theo mã CRM, việc "Không rõ đã gửi" cho người).
func (r *adRun) followInDoubt(ctx context.Context) error {
	var rows []store.AutoDispatchInDoubtRowsRow
	if err := r.tx(ctx, func(tx pgx.Tx) (err error) {
		rows, err = store.New(tx).AutoDispatchInDoubtRows(ctx, autoDispatchFollowLimit)
		if err != nil {
			return fmt.Errorf("đọc đơn tự gửi không rõ đã tạo: %w", err)
		}
		return nil
	}); err != nil {
		return err
	}
	for _, row := range rows {
		if err := r.inDoubtOne(ctx, row); err != nil {
			r.fail(ctx, stageSend, row.SellerID, row.OrderID)
			continue
		}
		r.sum.Followed++
	}
	return nil
}

// inDoubtOne đếm vận đơn không rõ đã tạo của row vào cầu dao (dưới khóa đơn, dòng trạng thái), đánh dấu reason in_doubt.
func (r *adRun) inDoubtOne(ctx context.Context, row store.AutoDispatchInDoubtRowsRow) error {
	shipID := uuid.UUID(row.ShipmentID.Bytes)
	counted := func(cur store.LockAutoDispatchOrderRow) bool { return cur.Reason.String == AutoDispatchReasonInDoubt }
	return r.sentStep(ctx, row.SellerID, row.OrderID, shipID, row.CarrierKey, counted, func(_ pgx.Tx, q *store.Queries,
		snap order.Snapshot, cur store.LockAutoDispatchOrderRow, sig func(string) error,
	) error {
		if err := sig(codeInDoubt); err != nil {
			return err
		}
		id, err := r.log(ctx, q, adEntry{
			orderID: row.OrderID, sellerID: row.SellerID, stage: stageSend, outcome: codeInDoubt,
			orderVersion: snap.Version, batchAt: cur.BatchAt, shipmentID: shipID,
		})
		if err != nil {
			return err
		}
		return r.upsert(ctx, q, adState{
			OrderID: row.OrderID, SellerID: row.SellerID, DecisionID: id, DecidedVersion: cur.DecidedVersion,
			State: AutoDispatchSent, Reason: AutoDispatchReasonInDoubt, QueuedAt: cur.QueuedAt, BatchAt: cur.BatchAt,
			SentAt: cur.SentAt, ShipmentID: shipID, Resent: cur.Resent,
		})
	})
}

// watch đếm đơn rơi và tỷ lệ Cần duyệt rồi ghi cảnh báo (một lệnh mỗi giờ / mỗi 2 giờ giờ Việt Nam).
func (r *adRun) watch(ctx context.Context) error {
	return r.tx(ctx, func(tx pgx.Tx) error {
		q := store.New(tx)
		a, err := r.dropped(ctx, q)
		if err != nil {
			return err
		}
		r.sum.Dropped = a.Queued + a.NoTracking // RetryTx có thể chạy lại: gán, không cộng
		vn := r.now.In(vietnamZone())
		if a.Queued+a.NoTracking+a.Separated > 0 {
			a.Key = alertKey(a.Kind, r.tenant, vn.Format("2006-01-02T15"))
			if err := r.s.enqueueAutoDispatchAlert(ctx, tx, r.tenant, a); err != nil {
				return err
			}
		}
		o, err := q.AutoDispatchEvaluateOutcomes(ctx, reviewRateWindowMinutes)
		if err != nil {
			return fmt.Errorf("đếm kết quả chấm: %w", err)
		}
		total := int(o.Review + o.Dispatch)
		if total < reviewRateMinTotal || int(o.Review)*100 <= reviewRatePercent*total {
			return nil
		}
		slot := fmt.Sprintf("%sT%02d", vn.Format(time.DateOnly), vn.Hour()/2*2)
		return r.s.enqueueAutoDispatchAlert(ctx, tx, r.tenant, AutoDispatchAlert{
			Key: alertKey(AutoDispatchAlertReviewRate, r.tenant, slot), Kind: AutoDispatchAlertReviewRate,
			Review: int(o.Review), Total: total,
		})
	})
}

// dropped đếm đơn rơi lúc r.now: chờ lô mà lô đầu tiên lẽ ra đã nhận đơn đã qua quá 60 phút (bỏ qua khi có hãng/kênh
// tắt tạm: đơn cố ý chờ), đã gửi quá 60 phút chưa có mã, đơn vừa tách trong 60 phút qua.
func (r *adRun) dropped(ctx context.Context, q *store.Queries) (AutoDispatchAlert, error) {
	a := AutoDispatchAlert{Kind: AutoDispatchAlertDropped}
	since := r.now.Add(-autoDispatchDroppedAfter)
	if !r.anyPaused() {
		rows, err := q.AutoDispatchQueuedBefore(ctx, store.AutoDispatchQueuedBeforeParams{
			Before: since, RowLimit: autoDispatchDroppedLimit,
		})
		if err != nil {
			return a, fmt.Errorf("đọc đơn chờ lô lâu: %w", err)
		}
		for _, row := range rows {
			if next, ok := NextBatchAfter(r.set, row.QueuedAt.Time); !ok || !next.Add(autoDispatchDroppedAfter).After(r.now) {
				a.Queued++
			}
		}
	}
	noTracking, err := q.CountAutoDispatchSentNoTracking(ctx, since)
	if err != nil {
		return a, fmt.Errorf("đếm đơn đã gửi chưa có mã: %w", err)
	}
	separated, err := q.CountAutoDispatchSeparated(ctx, since)
	if err != nil {
		return a, fmt.Errorf("đếm đơn đã tách: %w", err)
	}
	a.NoTracking, a.Separated = int(noTracking), int(separated)
	return a, nil
}

func autoDispatchReconcileKind() queue.Kind {
	return commands.CommandKind(AutoDispatchReconcileScheduleName, reconcileEvery, reconcileTimeout)
}

func autoDispatchReconcileSchedule() schedules.Schedule {
	return schedules.Schedule{
		Name: AutoDispatchReconcileScheduleName, Every: reconcileEvery, PerTenant: true, Kind: autoDispatchReconcileKind(),
	}
}

// NewAutoDispatchReconcileCommand tạo lệnh của lịch đối soát 07:00 dùng database, hàng đợi, đồng hồ của s.
func NewAutoDispatchReconcileCommand(s *Service) commands.Handler { //nolint:ireturn // Runner nhận Handler
	return reconcileCommand{s: s}
}

// reconcileCommand: từ 07:00 giờ Việt Nam, đếm đơn tự gửi thật trong [07:00 hôm qua, 07:00 hôm nay) theo nhóm và ghi
// một lệnh cảnh báo mỗi ngày (DedupeKey theo ngày) khi có đơn đã gửi. Chạy cả khi tự gửi tắt. Chỉ đọc database của CRM
// (không gọi hãng: trạng thái hãng là phần lịch tra bù fulfillment.poll đã đồng bộ).
type reconcileCommand struct{ s *Service }

func (reconcileCommand) Kind() queue.Kind       { return autoDispatchReconcileKind() }
func (reconcileCommand) AutoRetryNotSent() bool { return true }

// Lookup: chỉ đổi database của CRM; chạy lại không gửi gì ra ngoài.
func (reconcileCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusNotSent, nil
}

func (c reconcileCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	if j.TenantID == nil {
		return rejectBadPayload()
	}
	vn := c.s.d.Now().In(vietnamZone())
	if vn.Hour() < reconcileHour {
		return doneJSON(map[string]bool{"skipped": true}), nil
	}
	to := time.Date(vn.Year(), vn.Month(), vn.Day(), reconcileHour, 0, 0, 0, vn.Location()).UTC()
	rec := AutoDispatchReconcile{Day: vn.Format(time.DateOnly)}
	err := tenancy.WithTenant(ctx, c.s.d.DB, *j.TenantID, func(tx pgx.Tx) error {
		rec = AutoDispatchReconcile{Day: vn.Format(time.DateOnly)} // RetryTx có thể chạy lại
		rows, err := store.New(tx).AutoDispatchReconcileCounts(ctx, store.AutoDispatchReconcileCountsParams{
			StaleBefore: to.Add(-reconcileStaleAfter), FromAt: to.Add(-24 * time.Hour), ToAt: to,
		})
		if err != nil {
			return fmt.Errorf("đối soát đơn tự gửi: %w", err)
		}
		for _, row := range rows {
			n := int(row.N)
			rec.Sent += n
			switch row.Category {
			case "matched":
				rec.Matched += n
			case "no_tracking":
				rec.NoTracking += n
			case "cancelled":
				rec.Cancelled += n
			case "replaced":
				rec.Replaced += n
			case "not_synced":
				rec.NotSynced += n
			}
		}
		if rec.Sent == 0 {
			return nil
		}
		return c.s.enqueueAutoDispatchAlert(ctx, tx, *j.TenantID, AutoDispatchAlert{
			Key: alertKey(AutoDispatchAlertReconcile, *j.TenantID, rec.Day), Kind: AutoDispatchAlertReconcile, Reconcile: &rec,
		})
	}, db.TxWorker)
	if err != nil {
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonReadFailed}, nil //nolint:nilerr // chạy lại trong kỳ
	}
	return doneJSON(rec), nil
}
