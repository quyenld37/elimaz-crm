package reporting

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/reporting/internal/store"
	"elimaz.com.vn/crm/internal/platform/db"
)

// Sổ đêm mở: bảy bước có bấm giờ, hai mốc đi/dừng (A sau bước 2, B sau bước 6), một người quyết, điểm không quay lại là
// bước 7 (MO04, MO05, Q10, Q25; kế hoạch M7, Task 270). Mọi hàm chạy trong transaction tenant của bên gọi; hàm ghi khóa
// dòng launch_runs trước (ADR-46 nhóm 12a), rồi launch_steps. Hàm có thể chạy lại trong db.RetryTx: không giữ trạng thái.

// Chế độ, trạng thái, mốc.
const (
	LaunchDrill = "drill"
	LaunchLive  = "live"

	LaunchPlanned   = "planned"
	LaunchRunning   = "running"
	LaunchStopped   = "stopped"
	LaunchCompleted = "completed"

	StepPending = "pending"
	StepRunning = "running"
	StepDone    = "done"
	StepFailed  = "failed"
	StepSkipped = "skipped"

	CheckReadiness = "readiness"
	CheckA         = "A"
	CheckB         = "B"

	DecisionGo   = "go"
	DecisionStop = "stop"
)

// launchCheckFresh: mốc A, B phải được đánh giá đạt trong chừng này trước khi mở bán.
const launchCheckFresh = 30 * time.Minute

// entityChannelAccount là EntityType audit của Page (channel.EntityAccount); reporting không nhập channel.
const entityChannelAccount = "channel_account"

// stepTemplate là một bước mẫu (06 mục 5): khóa, phút dự kiến. Tổng bảy bước 240.
type stepTemplate struct {
	key     string
	minutes int
}

func launchStepTemplates() [7]stepTemplate {
	return [7]stepTemplate{
		{"web_checkout_maintenance", 10},
		{"opening_count", 120},
		{"publish_and_switch_web", 30},
		{"carrier_webhooks", 30},
		{"inbox_live", 15},
		{"smoke_checklist", 30},
		{"open_sales", 5},
	}
}

// LaunchDeps là phần bên ngoài module mà đêm mở cần: DB cho báo cáo sẵn sàng (observability); CheckOpening do lớp nối
// đưa vào từ inventory.CheckOpening (reporting không nhập inventory) trả phiên mở sổ đã đăng có khớp sổ không.
type LaunchDeps struct {
	DB           *db.DB
	CheckOpening func(ctx context.Context, tx pgx.Tx, stocktakeID uuid.UUID) (bool, error)
}

// LaunchStep là một bước của lượt chạy. ActualMinutes, DeltaMinutes chỉ có khi bước đã kết thúc.
type LaunchStep struct {
	No                          int
	Key, Status                 string
	PlannedMinutes              int
	StartedAt, FinishedAt       *time.Time
	ActualMinutes, DeltaMinutes *int
	Note                        string
	ActorID                     uuid.UUID
	ActorName                   string
	Result                      map[string]any
}

// LaunchCheckpoint là lần đánh giá mốc. Result chỉ có mã và số đếm.
type LaunchCheckpoint struct {
	Key         string
	Passed      bool
	EvaluatedAt time.Time
	Result      map[string]any
}

// LaunchRun là một lượt chạy đêm mở kèm bước và lần đánh giá mới nhất của từng mốc.
type LaunchRun struct {
	ID                                                      uuid.UUID
	Mode, Status                                            string
	PlannedStartAt                                          time.Time
	PlannedWindowMinutes                                    int
	DeciderID                                               uuid.UUID
	DeciderName                                             string
	StartedAt, FinishedAt, PointOfNoReturnAt, WatchClosedAt *time.Time
	StopReason                                              string
	ActualMinutes                                           *int
	Steps                                                   []LaunchStep
	Checkpoints                                             []LaunchCheckpoint
	DrillPassed                                             bool
	Version                                                 int
	CreatedAt                                               time.Time
}

// CreateLaunchInput là yêu cầu tạo lượt.
type CreateLaunchInput struct {
	Mode           string
	PlannedStartAt time.Time
	WindowMinutes  int
	DeciderID      uuid.UUID
}

type runRow = store.LockLaunchRunRow

