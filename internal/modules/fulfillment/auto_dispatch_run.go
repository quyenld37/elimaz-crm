package fulfillment

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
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

// Việc nền tự gửi hãng (đề xuất tự gửi 29/11/2026 bản 2 mục 1, 3 "Kiểm lại", 4, 6, 7; Task 582 = Task C). Lịch theo
// tenant AutoDispatchScheduleName (60 s) chạy AutoDispatchCommand, mỗi lượt ba bước, mỗi đơn một transaction ngắn:
//
//  1. Theo dõi: đơn đã gửi (sent) — vận đơn hãng đã nhận → done; hãng từ chối, vận đơn hủy → review (lý do của
//     hãng); hãng chắc chưa nhận (create_state not_sent) → Service.Resend MỘT lần, lần hai → review.
//  2. Chấm: đơn chờ gửi của kênh bật tự gửi, đã qua thời gian giữ (HoldMinutesFor tính từ lúc tạo đơn) → dữ kiện
//     (LoadDispatchFacts, hàng giữ H1, báo phí của hãng gọi NGOÀI transaction) → EvaluateDispatch → nhật ký quyết định
//     và trạng thái: excluded, review ("Cần duyệt"), queued (chờ lô).
//  3. Lô (BatchBound, trong khung giờ làm): đơn queued vào hàng trước mốc → kiểm lại (RecheckDispatch: version đơn,
//     LOẠI, D8, H1, A4) → chạy bóng: shadow_sent; gửi thật: xác nhận đơn new rồi Service.Ship (đường gửi có sẵn, ghi
//     lệnh fulfillment.create_shipment; in_doubt do lệnh đó tra theo mã CRM, không tự gửi lại) → sent.
//
// Ghi dưới khóa: ord.orders (order.LockSnapshot, ADR-46 nhóm 7) → fulfillment.auto_dispatch_orders → (Ship)
// carrier_accounts → shipments; trạng thái và version đơn kiểm lại dưới khóa nên hai lượt chạy cùng lúc không gửi trùng.
// Cài đặt tắt (Enabled = false) → lượt không làm gì, đơn vẫn chờ (bật lại thì đi tiếp). Lỗi một đơn không chặn đơn
// khác (đếm Failed, lượt sau thử lại).

const (
	// AutoDispatchScheduleName là tên lịch tự gửi (và loại lệnh của nó).
	AutoDispatchScheduleName = "fulfillment.auto_dispatch"
	autoDispatchEvery        = 60 * time.Second
	autoDispatchTimeout      = 150 * time.Second
	// autoDispatchLookback: chỉ xét đơn tạo trong 7 ngày (tắt lâu rồi bật lại không quét đơn quá cũ).
	autoDispatchLookback     = 7 * 24 * time.Hour
	autoDispatchEvalLimit    = 20
	autoDispatchSendLimit    = 30
	autoDispatchFollowLimit  = 50
	autoDispatchQuoteTimeout = 5 * time.Second
)

// Trạng thái tự gửi của một đơn (fulfillment.auto_dispatch_orders.state).
const (
	AutoDispatchExcluded   = "excluded"    // LOẠI (đơn đi luồng tay); chấm lại khi version đơn đổi
	AutoDispatchReview     = "review"      // "Cần duyệt trước khi gửi": việc nền không đụng nữa
	AutoDispatchQueued     = "queued"      // chờ lô
	AutoDispatchShadowSent = "shadow_sent" // chạy thử bóng: lẽ ra đã gửi ở lô BatchAt
	AutoDispatchSent       = "sent"        // đã gọi Ship, vận đơn chờ hãng
	AutoDispatchDone       = "done"        // hãng đã nhận vận đơn
)

// Mã lý do của trạng thái (AutoDispatchRecord.Reason) và kết quả của bước gửi trong nhật ký.
const (
	AutoDispatchReasonStale             = "stale"              // đơn đổi kể từ lúc chấm: bỏ khỏi lô, chấm lại
	AutoDispatchReasonShipRefused       = "ship_refused"       // Ship từ chối (địa chỉ chưa khớp, tài khoản…)
	AutoDispatchReasonCarrierRejected   = "carrier_rejected"   // hãng từ chối tạo vận đơn
	AutoDispatchReasonShipmentCancelled = "shipment_cancelled" // vận đơn bị hủy trước khi hãng nhận
	AutoDispatchReasonCarrierNotSent    = "carrier_not_sent"   // hãng chắc chưa nhận, đã gửi lại một lần
	autoDispatchResent                  = "resent"
)

// Bước của một dòng nhật ký quyết định.
const (
	stageEvaluate = "evaluate"
	stageRecheck  = "recheck"
	stageSend     = "send"
)

// AutoDispatchKind là loại lệnh của lịch tự gửi: còn chờ quá một kỳ thì expired, mỗi lượt tối đa 150 s.
func AutoDispatchKind() queue.Kind {
	return commands.CommandKind(AutoDispatchScheduleName, autoDispatchEvery, autoDispatchTimeout)
}

func autoDispatchSchedule() schedules.Schedule {
	return schedules.Schedule{
		Name: AutoDispatchScheduleName, Every: autoDispatchEvery, PerTenant: true, Kind: AutoDispatchKind(),
	}
}

// AutoDispatchCommand là lệnh của lịch tự gửi (commands.Handler). Mọi bước ghi trạng thái trong database trước khi
// làm tiếp nên chạy lại an toàn (Lookup not_sent).
type AutoDispatchCommand struct{ s *Service }

// NewAutoDispatchCommand tạo lệnh tự gửi dùng database, hàng đợi, hãng, khóa, đồng hồ của s.
func NewAutoDispatchCommand(s *Service) *AutoDispatchCommand { return &AutoDispatchCommand{s: s} }

