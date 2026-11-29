package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/go-faster/jx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/reporting"
)

// Sổ đêm mở: bảy bước, mốc đi/dừng, người quyết (MO04, MO05, Task M7-25 = 270). Handler mỏng: mọi việc ở
// reporting (launch.go, launch_checks.go); lỗi đổi mã ở errors_reports.go. Đường ghi qua refusableWrite: lỗi nghiệp vụ
// không lưu vào khóa chống trùng. Audit: entity "launch_run".

const launchRunEntity = "launch_run"

// launchDeps nối phần reporting không được nhập: kiểm lại phiên mở sổ của inventory (mốc A).
func (h *handler) launchDeps() reporting.LaunchDeps {
	return reporting.LaunchDeps{DB: h.d.DB, CheckOpening: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (bool, error) {
		c, err := inventory.CheckOpening(ctx, tx, id)
		return c.OK, err //nolint:wrapcheck // reporting bọc
	}}
}

func isReportsRefusal(err error) bool {
	_, _, ok := reportsError(err)
	return ok
}

// launchWrite chạy change trong refusableWrite, trả *gen.LaunchRun.
func (h *handler) launchWrite(ctx context.Context, status int, what string,
	change func(tx pgx.Tx, u identity.AuthUser) (reporting.LaunchRun, string, map[string]any, error),
) (*gen.LaunchRun, error) {
	out, err := h.refusableWrite(ctx, status, isReportsRefusal, what, func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		r, action, after, err := change(tx, u)
		if err != nil {
			return nil, err
		}
		return launchRunOut(r), h.audit(ctx, tx, u, action, launchRunEntity, r.ID, nil, after)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.LaunchRun), nil //nolint:forcetypeassert // change trên trả *gen.LaunchRun
}

// CreateLaunchRun (POST /api/v1/reports/launch-runs, reporting.launch.decide, Idempotency-Key) → 201.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateLaunchRun(ctx context.Context, req *gen.CreateLaunchRunRequest, _ gen.CreateLaunchRunParams) (gen.CreateLaunchRunRes, error) {
	return h.launchWrite(ctx, http.StatusCreated, "tạo lượt chạy đêm mở", func(tx pgx.Tx, u identity.AuthUser) (reporting.LaunchRun, string, map[string]any, error) {
		r, err := reporting.CreateLaunchRun(ctx, tx, u.TenantID, reporting.CreateLaunchInput{
			Mode: string(req.Mode), PlannedStartAt: req.PlannedStartAt, WindowMinutes: int(req.PlannedWindowMinutes), DeciderID: req.DeciderUserId,
		}, u.UserID, h.now())
		return r, "reporting.launch.create", map[string]any{"mode": r.Mode, "plannedWindowMinutes": r.PlannedWindowMinutes, "deciderUserId": r.DeciderID.String()}, err //nolint:wrapcheck // sentinel của reporting
	})
}

// ListLaunchRuns (GET /api/v1/reports/launch-runs, reporting.launch.read).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListLaunchRuns(ctx context.Context, params gen.ListLaunchRunsParams) (gen.ListLaunchRunsRes, error) {
	after, err := launchCursor(params.Cursor)
	if err != nil {
		return nil, err
	}
	var runs []reporting.LaunchRun
	var next uuid.UUID
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		runs, next, err = reporting.ListLaunchRuns(ctx, tx, after, int(params.Limit.Or(50)))
		return err //nolint:wrapcheck // sentinel của reporting
	}); err != nil {
		return nil, fmt.Errorf("đọc danh sách lượt chạy đêm mở: %w", err)
	}
	out := &gen.LaunchRunPage{Items: make([]gen.LaunchRun, len(runs))}
	for i := range runs {
		out.Items[i] = *launchRunOut(runs[i])
	}
	if next != uuid.Nil {
		out.NextCursor = gen.NewOptString(next.String())
	}
	return out, nil
}

// GetLaunchRun (GET /api/v1/reports/launch-runs/{id}, reporting.launch.read).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetLaunchRun(ctx context.Context, params gen.GetLaunchRunParams) (gen.GetLaunchRunRes, error) {
	var r reporting.LaunchRun
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		r, err = reporting.GetLaunchRun(ctx, tx, params.ID)
		return err //nolint:wrapcheck // sentinel của reporting
	}); err != nil {
		return nil, fmt.Errorf("đọc lượt chạy đêm mở: %w", err)
	}
	return launchRunOut(r), nil
}

