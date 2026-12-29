package care

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/deps"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime"
	"elimaz.com.vn/crm/internal/platform/schedules"
	"elimaz.com.vn/crm/internal/platform/settings"
)

const (
	// Schedule là lịch theo tenant sinh, đóng, lùi việc chăm sóc theo kịch bản.
	Schedule = "conversation.care"
	runEvery = 10 * time.Minute
	// lookback: lịch dừng lâu hơn thì đơn cũ hơn chừng này ngày không còn sinh việc.
	lookback = 30
)

// Changes là số việc một lượt lịch đã đổi.
type Changes struct {
	Added    int64 `json:"added"`
	Closed   int64 `json:"closed"`
	Deferred int64 `json:"deferred"`
}

// Stock trả số còn bán được của các biến thể ở kho bán hàng; mã không có trong kết quả tính là 0. nil: không theo dõi hàng về.
type Stock = func(ctx context.Context, tx pgx.Tx, variantIDs []uuid.UUID) (map[uuid.UUID]int64, error)

// Run chạy một lượt của tenant trong tx: báo hàng về, rồi các kịch bản; chạy lại không sinh trùng.
func Run(ctx context.Context, tx pgx.Tx, bus realtime.Bus, tenantID uuid.UUID, stock Stock, now time.Time) (Changes, error) {
	c, version, err := loadConfig(ctx, tx)
	if err != nil {
		return Changes{}, err
	}
	// Dòng chờ hàng khóa trước mọi việc (ADR-46).
	added, restock, err := notifyWaits(ctx, tx, stock, now)
	if err != nil {
		return Changes{}, err
	}
	out := Changes{Added: added}
	if start(c, now) {
		// Lượt đầu tiên chỉ ghi lúc bật cho các kịch bản bật sẵn, nên đơn giao trước đó không đổ thành việc.
		if err := settings.Put(ctx, tx, rulesKey, version, c, ""); err != nil {
			return Changes{}, fmt.Errorf("ghi lúc bật kịch bản: %w", err)
		}
	} else if err := runRules(ctx, tx, c, &out, now); err != nil {
		return Changes{}, err
	}
	synced, err := store.New(tx).SyncCareWaitTasks(ctx, store.SyncCareWaitTasksParams{
		Variants: restock.ids, Available: restock.available, Now: now,
	})
	if err != nil {
		return Changes{}, fmt.Errorf("cập nhật việc báo hàng về: %w", err)
	}
	if out != (Changes{}) || synced > 0 {
		return out, signal(ctx, tx, bus, tenantID, uuid.Nil)
	}
	return out, nil
}

// runRules sinh, đóng, lùi việc theo các kịch bản đang bật.
func runRules(ctx context.Context, tx pgx.Tx, c config, out *Changes, now time.Time) error {
	q := store.New(tx)
	vip, err := vipTag(ctx, tx)
	if err != nil {
		return err
	}
	// Kịch bản VIP đang chạy thì khách VIP không nhận việc Kéo khách quay lại.
	var vipSince pgtype.Timestamptz
	if v := c.Rules[KindVIP]; v.Enabled && vip.Valid {
		vipSince = pgtype.Timestamptz{Time: v.Since, Valid: true}
	}
	for _, kind := range []string{KindAsk, KindReturned, KindSecond, KindVIP, KindWinback} {
		r := c.Rules[kind]
		if !r.Enabled || (kind == KindVIP && !vipSince.Valid) {
			continue
		}
		n, err := generate(ctx, q, kind, r, vip, vipSince, now)
		if err != nil {
			return fmt.Errorf("sinh việc %s: %w", kind, err)
		}
		out.Added += n
	}
	if out.Closed, err = q.CloseStaleCareTasks(ctx, now); err != nil {
		return fmt.Errorf("đóng việc hết lý do: %w", err)
	}
	week := weekStart(now)
	next := week.AddDate(0, 0, 7)
	if out.Deferred, err = q.DeferSalesCareTasks(ctx, store.DeferSalesCareTasksParams{
		DueAt: dayEnd(next, 0), NextWeek: next, Week: week, WeeklyMax: int32(c.WeeklyMax), //nolint:gosec // đã kiểm 1–5
	}); err != nil {
		return fmt.Errorf("lùi việc mời mua: %w", err)
	}
	if err := q.DeleteExpiredCareViewers(ctx, now); err != nil {
		return fmt.Errorf("dọn người đang mở việc: %w", err)
	}
	return nil
}

// start điền Since cho kịch bản đang bật mà chưa có; trả true khi có đổi.
func start(c config, now time.Time) bool {
	changed := false
	for k, r := range c.Rules {
		if r.Enabled && r.Since.IsZero() {
			r.Since = now
			c.Rules[k] = r
			changed = true
		}
	}
	return changed
}

func generate(ctx context.Context, q *store.Queries, kind string, r ruleConfig, vip pgtype.UUID,
	vipSince pgtype.Timestamptz, now time.Time,
) (int64, error) {
	days := int32(r.Days) //nolint:gosec // UpdateRule giữ trong 1–365
	if isSales(kind) {
		return q.GenerateSalesCareTasks(ctx, store.GenerateSalesCareTasksParams{ //nolint:wrapcheck // Run bọc
			Kind: kind, Days: days, Since: r.Since, DueAt: dayEnd(now, 0), Now: now, VipTag: vip, VipSince: vipSince,
		})
	}
	since := r.Since
	if from := now.AddDate(0, 0, -lookback); from.After(since) {
		since = from
	}
	return q.GenerateOrderCareTasks(ctx, store.GenerateOrderCareTasksParams{ //nolint:wrapcheck // Run bọc
		Asking: kind == KindAsk, Days: days, Since: since, Now: now,
	})
}

// runKind: việc của lịch; lỗi thì không chạy lại (kỳ sau có việc mới), quá một kỳ chưa chạy thì expired.
func runKind() queue.Kind {
	return queue.Kind{Name: "task." + Schedule, Policy: queue.Policy{MaxAttempts: 1, ExpiresAfter: runEvery}}
}

type handler struct{ d deps.Deps }

func (handler) Kind() queue.Kind { return runKind() }

// Handle chạy Run trong tx của việc (worker đặt WithTenant của tenant của việc); kết quả là Changes.
func (h handler) Handle(ctx context.Context, j queue.Job, tx pgx.Tx) (json.RawMessage, error) {
	if j.TenantID == nil {
		return nil, fmt.Errorf("%w: việc chăm sóc khách thiếu tenant", queue.ErrPermanent)
	}
	n, err := Run(ctx, tx, h.d.Bus, *j.TenantID, h.d.Stock, h.d.Clock()().UTC())
	if err != nil {
		return nil, err
	}
	out, err := json.Marshal(n)
	if err != nil {
		return nil, fmt.Errorf("mã hóa kết quả chăm sóc khách: %w", err)
	}
	return out, nil
}

// Parts là phần chạy nền của care: lịch conversation.care (10 phút, theo tenant) và việc của nó.
func Parts(d deps.Deps) deps.Parts {
	return deps.Parts{
		Jobs:      []queue.Handler{handler{d: d}},
		Schedules: []schedules.Schedule{{Name: Schedule, Every: runEvery, PerTenant: true, Kind: runKind()}},
	}
}