// Kind trả AutoDispatchKind().
func (*AutoDispatchCommand) Kind() queue.Kind { return AutoDispatchKind() }

// AutoRetryNotSent trả true: lượt chưa làm xong chạy lại an toàn.
func (*AutoDispatchCommand) AutoRetryNotSent() bool { return true }

// Lookup luôn not_sent: lượt không gửi gì ra ngoài ngoài transaction (báo phí chỉ đọc; gửi hãng là lệnh riêng).
func (*AutoDispatchCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusNotSent, nil
}

// AutoDispatchSummary là kết quả một lượt (chỉ số đếm).
type AutoDispatchSummary struct {
	Disabled   bool       `json:"disabled,omitempty"`
	Shadow     bool       `json:"shadow"`
	Holding    int        `json:"holding"`
	Excluded   int        `json:"excluded"`
	Review     int        `json:"review"`
	Queued     int        `json:"queued"`
	Batch      *time.Time `json:"batch,omitempty"`
	Sent       int        `json:"sent"`
	ShadowSent int        `json:"shadowSent"`
	Stale      int        `json:"stale"`
	Early      int        `json:"early"` // đơn nhân viên gửi tay đã chấm bóng (Task 599)
	Followed   int        `json:"followed"`
	Failed     int        `json:"failed"`
	// Paused: đơn đứng chờ vì nút tắt theo hãng/kênh hay cầu dao đang mở (Task 584); Separated: đơn lỗi lạ lặp lại vừa
	// tách sang Cần duyệt; Dropped: đơn rơi (chờ lô quá 60 phút, đã gửi quá 60 phút chưa có mã).
	Paused    int `json:"paused"`
	Separated int `json:"separated"`
	Dropped   int `json:"dropped"`
}

// Execute chạy một lượt cho tenant của lệnh; lỗi đọc danh sách → not_sent (kỳ còn hạn thì chạy lại).
func (c *AutoDispatchCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	if j.TenantID == nil {
		return rejectBadPayload()
	}
	sum, err := c.Run(ctx, *j.TenantID)
	if err != nil {
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonReadFailed}, nil //nolint:nilerr // lượt sau chạy lại
	}
	return doneJSON(sum), nil
}

// Run chạy một lượt tự gửi cho tenant (theo dõi, chấm, lô) theo đồng hồ của Service.
func (c *AutoDispatchCommand) Run(ctx context.Context, tenant uuid.UUID) (AutoDispatchSummary, error) {
	r := &adRun{s: c.s, tenant: tenant, now: c.s.d.Now().UTC(), breakers: map[string]BreakerState{}}
	var breakers []BreakerState
	if err := r.tx(ctx, func(tx pgx.Tx) (err error) {
		if r.set, r.ver, err = LoadAutoDispatch(ctx, tx); err != nil {
			return err
		}
		breakers, err = ReadAutoDispatchBreakers(ctx, tx)
		return err
	}); err != nil {
		return AutoDispatchSummary{}, err
	}
	for _, b := range breakers {
		r.breakers[b.CarrierKey] = b
	}
	r.sum.Shadow = r.set.Shadow
	if !r.set.Enabled {
		r.sum.Disabled = true
		return r.sum, nil
	}
	if err := r.follow(ctx); err != nil {
		return r.sum, err
	}
	if err := r.followInDoubt(ctx); err != nil {
		return r.sum, err
	}
	if err := r.evaluate(ctx); err != nil {
		return r.sum, err
	}
	if bound, ok := BatchBound(r.set, r.now); ok {
		r.sum.Batch = &bound
		if err := r.batch(ctx, bound); err != nil {
			return r.sum, err
		}
	}
	if r.set.Shadow {
		if err := r.scoreEarly(ctx); err != nil {
			return r.sum, err
		}
		if err := r.enqueueShadowDigest(ctx); err != nil {
			return r.sum, err
		}
	}
	err := r.watch(ctx) // gọi trước khi đọc r.sum: watch ghi r.sum.Dropped
	return r.sum, err
}

// adRun là một lượt chạy: cài đặt đã đọc, đồng hồ cố định của lượt, số đếm.
type adRun struct {
	s      *Service
	tenant uuid.UUID
	now    time.Time
	set    AutoDispatchSettings
	ver    int64
	sum    AutoDispatchSummary
	// breakers: cầu dao theo hãng đọc đầu lượt, cập nhật sau mỗi transaction ghi cầu dao đã commit.
	breakers map[string]BreakerState
}

func (r *adRun) tx(ctx context.Context, fn func(pgx.Tx) error) error {
	return tenancy.WithTenant(ctx, r.s.d.DB, r.tenant, fn, db.TxWorker) //nolint:wrapcheck // lỗi đã bọc trong thân
}

func (r *adRun) actor() order.Actor { return order.Actor{TenantID: r.tenant, Type: "system"} }

// adState là một dòng auto_dispatch_orders sẽ ghi.
type adState struct {
	OrderID, SellerID, DecisionID uuid.UUID
	State, Reason                 string
	DecidedVersion                int64
	QueuedAt, BatchAt, SentAt     pgtype.Timestamptz
	ShipmentID                    uuid.UUID
	Resent                        bool
}

// at là mốc thời gian có giá trị cho cột timestamptz cho phép rỗng.
func at(t time.Time) pgtype.Timestamptz { return pgtype.Timestamptz{Time: t, Valid: true} }

func optUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: id != uuid.Nil} }

func optText(s string) pgtype.Text { return pgtype.Text{String: s, Valid: s != ""} }

