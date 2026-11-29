package reporting

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/reporting/internal/store"
)

// Kiểm tự động của sổ đêm mở: mốc readiness, A, B và kiểm của bước 4, 5 (kế hoạch M7, Task 270). Kết quả (result) chỉ có
// mã và số đếm, không tên người, tên khách, tên Page.

// EvaluateLaunchCheckpoint đánh giá mốc key (readiness, A, B) của lượt id tại now, ghi một dòng launch_checkpoints (lấy
// dòng mới nhất). readiness còn lưu kết quả vào pre_check. Lượt đã dừng hay hoàn tất → ErrRunClosed.
func EvaluateLaunchCheckpoint(ctx context.Context, tx pgx.Tx, deps LaunchDeps, id uuid.UUID, key string, now time.Time,
) (LaunchCheckpoint, error) {
	if key != CheckReadiness && key != CheckA && key != CheckB {
		return LaunchCheckpoint{}, ErrBadParams
	}
	q := store.New(tx)
	run, _, err := lockOpenRun(ctx, q, id)
	if err != nil {
		return LaunchCheckpoint{}, err
	}
	return recordCheckpoint(ctx, tx, q, deps, run, key, now)
}

func recordCheckpoint(ctx context.Context, tx pgx.Tx, q *store.Queries, deps LaunchDeps, run runRow,
	key string, now time.Time,
) (LaunchCheckpoint, error) {
	var passed bool
	var res map[string]any
	var err error
	switch key {
	case CheckReadiness:
		passed, res, err = evalReadiness(ctx, tx, deps, now)
		if err == nil {
			var pj []byte
			if pj, err = json.Marshal(res); err == nil {
				err = q.SetLaunchPreCheck(ctx, store.SetLaunchPreCheckParams{PreCheck: pj, ID: run.ID})
			}
		}
	case CheckA:
		passed, res, err = evalA(ctx, tx, q, deps)
	default:
		passed, res, err = evalB(ctx, q, run.StartedAt, now)
	}
	if err != nil {
		return LaunchCheckpoint{}, err
	}
	rj, err := json.Marshal(res)
	if err != nil {
		return LaunchCheckpoint{}, fmt.Errorf("mã hóa kết quả mốc: %w", err)
	}
	if _, err := q.InsertLaunchCheckpoint(ctx, store.InsertLaunchCheckpointParams{
		TenantID: run.TenantID, RunID: run.ID, Key: key, Passed: passed, EvaluatedAt: now.UTC(), Result: rj,
	}); err != nil {
		return LaunchCheckpoint{}, fmt.Errorf("ghi mốc %s: %w", key, err)
	}
	return LaunchCheckpoint{Key: key, Passed: passed, EvaluatedAt: now.UTC(), Result: decodeMap(rj)}, nil
}

// evalReadiness: báo cáo sẵn sàng (Task 269) không có mục fail.
func evalReadiness(ctx context.Context, tx pgx.Tx, deps LaunchDeps, now time.Time) (bool, map[string]any, error) {
	r, err := LaunchReadiness(ctx, tx, deps.DB, now)
	if err != nil {
		return false, nil, err
	}
	failed := []string{}
	for _, it := range r.Items {
		if it.Status == ReadinessFail {
			failed = append(failed, it.Key)
		}
	}
	return r.Fail == 0, map[string]any{"fail": r.Fail, "warn": r.Warn, "failedKeys": failed}, nil
}

// evalA: mọi kho active có phiên mở sổ đã đăng và CheckOpening.OK; không có kho active thì không đạt.
func evalA(ctx context.Context, tx pgx.Tx, q *store.Queries, deps LaunchDeps) (bool, map[string]any, error) {
	if deps.CheckOpening == nil {
		return false, nil, fmt.Errorf("mốc A: %w", ErrNotImplemented)
	}
	whs, err := q.LaunchActiveWarehouses(ctx)
	if err != nil {
		return false, nil, fmt.Errorf("đọc kho và phiên mở sổ: %w", err)
	}
	notPosted, mismatch := 0, 0
	for _, w := range whs {
		if w.StocktakeID == uuid.Nil {
			notPosted++
			continue
		}
		ok, err := deps.CheckOpening(ctx, tx, w.StocktakeID)
		if err != nil {
			return false, nil, fmt.Errorf("kiểm lại phiên mở sổ: %w", err)
		}
		if !ok {
			mismatch++
		}
	}
	return len(whs) > 0 && notPosted == 0 && mismatch == 0, map[string]any{
		"warehousesActive": len(whs), "warehousesNotPosted": notPosted, "warehousesMismatch": mismatch,
	}, nil
}