// CreateLaunchRun tạo lượt `planned` với bảy bước `pending`. Người quyết phải là nhân viên active có
// reporting.launch.decide (ErrDeciderInvalid); đang có lượt running → ErrRunInProgress; lượt live khi đã có live hoàn
// tất → ErrLiveAlreadyCompleted.
func CreateLaunchRun(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, in CreateLaunchInput, by uuid.UUID, now time.Time,
) (LaunchRun, error) {
	if (in.Mode != LaunchDrill && in.Mode != LaunchLive) || in.WindowMinutes < 1 || in.WindowMinutes > 1440 {
		return LaunchRun{}, ErrBadParams
	}
	ok, err := identity.StaffHas(ctx, tx, in.DeciderID, "reporting.launch.decide")
	if err != nil {
		return LaunchRun{}, fmt.Errorf("kiểm người quyết: %w", err)
	}
	if !ok {
		return LaunchRun{}, ErrDeciderInvalid
	}
	q := store.New(tx)
	if err := checkNoOtherRun(ctx, q, in.Mode == LaunchLive); err != nil {
		return LaunchRun{}, err
	}
	id, err := q.InsertLaunchRun(ctx, store.InsertLaunchRunParams{
		TenantID: tenantID, Mode: in.Mode, PlannedStartAt: in.PlannedStartAt.UTC(),
		PlannedWindowMinutes: int32(in.WindowMinutes),
		DeciderUserID:        in.DeciderID, CreatedBy: by, CreatedAt: now.UTC(),
	})
	if err != nil {
		return LaunchRun{}, fmt.Errorf("tạo lượt chạy đêm mở: %w", err)
	}
	for i, s := range launchStepTemplates() {
		if err := q.InsertLaunchStep(ctx, store.InsertLaunchStepParams{
			TenantID: tenantID, RunID: id, StepNo: int32(i + 1), Key: s.key, PlannedMinutes: int32(s.minutes), //nolint:gosec // G115: 1..7, ≤ 120
		}); err != nil {
			return LaunchRun{}, fmt.Errorf("tạo bước %d: %w", i+1, err)
		}
	}
	return GetLaunchRun(ctx, tx, id)
}

func checkNoOtherRun(ctx context.Context, q *store.Queries, live bool) error {
	n, err := q.CountRunningLaunch(ctx)
	if err != nil {
		return fmt.Errorf("đếm lượt đang chạy: %w", err)
	}
	if n > 0 {
		return ErrRunInProgress
	}
	if live {
		c, err := q.CountLiveCompleted(ctx)
		if err != nil {
			return fmt.Errorf("đếm lượt live hoàn tất: %w", err)
		}
		if c > 0 {
			return ErrLiveAlreadyCompleted
		}
	}
	return nil
}

// GetLaunchRun đọc một lượt; không có (hay tenant khác) → ErrRunNotFound.
func GetLaunchRun(ctx context.Context, tx pgx.Tx, id uuid.UUID) (LaunchRun, error) {
	r, err := store.New(tx).GetLaunchRunRow(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return LaunchRun{}, ErrRunNotFound
	}
	if err != nil {
		return LaunchRun{}, fmt.Errorf("đọc lượt chạy đêm mở: %w", err)
	}
	out, err := assembleRuns(ctx, tx, []runView{viewOf(store.ListLaunchRunRowsRow(r))})
	if err != nil {
		return LaunchRun{}, err
	}
	return out[0], nil
}

// ListLaunchRuns trả tối đa limit lượt, mới nhất trước, sau con trỏ after (uuid.Nil: trang đầu); next khác uuid.Nil khi
// còn trang sau (gửi lại làm after).
func ListLaunchRuns(ctx context.Context, tx pgx.Tx, after uuid.UUID, limit int) (runs []LaunchRun, next uuid.UUID, err error) {
	if limit < 1 || limit > 200 {
		return nil, uuid.Nil, ErrBadParams
	}
	rows, err := store.New(tx).ListLaunchRunRows(ctx, store.ListLaunchRunRowsParams{After: after, RowLimit: int32(limit + 1)})
	if err != nil {
		return nil, uuid.Nil, fmt.Errorf("đọc danh sách lượt chạy đêm mở: %w", err)
	}
	if len(rows) > limit {
		rows = rows[:limit]
		next = rows[limit-1].ID
	}
	views := make([]runView, len(rows))
	for i, r := range rows {
		views[i] = viewOf(r)
	}
	runs, err = assembleRuns(ctx, tx, views)
	if err != nil {
		return nil, uuid.Nil, err
	}
	return runs, next, nil
}