func (r *adRun) upsert(ctx context.Context, q *store.Queries, st adState) error {
	if err := q.UpsertAutoDispatchOrder(ctx, store.UpsertAutoDispatchOrderParams{
		TenantID: r.tenant, OrderID: st.OrderID, SellerID: st.SellerID, State: st.State,
		DecidedVersion: st.DecidedVersion, DecisionID: st.DecisionID, Reason: optText(st.Reason),
		QueuedAt: st.QueuedAt, BatchAt: st.BatchAt, ShipmentID: optUUID(st.ShipmentID),
		Resent: st.Resent, SentAt: st.SentAt,
	}); err != nil {
		return fmt.Errorf("ghi trạng thái tự gửi: %w", err)
	}
	return nil
}

// adEntry là một dòng nhật ký quyết định sẽ ghi.
type adEntry struct {
	orderID, sellerID uuid.UUID
	stage, outcome    string
	exclude           string
	orderVersion      int64
	holdMinutes       int
	batchAt           pgtype.Timestamptz
	shipmentID        uuid.UUID
	results           []RuleResult
}

func (r *adRun) log(ctx context.Context, q *store.Queries, e adEntry) (uuid.UUID, error) {
	results := e.results
	if results == nil {
		results = []RuleResult{}
	}
	raw, err := json.Marshal(results)
	if err != nil {
		return uuid.Nil, fmt.Errorf("mã hóa kết quả luật: %w", err)
	}
	id, err := q.InsertAutoDispatchDecision(ctx, store.InsertAutoDispatchDecisionParams{
		TenantID: r.tenant, OrderID: e.orderID, SellerID: e.sellerID, Stage: e.stage, Outcome: e.outcome,
		ExcludeReason: optText(e.exclude), Shadow: r.set.Shadow, SettingsVersion: r.ver, OrderVersion: e.orderVersion,
		HoldMinutes: int32(min(max(e.holdMinutes, 0), 1<<30)), BatchAt: e.batchAt,
		ShipmentID: optUUID(e.shipmentID), Results: raw,
	})
	if err != nil {
		return uuid.Nil, fmt.Errorf("ghi nhật ký quyết định tự gửi: %w", err)
	}
	return id, nil
}

// lockState khóa dòng trạng thái của đơn (sau khi đã khóa đơn); chưa có → ok = false.
func lockState(ctx context.Context, q *store.Queries, orderID uuid.UUID) (store.LockAutoDispatchOrderRow, bool, error) {
	row, err := q.LockAutoDispatchOrder(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return row, false, nil
	}
	if err != nil {
		return row, false, fmt.Errorf("khóa trạng thái tự gửi: %w", err)
	}
	return row, true, nil
}

// lockOrder khóa đơn; không còn → ok = false.
func lockOrder(ctx context.Context, tx pgx.Tx, sellerID, orderID uuid.UUID) (order.Snapshot, bool, error) {
	snap, err := order.LockSnapshot(ctx, tx, sellerID, orderID)
	if errors.Is(err, order.ErrNotFound) {
		return snap, false, nil
	}
	if err != nil {
		return snap, false, fmt.Errorf("khóa đơn để tự gửi: %w", err)
	}
	return snap, true, nil
}

// enabledKeys trả các khóa đang bật, xếp tăng dần.
func enabledKeys(m map[string]bool) []string {
	out := []string{}
	for _, k := range slices.Sorted(maps.Keys(m)) {
		if m[k] {
			out = append(out, k)
		}
	}
	return out
}

// readFacts đọc dữ kiện của đơn (LoadDispatchFacts) cộng H1 (hàng giữ còn đủ, order.ReadStockHeld); trả cả đơn đã đọc.
func (r *adRun) readFacts(ctx context.Context, tx pgx.Tx, sellerID, orderID uuid.UUID) (DispatchFacts, order.Order, error) {
	f, err := LoadDispatchFacts(ctx, tx, r.set, sellerID, orderID, r.now)
	if err != nil {
		return f, order.Order{}, err
	}
	o, err := order.Get(ctx, tx, sellerID, orderID)
	if err != nil {
		return f, o, fmt.Errorf("đọc đơn để kiểm hàng giữ: %w", err)
	}
	held, err := order.ReadStockHeld(ctx, tx, o)
	if err != nil {
		return f, o, fmt.Errorf("kiểm hàng giữ: %w", err)
	}
	f.StockHeld = &held
	return f, o, nil
}

// dispatchQuoteTarget là tài khoản đã giải mã và dữ liệu hỏi phí của đơn (đọc trong transaction, gọi hãng sau).
type dispatchQuoteTarget struct {
	acc     Account
	in      QuoteInput
	service string
}

// quoteTarget dựng dữ liệu báo phí cho tài khoản f.AccountID (giá trị khai = tiền hàng goodsValue, như lúc gửi); tài
// khoản không dùng được hay không giải được khóa →
// ok = false (báo phí thiếu: bộ chấm CHẶN "Không đủ dữ liệu", A4 nêu tài khoản).
func (s *Service) quoteTarget(ctx context.Context, tx pgx.Tx, f DispatchFacts, o order.Order) (dispatchQuoteTarget, bool, error) {
	if f.AccountID == uuid.Nil {
		return dispatchQuoteTarget{}, false, nil
	}
	acc, err := s.ResolveAccount(ctx, tx, f.AccountID)
	switch {
	case errors.Is(err, ErrAccountUnavailable), errors.Is(err, ErrAccountNotFound), errors.Is(err, ErrKeysMissing),
		errors.Is(err, ErrCredentialsUnreadable):
		return dispatchQuoteTarget{}, false, nil
	case err != nil:
		return dispatchQuoteTarget{}, false, err
	}
	if ad, ok := s.adapter(acc.CarrierKey); ok && ad.Capabilities().Locations {
		if acc.Locations, err = s.LocationMap(ctx, tx, acc.CarrierKey); err != nil {
			return dispatchQuoteTarget{}, false, err
		}
	}
	st, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return dispatchQuoteTarget{}, false, err
	}
	return dispatchQuoteTarget{
		acc: acc, service: f.Service,
		in: QuoteInput{From: acc.Pickup, To: shipTo(o), Parcel: QuoteParcel(o, 0, goodsValue(o.Subtotal, o.DiscountTotal), st), COD: o.CODAmount, Service: f.Service},
	}, true, nil
}

