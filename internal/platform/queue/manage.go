package queue

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/internal/store"
)

// Quản lý việc cần người xử lý (Task 12; spec 04 mục 5.1: màn "Sự kiện lỗi" xem, chạy lại hoặc bỏ). platform.jobs
// không RLS (spec 04 mục 11), nên mọi hàm ở đây nhận tenant của người gọi và lọc tường minh theo nó; tx phải là
// transaction tenancy.WithTenant của tenant đó (cùng transaction với audit và khóa chống trùng).

// Lỗi của phần quản lý việc.
var (
	// ErrJobNotFound: không có việc mang mã đó trong tenant của người gọi (việc của tenant khác cũng vậy).
	ErrJobNotFound = errors.New("queue: không có việc")
	// ErrJobState: việc không ở trạng thái cho phép thao tác (chạy lại: dead, in_doubt, expired; bỏ: dead, in_doubt).
	ErrJobState = errors.New("queue: trạng thái việc không cho phép thao tác này")
)

// AttentionStatuses là các trạng thái cần người xử lý (mặc định của ListAttention).
func AttentionStatuses() []string { return []string{StatusDead, StatusInDoubt, StatusExpired} }

// JobSummary là thông tin một việc cho người xem: không có payload, kết quả hay dấu vết.
type JobSummary struct {
	ID        uuid.UUID
	Kind      string
	Status    string
	Attempts  int
	LastError string
	CreatedAt time.Time
	// FinishedAt là lúc việc vào trạng thái kết thúc hiện tại (dead, in_doubt, expired, done); zero khi chưa kết thúc.
	FinishedAt time.Time
}

// ListAttention trả tối đa limit việc của tenant có trạng thái thuộc statuses (rỗng: AttentionStatuses), mới nhất trước.
func ListAttention(ctx context.Context, tx pgx.Tx, tenant uuid.UUID, statuses []string, limit int) ([]JobSummary, error) {
	if len(statuses) == 0 {
		statuses = AttentionStatuses()
	}
	rows, err := store.New(tx).ListAttentionJobs(ctx, store.ListAttentionJobsParams{
		TenantID: db.NullUUID(&tenant), Statuses: statuses, Lim: int32(min(max(limit, 0), maxInt32)),
	})
	if err != nil {
		return nil, fmt.Errorf("liệt kê việc cần xử lý: %w", err)
	}
	out := make([]JobSummary, 0, len(rows))
	for _, r := range rows {
		out = append(out, summary(store.LockTenantJobRow(r)))
	}
	return out, nil
}

// ActiveJob trả việc loại k của tenant còn chờ hay đang chạy (nhiều thì việc ghi sau cùng); ok false khi không có. Việc xong,
// quá hạn hay hỏng hẳn không tính.
func ActiveJob(ctx context.Context, tx pgx.Tx, tenant uuid.UUID, k Kind) (id uuid.UUID, ok bool, err error) {
	id, err = store.New(tx).FindActiveJob(ctx, store.FindActiveJobParams{TenantID: tenant, Kind: k.Name})
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, nil
	}
	if err != nil {
		return uuid.Nil, false, fmt.Errorf("tìm việc đang chạy %s: %w", k.Name, err)
	}
	return id, true, nil
}

// JobCounts là số việc của tenant theo từng trạng thái cần người xử lý; Total là tổng ba trạng thái.
type JobCounts struct {
	Total, Dead, InDoubt, Expired int
}

// CountAttention đếm việc của tenant theo ba trạng thái cần người xử lý (AttentionStatuses) bằng một câu, cho thẻ lọc
// màn Việc nền (Task 647). Chỉ đọc.
func CountAttention(ctx context.Context, tx pgx.Tx, tenant uuid.UUID) (JobCounts, error) {
	rows, err := store.New(tx).CountAttentionJobs(ctx, store.CountAttentionJobsParams{
		TenantID: db.NullUUID(&tenant), Statuses: AttentionStatuses(),
	})
	if err != nil {
		return JobCounts{}, fmt.Errorf("đếm việc cần xử lý: %w", err)
	}
	var c JobCounts
	for _, r := range rows {
		switch r.Status {
		case StatusDead:
			c.Dead = int(r.N)
		case StatusInDoubt:
			c.InDoubt = int(r.N)
		case StatusExpired:
			c.Expired = int(r.N)
		}
	}
	c.Total = c.Dead + c.InDoubt + c.Expired
	return c, nil
}

// RetryJob đưa việc dead, in_doubt hoặc expired của tenant về pending, chạy ngay, attempts = 0, bỏ hạn sống (người
// quyết chạy lại, kể cả lệnh in_doubt: spec 04 mục 5.3 "nhân viên quyết"). Trả trạng thái trước và sau.
func RetryJob(ctx context.Context, tx pgx.Tx, tenant, id uuid.UUID) (before, after JobSummary, err error) {
	return changeJob(ctx, tx, tenant, id, []string{StatusDead, StatusInDoubt, StatusExpired},
		func(q *store.Queries) (JobSummary, error) {
			r, err := q.RequeueTenantJob(ctx, store.RequeueTenantJobParams{ID: id, TenantID: db.NullUUID(&tenant)})
			return summary(store.LockTenantJobRow(r)), err
		})
}

// AbandonJob bỏ việc dead hoặc in_doubt của tenant (→ expired). Việc đang chạy hay còn chờ không bỏ được ở đây: lệnh
// đang chạy có thể đang ra ngoài, việc còn chờ chưa qua OnTerminal.
func AbandonJob(ctx context.Context, tx pgx.Tx, tenant, id uuid.UUID) (before, after JobSummary, err error) {
	return changeJob(ctx, tx, tenant, id, []string{StatusDead, StatusInDoubt},
		func(q *store.Queries) (JobSummary, error) {
			r, err := q.AbandonTenantJob(ctx, store.AbandonTenantJobParams{ID: id, TenantID: db.NullUUID(&tenant)})
			return summary(store.LockTenantJobRow(r)), err
		})
}

// changeJob khóa dòng việc của tenant (ADR-46: jobs trước idempotency_keys), kiểm trạng thái thuộc allowed rồi chạy upd.
func changeJob(ctx context.Context, tx pgx.Tx, tenant, id uuid.UUID, allowed []string,
	upd func(*store.Queries) (JobSummary, error),
) (before, after JobSummary, err error) {
	q := store.New(tx)
	r, err := q.LockTenantJob(ctx, store.LockTenantJobParams{ID: id, TenantID: db.NullUUID(&tenant)})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return before, after, ErrJobNotFound
	case err != nil:
		return before, after, fmt.Errorf("khóa việc %s: %w", id, err)
	}
	before = summary(r)
	if !slices.Contains(allowed, before.Status) {
		return before, after, fmt.Errorf("%w: %s", ErrJobState, before.Status)
	}
	if after, err = upd(q); err != nil {
		return before, after, fmt.Errorf("đổi việc %s: %w", id, err)
	}
	return before, after, nil
}

// summary đổi một dòng việc sang JobSummary. Bốn câu quản lý việc (jobs.sql) trả cùng cột nên dòng của chúng chuyển
// được sang store.LockTenantJobRow.
func summary(r store.LockTenantJobRow) JobSummary {
	out := JobSummary{
		ID: r.ID, Kind: r.Kind, Status: r.Status, Attempts: int(r.Attempts), LastError: r.LastError.String, CreatedAt: r.CreatedAt,
	}
	if r.FinishedAt.Valid {
		out.FinishedAt = r.FinishedAt.Time
	}
	return out
}
