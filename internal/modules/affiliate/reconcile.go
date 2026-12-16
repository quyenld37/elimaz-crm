package affiliate

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/queue"
)

func fieldcrypt_aad(tenant uuid.UUID, col string, row uuid.UUID) fieldcrypt.AAD { //nolint:revive // tên nêu rõ việc
	return fieldcrypt.AAD{TenantID: tenant, Table: profileTable, Column: col, RowID: row}
}

// Finding là một chỗ lệch của đối soát (chỉ mã và số).
type Finding struct {
	Check string    `json:"check"`
	RefID uuid.UUID `json:"refId"`
	Got   int64     `json:"got"`
	Want  int64     `json:"want"`
}

// ReconcileRun là kết quả một lần đối soát.
type ReconcileRun struct {
	ID       uuid.UUID
	RanAt    time.Time
	Ok       bool
	Findings []Finding
}

// Reconcile đối soát sổ với hoa hồng và kỳ chi (05 mục 4 điểm 10); lệch → khóa kỳ chi và xếp lệnh cảnh báo. Không tự mở khóa.
func (w Writer) Reconcile(ctx context.Context, tx pgx.Tx, tenant uuid.UUID, now time.Time) (ReconcileRun, error) {
	q := store.New(tx)
	rows, err := q.ReconcileFindings(ctx)
	if err != nil {
		return ReconcileRun{}, fmt.Errorf("đối soát sổ CTV: %w", err)
	}
	fs := make([]Finding, 0, len(rows))
	for _, r := range rows {
		fs = append(fs, Finding{Check: r.CheckCode, RefID: r.RefID, Got: r.Got, Want: r.Want})
	}
	b, _ := json.Marshal(fs)
	run, err := q.InsertReconcileRun(ctx, store.InsertReconcileRunParams{Now: now, Ok: len(fs) == 0, Findings: b})
	if err != nil {
		return ReconcileRun{}, fmt.Errorf("ghi lần đối soát: %w", err)
	}
	out := ReconcileRun{ID: run.ID, RanAt: run.RanAt, Ok: run.Ok, Findings: fs}
	if out.Ok {
		return out, nil
	}
	s, v, err := LoadSettings(ctx, tx)
	if err != nil {
		return ReconcileRun{}, err
	}
	if !s.PayoutsLocked {
		s.PayoutsLocked = true
		if err := w.putSettings(ctx, tx, v, s, Actor{TenantID: tenant}); err != nil {
			return ReconcileRun{}, err
		}
	}
	if w.Queue != nil {
		if _, _, err := w.Queue.Enqueue(ctx, tx, reconcileAlertKind(), queue.NewJob{
			TenantID: &tenant, DedupeKey: "affiliate-reconcile:" + run.ID.String(), Payload: alertPayload{RunID: run.ID, Findings: len(fs)},
		}); err != nil {
			return ReconcileRun{}, fmt.Errorf("xếp lệnh cảnh báo: %w", err)
		}
	}
	return out, nil
}

// ListReconcileRuns trả các lần đối soát gần nhất.
func ListReconcileRuns(ctx context.Context, tx pgx.Tx) ([]ReconcileRun, error) {
	rows, err := store.New(tx).ListReconcileRuns(ctx)
	if err != nil {
		return nil, fmt.Errorf("đọc lần đối soát: %w", err)
	}
	out := make([]ReconcileRun, 0, len(rows))
	for _, r := range rows {
		run := ReconcileRun{ID: r.ID, RanAt: r.RanAt, Ok: r.Ok, Findings: []Finding{}}
		_ = json.Unmarshal(r.Findings, &run.Findings)
		out = append(out, run)
	}
	return out, nil
}

type (
	// ReportRow là số liệu của một CTV trong khoảng.
	ReportRow = store.ReportByAffiliateRow
	// DayRow là lượt bấm, đơn theo ngày.
	DayRow = store.ReportByDayRow
)

// Report trả số liệu theo CTV và theo ngày trong [from, to); affiliateID nil: mọi CTV.
func Report(ctx context.Context, tx pgx.Tx, from, to time.Time, affiliateID *uuid.UUID) ([]ReportRow, []DayRow, error) {
	if !to.After(from) || to.Sub(from) > 366*24*time.Hour {
		return nil, nil, invalid("range")
	}
	q := store.New(tx)
	rows, err := q.ReportByAffiliate(ctx, store.ReportByAffiliateParams{FromAt: from, ToAt: to, AffiliateID: affiliateID})
	if err != nil {
		return nil, nil, fmt.Errorf("báo cáo CTV: %w", err)
	}
	days, err := q.ReportByDay(ctx, store.ReportByDayParams{FromAt: from, ToAt: to, AffiliateID: affiliateID})
	if err != nil {
		return nil, nil, fmt.Errorf("báo cáo theo ngày: %w", err)
	}
	return rows, days, nil
}

// FunnelRow là đơn qua CTV đi tới đâu trong khoảng, kèm số của cả shop để so.
type FunnelRow = store.ReportFunnelRow

// Funnel trả đơn qua CTV ghi nhận trong [from, to) đi tới đâu (không hủy, giao xong, giữ hàng) và đơn, doanh thu đã
// giao của cả shop cùng khoảng.
func Funnel(ctx context.Context, tx pgx.Tx, from, to time.Time) (FunnelRow, error) {
	out, err := store.New(tx).ReportFunnel(ctx, store.ReportFunnelParams{FromAt: from, ToAt: to})
	if err != nil {
		return FunnelRow{}, fmt.Errorf("đơn qua CTV đi tới đâu: %w", err)
	}
	return out, nil
}