// evaluate chấm các đơn đã qua thời gian giữ.
func (r *adRun) evaluate(ctx context.Context) error {
	channels := enabledKeys(r.set.Channels)
	if len(channels) == 0 {
		return nil
	}
	minHold := time.Duration(min(r.set.HoldMinutes, r.set.PrepaidHoldMinutes)) * time.Minute
	var cands []store.AutoDispatchCandidatesRow
	if err := r.tx(ctx, func(tx pgx.Tx) (err error) {
		cands, err = store.New(tx).AutoDispatchCandidates(ctx, store.AutoDispatchCandidatesParams{
			Channels: channels, HeldBefore: r.now.Add(-minHold), Since: r.now.Add(-autoDispatchLookback),
			RowLimit: autoDispatchEvalLimit,
		})
		if err != nil {
			return fmt.Errorf("đọc đơn chờ tự gửi: %w", err)
		}
		return nil
	}); err != nil {
		return err
	}
	for _, c := range cands {
		if err := r.evaluateOne(ctx, c, false); err != nil {
			r.fail(ctx, stageEvaluate, c.SellerID, c.ID)
		}
	}
	return nil
}

// evaluateOne (early: đơn nhân viên đã gửi tay, chỉ đếm Early): dữ kiện (transaction đọc) → báo phí (ngoài transaction)
// → chấm → ghi dưới khóa.
func (r *adRun) evaluateOne(ctx context.Context, c store.AutoDispatchCandidatesRow, early bool) error {
	f, skip, err := r.factsForEvaluate(ctx, c, early)
	if err != nil {
		return err
	}
	switch skip {
	case skipHolding:
		r.sum.Holding++
		return nil
	case skipPaused:
		if !early { // đơn chấm bóng đã gửi tay không đứng chờ: không đếm vào Paused
			r.sum.Paused++
		}
		return nil
	}
	d := EvaluateDispatch(r.set, r.ver, f)
	var wrote string
	if err := r.tx(ctx, func(tx pgx.Tx) (err error) {
		wrote, err = r.recordEvaluation(ctx, tx, c, f, d, early)
		return err
	}); err != nil {
		return err
	}
	if early {
		if wrote != "" {
			r.sum.Early++
		}
		return nil
	}
	switch wrote {
	case AutoDispatchQueued:
		r.sum.Queued++
	case AutoDispatchReview:
		r.sum.Review++
	case AutoDispatchExcluded:
		r.sum.Excluded++
	}
	return nil
}

// Lý do bỏ qua một đơn ở bước chấm (factsForEvaluate).
const (
	skipHolding = "holding" // còn trong thời gian giữ
	skipPaused  = "paused"  // hãng/kênh tắt tạm hay cầu dao mở: đứng chờ, không chấm
)

// factsForEvaluate đọc dữ kiện của ứng viên c (early: đơn nhân viên đã gửi tay, chấm như đang chờ gửi, bỏ qua thời
// gian giữ, xem auto_dispatch_early.go); còn trong thời gian giữ → skipHolding; hãng hay kênh tắt tạm → skipPaused;
// không bị LOẠI → qua cầu dao của hãng (đang mở hay không nhận được lượt thử → skipPaused) rồi báo phí NGOÀI
// transaction (Quote nil khi không báo được: bộ chấm coi là thiếu dữ liệu) và ghi kết quả gọi hãng vào cầu dao; lỗi của
// hãng làm cầu dao mở → skipPaused (đơn chờ, không vào Cần duyệt).
func (r *adRun) factsForEvaluate(ctx context.Context, c store.AutoDispatchCandidatesRow, early bool) (DispatchFacts, string, error) {
	var (
		f     DispatchFacts
		qt    dispatchQuoteTarget
		quote bool
		skip  string
	)
	if err := r.tx(ctx, func(tx pgx.Tx) error {
		qt, quote, skip = dispatchQuoteTarget{}, false, "" // RetryTx có thể chạy lại
		var (
			o   order.Order
			err error
		)
		if f, o, err = r.readFacts(ctx, tx, c.SellerID, c.ID); err != nil {
			return err
		}
		if early {
			f = asIfWaiting(f) // đơn nhân viên đã gửi: chấm như đang chờ gửi
		} else if r.now.Before(c.CreatedAt.Add(time.Duration(HoldMinutesFor(r.set, f)) * time.Minute)) {
			skip = skipHolding
			return nil
		}
		if r.paused(f.CarrierKey, f.Channel) {
			skip = skipPaused
			return nil
		}
		if EvaluateDispatch(r.set, r.ver, f).Outcome == OutcomeExcluded {
			return nil
		}
		if allow, _ := BreakerAllows(r.breakers[f.CarrierKey], r.now); !allow {
			skip = skipPaused // cầu dao mở: không cần dựng báo phí
			return nil
		}
		qt, quote, err = r.s.quoteTarget(ctx, tx, f, o)
		return err
	}); err != nil {
		return f, "", err
	}
	if !quote || skip != "" {
		return f, skip, nil
	}
	skip, err := r.quoteFacts(ctx, &f, qt)
	return f, skip, err
}