// StartLaunchStep bắt đầu bước no (theo thứ tự: bước n−1 phải done hay skipped). Bước 1 chuyển lượt sang running (đang
// có lượt running khác → ErrRunInProgress). Bước failed bắt đầu lại được (giữ mốc bắt đầu đầu tiên). Lượt đã dừng hay hoàn
// tất → ErrRunClosed.
func StartLaunchStep(ctx context.Context, tx pgx.Tx, id uuid.UUID, no int, actor uuid.UUID, now time.Time) (LaunchRun, error) {
	if no < 1 || no > 7 {
		return LaunchRun{}, ErrBadParams
	}
	q := store.New(tx)
	run, steps, err := lockOpenRun(ctx, q, id)
	if err != nil {
		return LaunchRun{}, err
	}
	if err := startStep(ctx, q, run, steps, no, actor, now); err != nil {
		return LaunchRun{}, err
	}
	return GetLaunchRun(ctx, tx, id)
}

func startStep(ctx context.Context, q *store.Queries, run runRow, steps map[int]string, no int, actor uuid.UUID, now time.Time) error {
	if st := steps[no]; st != StepPending && st != StepFailed {
		return ErrStepOutOfOrder
	}
	if no > 1 && steps[no-1] != StepDone && steps[no-1] != StepSkipped {
		return ErrStepOutOfOrder
	}
	if run.Status == LaunchPlanned {
		if err := checkNoOtherRun(ctx, q, false); err != nil {
			return err
		}
		if _, err := q.StartLaunchRun(ctx, store.StartLaunchRunParams{Now: tsz(now), ID: run.ID}); err != nil {
			return mapRunUnique(err, "bắt đầu lượt chạy")
		}
	}
	if _, err := q.StartLaunchStep(ctx, store.StartLaunchStepParams{Now: now.UTC(), ActorID: pgUUID(actor), RunID: run.ID, StepNo: int32(no)}); err != nil { //nolint:gosec // G115: 1..7
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrStepOutOfOrder
		}
		return fmt.Errorf("bắt đầu bước %d: %w", no, err)
	}
	return nil
}

// FinishLaunchStep kết thúc bước no với outcome (done, failed, skipped). Bước có kiểm tự động (2: mốc A; 4: hãng; 5:
// Inbox; 6: mốc B) chạy kiểm khi outcome done và lưu result; kiểm không đạt → bước failed (không phải lỗi). Bước 2, 6, 7
// không bỏ qua được (ErrStepNotSkippable); bước 7 còn lại chỉ xong qua OpenSales (ErrBadParams).
func FinishLaunchStep(ctx context.Context, tx pgx.Tx, deps LaunchDeps, id uuid.UUID, no int, outcome, note string,
	actor uuid.UUID, now time.Time,
) (LaunchRun, error) {
	if no < 1 || no > 7 || (outcome != StepDone && outcome != StepFailed && outcome != StepSkipped) {
		return LaunchRun{}, ErrBadParams
	}
	if outcome == StepSkipped && (no == 2 || no == 6 || no == 7) {
		return LaunchRun{}, ErrStepNotSkippable
	}
	if no == 7 {
		return LaunchRun{}, ErrBadParams
	}
	q := store.New(tx)
	run, err := lockAndPrepareFinish(ctx, q, id, no, outcome, actor, now)
	if err != nil {
		return LaunchRun{}, err
	}
	outcome, result, err := judgeOutcome(ctx, tx, q, deps, run, no, outcome, now)
	if err != nil {
		return LaunchRun{}, err
	}
	rj, err := json.Marshal(result)
	if err != nil {
		return LaunchRun{}, fmt.Errorf("mã hóa kết quả bước: %w", err)
	}
	if _, err := q.FinishLaunchStep(ctx, store.FinishLaunchStepParams{
		Status: outcome, Now: now.UTC(), Note: pgtype.Text{String: strings.TrimSpace(note), Valid: strings.TrimSpace(note) != ""},
		ActorID: pgUUID(actor), Result: rj, RunID: id, StepNo: int32(no),
	}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return LaunchRun{}, ErrStepOutOfOrder
		}
		return LaunchRun{}, fmt.Errorf("kết thúc bước %d: %w", no, err)
	}
	return GetLaunchRun(ctx, tx, id)
}