// StartLaunchStep (POST …/steps/{no}/start, reporting.launch.run, Idempotency-Key).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) StartLaunchStep(ctx context.Context, params gen.StartLaunchStepParams) (gen.StartLaunchStepRes, error) {
	return h.launchWrite(ctx, http.StatusOK, "bắt đầu bước đêm mở", func(tx pgx.Tx, u identity.AuthUser) (reporting.LaunchRun, string, map[string]any, error) {
		r, err := reporting.StartLaunchStep(ctx, tx, params.ID, int(params.No), u.UserID, h.now())
		return r, "reporting.launch.step_start", map[string]any{"step": params.No}, err //nolint:wrapcheck // sentinel của reporting
	})
}

// FinishLaunchStep (POST …/steps/{no}/finish, reporting.launch.run, Idempotency-Key): bước có kiểm tự động chạy kiểm.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) FinishLaunchStep(ctx context.Context, req *gen.FinishLaunchStepRequest, params gen.FinishLaunchStepParams) (gen.FinishLaunchStepRes, error) {
	return h.launchWrite(ctx, http.StatusOK, "kết thúc bước đêm mở", func(tx pgx.Tx, u identity.AuthUser) (reporting.LaunchRun, string, map[string]any, error) {
		r, err := reporting.FinishLaunchStep(ctx, tx, h.launchDeps(), params.ID, int(params.No), string(req.Outcome), req.Note.Or(""), u.UserID, h.now())
		after := map[string]any{"step": params.No, "outcome": string(req.Outcome)}
		if err == nil && int(params.No) <= len(r.Steps) {
			after["status"] = r.Steps[params.No-1].Status
		}
		return r, "reporting.launch.step_finish", after, err //nolint:wrapcheck // sentinel của reporting
	})
}

// EvaluateLaunchCheckpoint (POST …/checkpoints/{key}/evaluate, reporting.launch.run, Idempotency-Key) → 200 lần đánh giá.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) EvaluateLaunchCheckpoint(ctx context.Context, params gen.EvaluateLaunchCheckpointParams) (gen.EvaluateLaunchCheckpointRes, error) {
	out, err := h.refusableWrite(ctx, http.StatusOK, isReportsRefusal, "đánh giá mốc đêm mở", func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		c, err := reporting.EvaluateLaunchCheckpoint(ctx, tx, h.launchDeps(), params.ID, string(params.Key), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của reporting
		}
		return launchCheckpointOut(c), h.audit(ctx, tx, u, "reporting.launch.checkpoint", launchRunEntity, params.ID, nil,
			map[string]any{"key": c.Key, "passed": c.Passed})
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.LaunchCheckpoint), nil //nolint:forcetypeassert // fn trên trả *gen.LaunchCheckpoint
}

// DecideLaunchRun (POST …/decision, reporting.launch.decide, Idempotency-Key): chỉ người quyết của lượt.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) DecideLaunchRun(ctx context.Context, req *gen.DecideLaunchRunRequest, params gen.DecideLaunchRunParams) (gen.DecideLaunchRunRes, error) {
	return h.launchWrite(ctx, http.StatusOK, "quyết đi hay dừng đêm mở", func(tx pgx.Tx, u identity.AuthUser) (reporting.LaunchRun, string, map[string]any, error) {
		r, err := reporting.DecideLaunchRun(ctx, tx, params.ID, u.UserID, string(req.Decision), req.Reason.Or(""), h.now())
		// lý do (văn bản tự do) chỉ nằm ở launch_runs.stop_reason, không vào audit
		return r, "reporting.launch.decision", map[string]any{"decision": string(req.Decision)}, err //nolint:wrapcheck // sentinel của reporting
	})
}

// OpenSales (POST …/open-sales, reporting.launch.decide, Idempotency-Key): điểm không quay lại.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) OpenSales(ctx context.Context, params gen.OpenSalesParams) (gen.OpenSalesRes, error) {
	return h.launchWrite(ctx, http.StatusOK, "mở bán", func(tx pgx.Tx, u identity.AuthUser) (reporting.LaunchRun, string, map[string]any, error) {
		r, err := reporting.OpenSales(ctx, tx, params.ID, u.UserID, h.now())
		return r, "reporting.launch.open_sales", map[string]any{"mode": r.Mode, "pointOfNoReturn": r.PointOfNoReturnAt != nil}, err //nolint:wrapcheck // sentinel của reporting
	})
}