// quoteFacts qua cầu dao của hãng (không nhận được lượt → skipPaused), báo phí qt NGOÀI transaction, gán f.Quote và
// ghi kết quả gọi hãng vào cầu dao; lỗi của hãng làm cầu dao mở → skipPaused.
func (r *adRun) quoteFacts(ctx context.Context, f *DispatchFacts, qt dispatchQuoteTarget) (string, error) {
	ok, err := r.gate(ctx, f.CarrierKey)
	if err != nil || !ok {
		return skipPaused, err
	}
	fq := r.s.QuoteNow(ctx, []Account{qt.acc}, qt.in, autoDispatchQuoteTimeout)[0]
	dq := DispatchQuoteFrom(fq, qt.service)
	f.Quote = &dq
	if failure, neutral := quoteFailure(fq.ErrorCode); !neutral {
		if err := r.signalTx(ctx, f.CarrierKey, failure); err != nil {
			return "", err
		}
		if allow, _ := BreakerAllows(r.breakers[f.CarrierKey], r.now); failure != "" && !allow {
			return skipPaused, nil
		}
	}
	return "", nil
}

// recordEvaluation ghi quyết định d của ứng viên c dưới khóa đơn và dòng trạng thái; đơn đổi trong lúc chấm (version
// khác dữ kiện) hay lượt khác đã chấm → không ghi (trả rỗng). Trả trạng thái đã ghi. early (chấm bóng đơn nhân viên đã
// gửi, auto_dispatch_early.go): đã có dòng trạng thái là bỏ qua, và kết luận "gửi" ghi thẳng shadow_sent (không vào hàng).
func (r *adRun) recordEvaluation(ctx context.Context, tx pgx.Tx, c store.AutoDispatchCandidatesRow, f DispatchFacts,
	d DispatchDecision, early bool,
) (string, error) {
	q := store.New(tx)
	snap, ok, err := lockOrder(ctx, tx, c.SellerID, c.ID)
	if err != nil || !ok || snap.Version != f.Version {
		return "", err
	}
	cur, exists, err := lockState(ctx, q, c.ID)
	if err != nil || (exists && (early || cur.State != AutoDispatchExcluded || cur.DecidedVersion == f.Version)) {
		return "", err // lượt khác đã chấm (hay đã chấm đúng version này)
	}
	id, err := r.log(ctx, q, adEntry{
		orderID: c.ID, sellerID: c.SellerID, stage: stageEvaluate, outcome: d.Outcome, exclude: d.Exclude,
		orderVersion: f.Version, holdMinutes: d.HoldMinutes, results: d.Results,
	})
	if err != nil {
		return "", err
	}
	st := adState{OrderID: c.ID, SellerID: c.SellerID, DecisionID: id, DecidedVersion: f.Version}
	switch d.Outcome {
	case OutcomeDispatch:
		if early {
			st.State = AutoDispatchShadowSent
		} else {
			st.State, st.QueuedAt = AutoDispatchQueued, at(r.now)
		}
	case OutcomeReview:
		st.State = AutoDispatchReview
	default:
		st.State = AutoDispatchExcluded
	}
	return st.State, r.upsert(ctx, q, st)
}

// batch gửi các đơn vào hàng trước mốc bound.
func (r *adRun) batch(ctx context.Context, bound time.Time) error {
	var due []store.AutoDispatchDueRow
	if err := r.tx(ctx, func(tx pgx.Tx) (err error) {
		due, err = store.New(tx).AutoDispatchDue(ctx, store.AutoDispatchDueParams{Bound: bound, RowLimit: autoDispatchSendLimit})
		if err != nil {
			return fmt.Errorf("đọc đơn chờ lô: %w", err)
		}
		return nil
	}); err != nil {
		return err
	}
	for _, d := range due {
		if err := r.sendOne(ctx, d, bound); err != nil {
			r.fail(ctx, stageRecheck, d.SellerID, d.OrderID)
		}
	}
	return nil
}

// recheck đọc lại dữ kiện của đơn trong lô và kết luận; stay = true khi đơn ở lại lô (nút tắt theo hãng/kênh, cầu dao
// mở). Đơn đã bị xóa khi đang chờ lô (order.Get không còn thấy: ErrNotFound) → kết luận stale với dữ kiện rỗng, để
// sendOne bỏ đơn khỏi lô như đơn bị hủy; không tính là lỗi của lượt.
func (r *adRun) recheck(ctx context.Context, due store.AutoDispatchDueRow) (f DispatchFacts, d DispatchDecision, stay bool, err error) {
	err = r.tx(ctx, func(tx pgx.Tx) (err error) {
		f, _, err = r.readFacts(ctx, tx, due.SellerID, due.OrderID)
		return err
	})
	switch {
	case errors.Is(err, order.ErrNotFound):
		return DispatchFacts{}, DispatchDecision{Outcome: OutcomeStale}, false, nil
	case err != nil:
		return f, d, false, err
	case r.paused(f.CarrierKey, f.Channel):
		return f, d, true, nil
	}
	d = RecheckDispatch(r.set, r.ver, due.DecidedVersion, f)
	if d.Outcome == OutcomeDispatch && !r.set.Shadow { // chạy bóng không gọi hãng: không qua cầu dao
		ok, err := r.gate(ctx, f.CarrierKey)
		if err != nil {
			return f, d, false, err
		}
		stay = !ok
	}
	return f, d, stay, nil
}