// lockAndPrepareFinish khóa lượt (đang mở) rồi kiểm bước no kết thúc được: bước phải đang chạy; bước chưa bắt đầu chỉ bỏ
// qua được (bắt đầu rồi kết thúc cùng lúc).
func lockAndPrepareFinish(ctx context.Context, q *store.Queries, id uuid.UUID, no int, outcome string, actor uuid.UUID,
	now time.Time,
) (runRow, error) {
	run, steps, err := lockOpenRun(ctx, q, id)
	switch {
	case err != nil:
	case steps[no] == StepPending && outcome == StepSkipped:
		err = startStep(ctx, q, run, steps, no, actor, now)
	case steps[no] != StepRunning:
		err = ErrStepOutOfOrder
	}
	return run, err
}

// judgeOutcome: outcome done chạy kiểm tự động của bước; kiểm không đạt → failed. Trả outcome cuối và result.
func judgeOutcome(ctx context.Context, tx pgx.Tx, q *store.Queries, deps LaunchDeps, run runRow, no int, outcome string,
	now time.Time,
) (string, map[string]any, error) {
	result := map[string]any{}
	if outcome != StepDone {
		return outcome, result, nil
	}
	passed, res, err := autoCheck(ctx, tx, q, deps, run, no, now)
	if err != nil {
		return "", nil, err
	}
	if res != nil {
		result = res
	}
	if !passed {
		outcome = StepFailed
	}
	return outcome, result, nil
}

// DecideLaunchRun cho người quyết của lượt đi (go, chỉ để audit) hay dừng (stop, kèm lý do: lượt stopped, website và nhân viên
// tiếp tục như hôm trước theo sổ tay). Người khác → ErrNotDecider (kiểm trước ErrRunClosed).
func DecideLaunchRun(ctx context.Context, tx pgx.Tx, id, actor uuid.UUID, decision, reason string, now time.Time) (LaunchRun, error) {
	reason = strings.TrimSpace(reason)
	if (decision != DecisionGo && decision != DecisionStop) || (decision == DecisionStop && reason == "") {
		return LaunchRun{}, ErrBadParams
	}
	q := store.New(tx)
	if _, _, err := lockForDecider(ctx, q, id, actor); err != nil {
		return LaunchRun{}, err
	}
	if decision == DecisionStop {
		if _, err := q.StopLaunchRun(ctx, store.StopLaunchRunParams{Reason: pgtype.Text{String: reason, Valid: true}, Now: tsz(now), ID: id}); err != nil {
			return LaunchRun{}, fmt.Errorf("dừng lượt chạy: %w", err)
		}
	}
	return GetLaunchRun(ctx, tx, id)
}

// OpenSales là điểm không quay lại: chỉ người quyết (ErrNotDecider); lượt phải đang chạy, bước 1–6 done hay skipped, mốc A
// và B có lần đánh giá đạt mới nhất (ErrCheckpointNotPassed) trong 30 phút qua (ErrCheckpointStale). Lượt live ghi
// point_of_no_return_at; lượt drill chỉ hoàn tất. Lượt live khác đã hoàn tất → ErrLiveAlreadyCompleted.
func OpenSales(ctx context.Context, tx pgx.Tx, id, actor uuid.UUID, now time.Time) (LaunchRun, error) {
	q := store.New(tx)
	run, steps, err := lockForDecider(ctx, q, id, actor)
	if err != nil {
		return LaunchRun{}, err
	}
	if run.Status != LaunchRunning {
		return LaunchRun{}, ErrStepOutOfOrder
	}
	for no := 1; no <= 6; no++ {
		if steps[no] != StepDone && steps[no] != StepSkipped {
			return LaunchRun{}, ErrStepOutOfOrder
		}
	}
	cps, err := latestCheckpoints(ctx, q, []uuid.UUID{id})
	if err != nil {
		return LaunchRun{}, err
	}
	stale := false
	for _, key := range []string{CheckA, CheckB} {
		c, ok := cps[id][key]
		if !ok || !c.Passed {
			return LaunchRun{}, ErrCheckpointNotPassed
		}
		if now.Truncate(time.Microsecond).Sub(c.EvaluatedAt) > launchCheckFresh {
			stale = true
		}
	}
	if stale {
		return LaunchRun{}, ErrCheckpointStale
	}
	if _, err := q.CompleteLaunchStepSeven(ctx, store.CompleteLaunchStepSevenParams{Now: now.UTC(), ActorID: pgUUID(actor), RunID: id}); err != nil {
		return LaunchRun{}, fmt.Errorf("hoàn tất bước mở bán: %w", err)
	}
	var por pgtype.Timestamptz
	if run.Mode == LaunchLive {
		por = tsz(now)
	}
	if _, err := q.CompleteLaunchRun(ctx, store.CompleteLaunchRunParams{Now: tsz(now), PointOfNoReturnAt: por, ID: id}); err != nil {
		return LaunchRun{}, mapRunUnique(err, "hoàn tất lượt chạy")
	}
	return GetLaunchRun(ctx, tx, id)
}