// evalB: năm việc trong [started_at, now]; lượt chưa bắt đầu thì thiếu cả năm.
func evalB(ctx context.Context, q *store.Queries, started pgtype.Timestamptz, now time.Time) (bool, map[string]any, error) {
	missing := []string{"chat_order_confirmed", "web_order", "label_printed", "carrier_shipment", "cancelled_order"}
	if started.Valid {
		s, err := q.LaunchSmoke(ctx, store.LaunchSmokeParams{FromAt: started.Time, ToAt: now.UTC()})
		if err != nil {
			return false, nil, fmt.Errorf("đọc năm việc trước khi mở bán: %w", err)
		}
		missing = missing[:0]
		for _, c := range []struct {
			ok   bool
			code string
		}{
			{s.ChatOrderConfirmed, "chat_order_confirmed"},
			{s.WebOrder, "web_order"},
			{s.LabelPrinted, "label_printed"},
			{s.CarrierShipment, "carrier_shipment"},
			{s.CancelledOrder, "cancelled_order"},
		} {
			if !c.ok {
				missing = append(missing, c.code)
			}
		}
	}
	return len(missing) == 0, map[string]any{"missing": missing}, nil
}

// autoCheck chạy kiểm tự động của bước no khi bấm "xong"; bước không có kiểm (1, 3) đạt, không result.
func autoCheck(ctx context.Context, tx pgx.Tx, q *store.Queries, deps LaunchDeps, run runRow, no int, now time.Time,
) (bool, map[string]any, error) {
	since := now
	if run.StartedAt.Valid {
		since = run.StartedAt.Time
	}
	switch no {
	case 2, 6:
		key := CheckA
		if no == 6 {
			key = CheckB
		}
		cp, err := recordCheckpoint(ctx, tx, q, deps, run, key, now)
		if err != nil {
			return false, nil, err
		}
		return cp.Passed, cp.Result, nil
	case 4:
		c, err := q.LaunchCarrierWebhooks(ctx, since.UTC())
		if err != nil {
			return false, nil, fmt.Errorf("kiểm webhook hãng: %w", err)
		}
		return c.Accounts > 0 && c.WithoutShipment == 0 && c.WithoutWebhook == 0, map[string]any{
			"accounts": c.Accounts, "withoutShipment": c.WithoutShipment, "withoutWebhook": c.WithoutWebhook,
		}, nil
	case 5:
		return evalInbox(ctx, tx, q, since)
	}
	return true, nil, nil
}

// evalInbox (bước 5): mọi Page Facebook đang bán có send_mode enabled với live_since trong lượt, và dòng audit
// channel.go_live (đường mở gửi đòi oldToolAutomationsOff = true, Task 267) sau mốc bắt đầu. Không có Page đang bán thì
// không đạt (muốn bỏ thì chọn skipped).
func evalInbox(ctx context.Context, tx pgx.Tx, q *store.Queries, since time.Time) (bool, map[string]any, error) {
	pages, err := q.LaunchSellingPages(ctx, since.UTC())
	if err != nil {
		return false, nil, fmt.Errorf("đọc Page đang bán: %w", err)
	}
	notLive, noAudit := 0, 0
	for _, p := range pages {
		if !p.Live.Valid || !p.Live.Bool {
			notLive++
			continue
		}
		recs, err := identity.ListEntityAudit(ctx, tx, entityChannelAccount, p.ID.String())
		if err != nil {
			return false, nil, fmt.Errorf("đọc audit mở gửi: %w", err)
		}
		if !slices.ContainsFunc(recs, func(r identity.AuditRecord) bool {
			return r.Action == "channel.go_live" && !r.CreatedAt.Before(since)
		}) {
			noAudit++
		}
	}
	return len(pages) > 0 && notLive == 0 && noAudit == 0, map[string]any{
		"pages": len(pages), "notLive": notLive, "withoutOldToolOff": noAudit,
	}, nil
}