// sendOne kiểm lại đơn d ngay trước khi gửi rồi gửi (hay ghi chạy bóng) dưới khóa.
func (r *adRun) sendOne(ctx context.Context, due store.AutoDispatchDueRow, bound time.Time) error {
	f, d, stay, err := r.recheck(ctx, due)
	if err != nil {
		return err
	}
	if stay {
		r.sum.Paused++ // nút tắt theo hãng/kênh hay cầu dao mở: ở lại lô
		return nil
	}
	var wrote string
	if err := r.tx(ctx, func(tx pgx.Tx) error {
		wrote = ""
		q := store.New(tx)
		snap, ok, err := lockOrder(ctx, tx, due.SellerID, due.OrderID)
		if err != nil || !ok {
			return err
		}
		cur, exists, err := lockState(ctx, q, due.OrderID)
		if err != nil || !exists || cur.State != AutoDispatchQueued || cur.DecidedVersion != due.DecidedVersion {
			return err // lượt khác đã xử lý đơn này
		}
		outcome := d.Outcome
		if snap.Version != f.Version { // đơn đổi sau lúc đọc dữ kiện (đơn đã xóa: dữ kiện rỗng, version 0)
			outcome = OutcomeStale
		}
		wrote, err = r.applyRecheck(ctx, tx, q, snap, cur, f, d, outcome, bound)
		return err
	}); err != nil {
		return err
	}
	switch wrote {
	case AutoDispatchSent:
		r.sum.Sent++
	case AutoDispatchShadowSent:
		r.sum.ShadowSent++
	case AutoDispatchReview:
		r.sum.Review++
	case AutoDispatchExcluded:
		r.sum.Excluded++
	case AutoDispatchReasonStale:
		r.sum.Stale++
	}
	return nil
}

// applyRecheck ghi nhật ký kiểm lại và trạng thái mới (đã khóa đơn và dòng trạng thái); trả trạng thái đã ghi (stale:
// AutoDispatchReasonStale).
func (r *adRun) applyRecheck(ctx context.Context, tx pgx.Tx, q *store.Queries, snap order.Snapshot,
	cur store.LockAutoDispatchOrderRow, f DispatchFacts, d DispatchDecision, outcome string, bound time.Time,
) (string, error) {
	results := d.Results
	if outcome == OutcomeStale {
		results = nil
	}
	id, err := r.log(ctx, q, adEntry{
		orderID: snap.ID, sellerID: snap.SellerID, stage: stageRecheck, outcome: outcome, exclude: d.Exclude,
		orderVersion: snap.Version, holdMinutes: d.HoldMinutes, batchAt: at(bound), results: results,
	})
	if err != nil {
		return "", err
	}
	st := adState{
		OrderID: snap.ID, SellerID: snap.SellerID, DecisionID: id, DecidedVersion: cur.DecidedVersion, BatchAt: at(bound),
	}
	switch outcome {
	case OutcomeStale: // bỏ khỏi lô; version đơn khác decided_version nên lượt sau chấm lại
		st.State, st.Reason = AutoDispatchExcluded, AutoDispatchReasonStale
		return AutoDispatchReasonStale, r.upsert(ctx, q, st)
	case OutcomeExcluded:
		st.State = AutoDispatchExcluded
		return st.State, r.upsert(ctx, q, st)
	case OutcomeReview:
		st.State = AutoDispatchReview
		return st.State, r.upsert(ctx, q, st)
	}
	if r.set.Shadow {
		st.State = AutoDispatchShadowSent
		return st.State, r.upsert(ctx, q, st)
	}
	shipID, refused, err := r.ship(ctx, tx, snap, f)
	if err != nil {
		return "", err
	}
	outcomeSend, reason := AutoDispatchSent, ""
	if refused {
		outcomeSend, reason = AutoDispatchReasonShipRefused, AutoDispatchReasonShipRefused
	}
	if st.DecisionID, err = r.log(ctx, q, adEntry{
		orderID: snap.ID, sellerID: snap.SellerID, stage: stageSend, outcome: outcomeSend, orderVersion: snap.Version,
		batchAt: at(bound), shipmentID: shipID,
	}); err != nil {
		return "", err
	}
	if refused {
		st.State, st.Reason = AutoDispatchReview, reason
		return st.State, r.upsert(ctx, q, st)
	}
	st.State, st.ShipmentID, st.SentAt = AutoDispatchSent, shipID, at(r.now)
	return st.State, r.upsert(ctx, q, st)
}

// shipRefused: lỗi nghiệp vụ của xác nhận hay Ship (chắc chưa tạo gì): đơn sang "Cần duyệt".
func shipRefused(err error) bool {
	for _, e := range []error{
		ErrShipmentExists, ErrOrderNotShippable, ErrOrderNotFound, ErrAccountNotFound, ErrAccountUnavailable,
		ErrQuoteStale, ErrAddressUnmapped, ErrShipInvalid, ErrItemWeightMissing, order.ErrInvalidTransition, order.ErrNeedsApproval,
		order.ErrAwaitingPayment, order.ErrAddressIncomplete, order.ErrVersionConflict, order.ErrNotFound,
	} {
		if errors.Is(err, e) {
			return true
		}
	}
	return false
}

// goodsValue là giá trị khai mặc định khi gửi hãng (Task 623, thay QĐ-622-B1): tiền hàng sau giảm = subtotal −
// discountTotal, không gồm phí ship; không âm. Màn gửi hàng điền sẵn cùng số (SendForm.initialForm). Bằng 0 (đơn giảm
// hết) thì hãng bắt buộc khai như SPX từ chối (QĐ-618-2), Tự gửi đưa đơn sang "Cần duyệt".
func goodsValue(subtotal, discountTotal int64) int64 { return max(subtotal-discountTotal, 0) }