// lockRun khóa dòng lượt rồi các bước của nó (ADR-46); trả trạng thái từng bước.
func lockRun(ctx context.Context, q *store.Queries, id uuid.UUID) (runRow, map[int]string, error) {
	run, err := q.LockLaunchRun(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return runRow{}, nil, ErrRunNotFound
	}
	if err != nil {
		return runRow{}, nil, fmt.Errorf("khóa lượt chạy: %w", err)
	}
	rows, err := q.LockLaunchSteps(ctx, id)
	if err != nil {
		return runRow{}, nil, fmt.Errorf("khóa bước của lượt: %w", err)
	}
	steps := make(map[int]string, len(rows))
	for _, r := range rows {
		steps[int(r.StepNo)] = r.Status
	}
	return run, steps, nil
}

// lockOpenRun như lockRun, thêm: lượt đã dừng hay hoàn tất → ErrRunClosed.
func lockOpenRun(ctx context.Context, q *store.Queries, id uuid.UUID) (runRow, map[int]string, error) {
	run, steps, err := lockRun(ctx, q, id)
	if err == nil && (run.Status == LaunchStopped || run.Status == LaunchCompleted) {
		err = ErrRunClosed
	}
	return run, steps, err
}

// lockForDecider như lockOpenRun, thêm: chỉ người quyết (ErrNotDecider, kiểm trước ErrRunClosed để người lạ không biết
// trạng thái lượt).
func lockForDecider(ctx context.Context, q *store.Queries, id, actor uuid.UUID) (runRow, map[int]string, error) {
	run, steps, err := lockRun(ctx, q, id)
	switch {
	case err != nil:
	case run.DeciderUserID != actor:
		err = ErrNotDecider
	case run.Status == LaunchStopped || run.Status == LaunchCompleted:
		err = ErrRunClosed
	}
	return run, steps, err
}

// mapRunUnique đổi vi phạm chỉ số duy nhất của lượt sang lỗi nghiệp vụ.
func mapRunUnique(err error, what string) error {
	var pe *pgconn.PgError
	if errors.As(err, &pe) && pe.Code == "23505" {
		switch pe.ConstraintName {
		case "launch_runs_one_running":
			return ErrRunInProgress
		case "launch_runs_one_live_completed":
			return ErrLiveAlreadyCompleted
		}
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrRunClosed
	}
	return fmt.Errorf("%s: %w", what, err)
}

func tsz(t time.Time) pgtype.Timestamptz { return pgtype.Timestamptz{Time: t.UTC(), Valid: true} }

func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: id != uuid.Nil} }

// runView là phần chung của một dòng lượt chạy (đọc một, đọc danh sách).
type runView struct {
	ID                                            uuid.UUID
	Mode, Status                                  string
	PlannedStartAt                                time.Time
	Window                                        int32
	DeciderID                                     uuid.UUID
	DeciderName                                   string
	StartedAt, FinishedAt, PointOfNoReturn, Watch pgtype.Timestamptz
	StopReason                                    pgtype.Text
	Version                                       int32
	CreatedAt                                     time.Time
}

// viewOf đổi dòng danh sách; dòng đọc một có cùng cột nên đổi kiểu thẳng.
func viewOf(r store.ListLaunchRunRowsRow) runView {
	return runView{
		r.ID, r.Mode, r.Status, r.PlannedStartAt, r.PlannedWindowMinutes, r.DeciderUserID, r.DeciderName,
		r.StartedAt, r.FinishedAt, r.PointOfNoReturnAt, r.WatchClosedAt, r.StopReason, r.Version, r.CreatedAt,
	}
}