// launchCursor đọc con trỏ trang (mã lượt cuối của trang trước); rỗng → trang đầu; không đúng dạng → ErrBadParams.
func launchCursor(c gen.OptString) (uuid.UUID, error) {
	s, ok := c.Get()
	if !ok {
		return uuid.Nil, nil
	}
	id, err := uuid.Parse(s)
	if err != nil || id == uuid.Nil {
		return uuid.Nil, reporting.ErrBadParams
	}
	return id, nil
}

func rawMap(m map[string]any) map[string]jx.Raw {
	out := make(map[string]jx.Raw, len(m))
	for k, v := range m {
		b, err := json.Marshal(v)
		if err != nil {
			continue // giá trị do module dựng từ số và mã: không lỗi
		}
		out[k] = jx.Raw(b)
	}
	return out
}

// optOf đổi con trỏ (nil: vắng) sang kiểu Opt của ogen bằng mk.
//
//nolint:ireturn // hàm chung cho mọi kiểu Opt của ogen
func optOf[T, O any](p *T, mk func(T) O) O {
	var none O
	if p == nil {
		return none
	}
	return mk(*p)
}

func minutesOpt(m int) gen.OptInt32 {
	return gen.NewOptInt32(int32(m)) //nolint:gosec // G115: phút của một lượt (≤ vài nghìn)
}

func launchCheckpointOut(c reporting.LaunchCheckpoint) *gen.LaunchCheckpoint {
	return &gen.LaunchCheckpoint{
		Key: gen.LaunchCheckpointKey(c.Key), Passed: c.Passed, EvaluatedAt: c.EvaluatedAt, Result: gen.LaunchCheckpointResult(rawMap(c.Result)),
	}
}

func launchRunOut(r reporting.LaunchRun) *gen.LaunchRun {
	out := &gen.LaunchRun{
		ID: r.ID, Mode: gen.LaunchMode(r.Mode), Status: gen.LaunchRunStatus(r.Status), PlannedStartAt: r.PlannedStartAt,
		PlannedWindowMinutes: int32(r.PlannedWindowMinutes), //nolint:gosec // G115: 1..1440
		Decider:              gen.Actor{ID: r.DeciderID, Name: r.DeciderName},
		StartedAt:            optOf(r.StartedAt, gen.NewOptDateTime), FinishedAt: optOf(r.FinishedAt, gen.NewOptDateTime),
		PointOfNoReturnAt: optOf(r.PointOfNoReturnAt, gen.NewOptDateTime),
		WatchClosedAt:     optOf(r.WatchClosedAt, gen.NewOptDateTime), ActualMinutes: optOf(r.ActualMinutes, minutesOpt),
		Steps: make([]gen.LaunchStep, len(r.Steps)), Checkpoints: make([]gen.LaunchCheckpoint, len(r.Checkpoints)),
		DrillPassed: r.DrillPassed, Version: int32(r.Version), CreatedAt: r.CreatedAt, //nolint:gosec // G115: số phiên bản
	}
	if r.StopReason != "" {
		out.StopReason = gen.NewOptString(r.StopReason)
	}
	for i, s := range r.Steps {
		st := gen.LaunchStep{
			No: int32(s.No), Key: s.Key, PlannedMinutes: int32(s.PlannedMinutes), Status: gen.LaunchStepStatus(s.Status), //nolint:gosec // G115: 1..7, ≤ 120
			StartedAt: optOf(s.StartedAt, gen.NewOptDateTime), FinishedAt: optOf(s.FinishedAt, gen.NewOptDateTime),
			ActualMinutes: optOf(s.ActualMinutes, minutesOpt), DeltaMinutes: optOf(s.DeltaMinutes, minutesOpt),
		}
		if s.Note != "" {
			st.Note = gen.NewOptString(s.Note)
		}
		if s.ActorID != uuid.Nil {
			st.Actor = gen.NewOptActor(gen.Actor{ID: s.ActorID, Name: s.ActorName})
		}
		if len(s.Result) > 0 {
			st.Result = gen.NewOptLaunchStepResult(gen.LaunchStepResult(rawMap(s.Result)))
		}
		out.Steps[i] = st
	}
	for i, c := range r.Checkpoints {
		out.Checkpoints[i] = *launchCheckpointOut(c)
	}
	return out
}