// ship xác nhận đơn new rồi gửi hãng bằng Service.Ship (tài khoản, dịch vụ của dữ kiện; giá trị khai = tiền hàng
// goodsValue, cùng số lúc báo phí — hãng như SPX từ chối khi không khai) trong một savepoint: lỗi
// nghiệp vụ → lùi phần đã ghi, refused = true; lỗi khác trả lên (lùi cả transaction, lượt sau thử lại).
func (r *adRun) ship(ctx context.Context, tx pgx.Tx, snap order.Snapshot, f DispatchFacts) (uuid.UUID, bool, error) {
	var id uuid.UUID
	err := db.Savepoint(ctx, tx, func(sp pgx.Tx) error {
		id = uuid.Nil
		if snap.Status == order.StatusNew {
			ow := order.Writer{Events: r.s.d.Events, Queue: r.s.d.Queue, Realtime: r.s.d.Bus}
			if _, err := ow.Confirm(ctx, sp, snap.SellerID, snap.ID, snap.Version, r.actor(), r.now); err != nil {
				return fmt.Errorf("xác nhận đơn để tự gửi: %w", err)
			}
		}
		draft, err := GetShippingDraft(ctx, sp, snap.ID)
		if err != nil {
			return err
		}
		var feeOnRefuse *int64
		if draft != nil {
			feeOnRefuse = draft.FeeOnRefuse
		}
		v, err := r.s.Ship(ctx, sp, ShipInput{
			OrderID: snap.ID, CarrierAccountID: f.AccountID, Service: f.Service,
			DeclaredValue: goodsValue(snap.Subtotal, snap.DiscountTotal), FeeOnRefuse: feeOnRefuse,
		}, r.actor())
		if err != nil {
			return fmt.Errorf("tự gửi hãng: %w", err)
		}
		id = v.ID
		return nil
	})
	switch {
	case err == nil:
		return id, false, nil
	case shipRefused(err):
		return uuid.Nil, true, nil
	}
	return uuid.Nil, false, err //nolint:wrapcheck // đã bọc trong thân
}

// follow theo dõi đơn đã gửi.
func (r *adRun) follow(ctx context.Context) error {
	var rows []store.AutoDispatchSentRowsRow
	if err := r.tx(ctx, func(tx pgx.Tx) (err error) {
		rows, err = store.New(tx).AutoDispatchSentRows(ctx, autoDispatchFollowLimit)
		if err != nil {
			return fmt.Errorf("đọc đơn đã tự gửi: %w", err)
		}
		return nil
	}); err != nil {
		return err
	}
	for _, row := range rows {
		act := followAction(row.Status, row.CreateState, row.CancelKind.String, row.Resent)
		if act == "" {
			continue
		}
		if act == autoDispatchResent {
			if r.paused(row.CarrierKey, row.Channel) {
				r.sum.Paused++ // nút tắt theo hãng/kênh: chưa gửi lại
				continue
			}
			ok, err := r.gate(ctx, row.CarrierKey)
			if err != nil {
				r.fail(ctx, stageSend, row.SellerID, row.OrderID)
				continue
			}
			if !ok {
				r.sum.Paused++ // cầu dao mở: gửi lại sau
				continue
			}
		}
		if err := r.followOne(ctx, row, act); err != nil {
			r.fail(ctx, stageSend, row.SellerID, row.OrderID)
			continue
		}
		r.sum.Followed++
	}
	return nil
}

// followAction quyết bước theo dõi theo trạng thái vận đơn: rỗng là chờ (hãng chưa trả lời, không rõ đã tạo — lệnh
// tạo tra theo mã CRM, việc "Không rõ đã gửi" cho người); done; resend (hãng chắc chưa nhận, chưa gửi lại lần nào);
// lý do review.
func followAction(status, createState, cancelKind string, resent bool) string {
	switch {
	case status == string(StatusCancelled) && cancelKind == "create_rejected":
		return AutoDispatchReasonCarrierRejected
	case status == string(StatusCancelled):
		return AutoDispatchReasonShipmentCancelled
	case status != string(StatusCreating) || createState == "created":
		return AutoDispatchDone
	case createState == "not_sent" && !resent:
		return autoDispatchResent
	case createState == "not_sent":
		return AutoDispatchReasonCarrierNotSent
	}
	return ""
}

// followOne ghi bước theo dõi act cho đơn đã gửi row (dưới khóa đơn, dòng trạng thái).
func (r *adRun) followOne(ctx context.Context, row store.AutoDispatchSentRowsRow, act string) error {
	shipID := uuid.UUID(row.ShipmentID.Bytes)
	skip := func(cur store.LockAutoDispatchOrderRow) bool { return cur.Resent != row.Resent }
	return r.sentStep(ctx, row.SellerID, row.OrderID, shipID, row.CarrierKey, skip, func(tx pgx.Tx, q *store.Queries,
		snap order.Snapshot, cur store.LockAutoDispatchOrderRow, sig func(string) error,
	) (err error) {
		// Cầu dao ghi trước khi gửi lại (thứ tự khóa: auto_dispatch_breakers trước carrier_accounts, shipments).
		if failure, signal := followSignal(act); signal {
			if err := sig(failure); err != nil {
				return err
			}
		}
		outcome := act
		if act == autoDispatchResent {
			if outcome, err = r.resend(ctx, tx, shipID); err != nil {
				return err
			}
		}
		id, err := r.log(ctx, q, adEntry{
			orderID: row.OrderID, sellerID: row.SellerID, stage: stageSend, outcome: outcome,
			orderVersion: snap.Version, shipmentID: shipID,
		})
		if err != nil {
			return err
		}
		st := adState{
			OrderID: row.OrderID, SellerID: row.SellerID, DecisionID: id, DecidedVersion: cur.DecidedVersion,
			State: AutoDispatchSent, QueuedAt: cur.QueuedAt, BatchAt: cur.BatchAt, SentAt: cur.SentAt,
			ShipmentID: shipID, Resent: cur.Resent,
		}
		switch outcome {
		case autoDispatchResent:
			st.Resent = true
		case AutoDispatchDone:
			st.State = AutoDispatchDone
		default:
			st.State, st.Reason = AutoDispatchReview, outcome
		}
		return r.upsert(ctx, q, st)
	})
}