func optTime(t pgtype.Timestamptz) (out *time.Time) {
	if t.Valid {
		u := t.Time.UTC()
		out = &u
	}
	return out
}

func minutesBetween(a, b *time.Time) *int {
	if a == nil || b == nil || b.Before(*a) {
		return nil
	}
	m := int(b.Sub(*a) / time.Minute)
	return &m
}

func decodeMap(b []byte) map[string]any {
	m := map[string]any{}
	if len(b) > 0 {
		_ = json.Unmarshal(b, &m) // cột do chính module ghi; hỏng thì trả map rỗng
	}
	return m
}

// latestCheckpoints: run → mốc → lần đánh giá mới nhất.
func latestCheckpoints(ctx context.Context, q *store.Queries, ids []uuid.UUID) (map[uuid.UUID]map[string]LaunchCheckpoint, error) {
	rows, err := q.LatestLaunchCheckpoints(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc mốc đi/dừng: %w", err)
	}
	out := map[uuid.UUID]map[string]LaunchCheckpoint{}
	for _, r := range rows {
		if out[r.RunID] == nil {
			out[r.RunID] = map[string]LaunchCheckpoint{}
		}
		out[r.RunID][r.Key] = LaunchCheckpoint{Key: r.Key, Passed: r.Passed, EvaluatedAt: r.EvaluatedAt.UTC(), Result: decodeMap(r.Result)}
	}
	return out, nil
}

// assembleRuns ghép bước và mốc vào các lượt (hai câu cho cả trang).
func assembleRuns(ctx context.Context, tx pgx.Tx, views []runView) ([]LaunchRun, error) {
	q := store.New(tx)
	ids := make([]uuid.UUID, len(views))
	for i, v := range views {
		ids[i] = v.ID
	}
	stepRows, err := q.ListLaunchStepRows(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc bước của lượt chạy: %w", err)
	}
	cps, err := latestCheckpoints(ctx, q, ids)
	if err != nil {
		return nil, err
	}
	steps := map[uuid.UUID][]LaunchStep{}
	for _, s := range stepRows {
		st := LaunchStep{
			No: int(s.StepNo), Key: s.Key, Status: s.Status, PlannedMinutes: int(s.PlannedMinutes),
			StartedAt: optTime(s.StartedAt), FinishedAt: optTime(s.FinishedAt), Note: s.Note.String,
			ActorID: s.ActorID.Bytes, ActorName: s.ActorName, Result: decodeMap(s.Result),
		}
		if st.FinishedAt != nil {
			st.ActualMinutes = minutesBetween(st.StartedAt, st.FinishedAt)
			if st.ActualMinutes != nil {
				d := *st.ActualMinutes - st.PlannedMinutes
				st.DeltaMinutes = &d
			}
		}
		steps[s.RunID] = append(steps[s.RunID], st)
	}
	out := make([]LaunchRun, len(views))
	for i, v := range views {
		r := LaunchRun{
			ID: v.ID, Mode: v.Mode, Status: v.Status, PlannedStartAt: v.PlannedStartAt.UTC(), PlannedWindowMinutes: int(v.Window),
			DeciderID: v.DeciderID, DeciderName: v.DeciderName, StartedAt: optTime(v.StartedAt), FinishedAt: optTime(v.FinishedAt),
			PointOfNoReturnAt: optTime(v.PointOfNoReturn), WatchClosedAt: optTime(v.Watch), StopReason: v.StopReason.String,
			Steps: steps[v.ID], Checkpoints: []LaunchCheckpoint{}, Version: int(v.Version), CreatedAt: v.CreatedAt.UTC(),
		}
		r.ActualMinutes = minutesBetween(r.StartedAt, r.FinishedAt)
		r.DrillPassed = r.Mode == LaunchDrill && r.Status == LaunchCompleted && r.ActualMinutes != nil &&
			*r.ActualMinutes <= r.PlannedWindowMinutes
		for _, key := range []string{CheckReadiness, CheckA, CheckB} {
			if c, ok := cps[v.ID][key]; ok {
				r.Checkpoints = append(r.Checkpoints, c)
			}
		}
		out[i] = r
	}
	return out, nil
}