// resend gửi lại vận đơn shipID (hãng chắc chưa nhận) trong savepoint; không gửi lại được (đang gửi, đơn không còn
// gửi được, không thấy vận đơn) → carrier_not_sent; lỗi khác trả lên.
func (r *adRun) resend(ctx context.Context, tx pgx.Tx, shipID uuid.UUID) (string, error) {
	err := db.Savepoint(ctx, tx, func(sp pgx.Tx) error {
		_, err := r.s.Resend(ctx, sp, shipID, r.actor(), nil)
		return err
	})
	switch {
	case errors.Is(err, ErrCreateInProgress), errors.Is(err, ErrOrderNotShippable), errors.Is(err, ErrNotFound):
		return AutoDispatchReasonCarrierNotSent, nil
	case err != nil:
		return "", fmt.Errorf("tự gửi lại vận đơn: %w", err)
	}
	return autoDispatchResent, nil
}

// followSignal là tín hiệu cầu dao của bước theo dõi act: hãng chắc chưa nhận (gửi lại, chưa nhận lần hai) → lỗi;
// hãng đã nhận hay đã trả lời từ chối → thành công; vận đơn bị hủy trước khi hãng nhận → không tín hiệu.
func followSignal(act string) (failure string, signal bool) {
	switch act {
	case autoDispatchResent, AutoDispatchReasonCarrierNotSent:
		return codeCarrierNotSent, true
	case AutoDispatchDone, AutoDispatchReasonCarrierRejected:
		return "", true
	}
	return "", false
}

// AutoDispatchRecord là trạng thái tự gửi của một đơn.
type AutoDispatchRecord struct {
	OrderID, SellerID, DecisionID uuid.UUID
	State, Reason                 string
	DecidedVersion                int64
	QueuedAt, BatchAt, SentAt     *time.Time
	ShipmentID                    *uuid.UUID
	Resent                        bool
	UpdatedAt                     time.Time
}

// ReadAutoDispatch đọc trạng thái tự gửi của đơn orderID của người bán sellerID trong tx tenant; chưa chấm (hay của
// người bán khác) → ErrNotFound.
func ReadAutoDispatch(ctx context.Context, tx pgx.Tx, sellerID, orderID uuid.UUID) (AutoDispatchRecord, error) {
	r, err := store.New(tx).GetAutoDispatchOrder(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && r.SellerID != sellerID) {
		return AutoDispatchRecord{}, ErrNotFound
	}
	if err != nil {
		return AutoDispatchRecord{}, fmt.Errorf("đọc trạng thái tự gửi: %w", err)
	}
	out := AutoDispatchRecord{
		OrderID: r.OrderID, SellerID: r.SellerID, DecisionID: r.DecisionID, State: r.State, Reason: r.Reason.String,
		DecidedVersion: r.DecidedVersion, QueuedAt: tsPtr(r.QueuedAt), BatchAt: tsPtr(r.BatchAt),
		SentAt: tsPtr(r.SentAt), Resent: r.Resent, UpdatedAt: r.UpdatedAt,
	}
	if r.ShipmentID.Valid {
		id := uuid.UUID(r.ShipmentID.Bytes)
		out.ShipmentID = &id
	}
	return out, nil
}

// AutoDispatchDecisionRow là một dòng nhật ký quyết định tự gửi.
type AutoDispatchDecisionRow struct {
	ID                            uuid.UUID
	Stage, Outcome, Exclude       string
	Shadow                        bool
	SettingsVersion, OrderVersion int64
	HoldMinutes                   int
	BatchAt                       *time.Time
	ShipmentID                    *uuid.UUID
	Results                       []RuleResult
	DecidedAt                     time.Time
}

// ListAutoDispatchDecisions đọc nhật ký quyết định của đơn orderID (người bán sellerID), theo thứ tự ghi.
func ListAutoDispatchDecisions(ctx context.Context, tx pgx.Tx, sellerID, orderID uuid.UUID) ([]AutoDispatchDecisionRow, error) {
	if _, err := ReadAutoDispatch(ctx, tx, sellerID, orderID); err != nil {
		return nil, err
	}
	rows, err := store.New(tx).ListAutoDispatchDecisions(ctx, orderID)
	if err != nil {
		return nil, fmt.Errorf("đọc nhật ký quyết định tự gửi: %w", err)
	}
	out := make([]AutoDispatchDecisionRow, 0, len(rows))
	for _, r := range rows {
		d := AutoDispatchDecisionRow{
			ID: r.ID, Stage: r.Stage, Outcome: r.Outcome, Exclude: r.ExcludeReason.String, Shadow: r.Shadow,
			SettingsVersion: r.SettingsVersion, OrderVersion: r.OrderVersion, HoldMinutes: int(r.HoldMinutes),
			BatchAt: tsPtr(r.BatchAt), DecidedAt: r.DecidedAt,
		}
		if r.ShipmentID.Valid {
			id := uuid.UUID(r.ShipmentID.Bytes)
			d.ShipmentID = &id
		}
		if err := json.Unmarshal(r.Results, &d.Results); err != nil {
			return nil, fmt.Errorf("giải kết quả luật %s: %w", r.ID, err)
		}
		out = append(out, d)
	}
	return out, nil
}
