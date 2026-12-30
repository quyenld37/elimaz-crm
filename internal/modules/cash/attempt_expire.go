package cash

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/schedules"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Lượt thanh toán quá hạn (TT-4): lịch theo tenant mỗi 30 giây, mỗi lần tối đa 200 lượt. Là lệnh (không phải việc trong
// một transaction) vì TT-6 hỏi nhà cung cấp ở beforeExpire, ngoài mọi transaction, trước khi hủy đơn.
const (
	// ExpireAttemptsSchedule là tên lịch và tên loại lệnh đóng lượt quá hạn.
	ExpireAttemptsSchedule = "cash.expire_attempts"

	expireAttemptsEvery   = 30 * time.Second
	expireAttemptsTimeout = 25 * time.Second
	expireAttemptsBatch   = 200
	reasonExpireFailed    = "expire_attempts_failed"
)

// DueAttempt là một lượt đang chờ đã quá hạn.
type DueAttempt struct{ ID, OrderID uuid.UUID }

// beforeExpire hỏi Deps.BeforeExpire từng lượt due, ngoài mọi transaction; trả các lượt được đóng.
func (s *Service) beforeExpire(ctx context.Context, tenantID uuid.UUID, due []DueAttempt) []DueAttempt {
	if s.d.BeforeExpire == nil {
		return due
	}
	return slices.DeleteFunc(due, func(d DueAttempt) bool { return !s.d.BeforeExpire(ctx, tenantID, d) })
}

// ExpireAttempts đóng các lượt quá hạn của tenantID, tự mở transaction; trả số lượt đã đóng. Lượt web của đơn còn chờ
// chuyển khoản: đơn bị hủy vì quá hạn thanh toán (nhả hàng, trả lượt mã); đơn không còn chờ, lượt của link: chỉ đóng lượt.
// Đơn đang bị khóa để kỳ sau. Đơn không hủy được vì lỗi nghiệp vụ thì lượt giữ nguyên, kỳ sau thử lại. Chạy lại an toàn.
func (s *Service) ExpireAttempts(ctx context.Context, tenantID uuid.UUID) (int, error) {
	now := s.d.Now().UTC()
	var due []DueAttempt
	err := tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) error {
		rows, err := store.New(tx).DueAttempts(ctx, store.DueAttemptsParams{Now: now, MaxRows: expireAttemptsBatch})
		if err != nil {
			return fmt.Errorf("tìm lượt thanh toán quá hạn: %w", err)
		}
		due = make([]DueAttempt, 0, len(rows))
		for _, r := range rows {
			due = append(due, DueAttempt(r))
		}
		return nil
	}, db.TxWorker)
	if err != nil {
		return 0, fmt.Errorf("đọc lượt thanh toán quá hạn: %w", err)
	}
	if due = s.beforeExpire(ctx, tenantID, due); len(due) == 0 {
		return 0, nil
	}
	n := 0
	err = tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) (err error) {
		n, err = s.expireDue(ctx, tx, tenantID, due, now)
		return err
	}, db.TxWorker)
	if err != nil {
		return 0, fmt.Errorf("đóng lượt thanh toán quá hạn: %w", err)
	}
	return n, nil
}

// expireDue là phần ghi của ExpireAttempts: khóa đơn, khóa lại lượt (bỏ lượt vừa đổi), hủy đơn chờ, đóng lượt, báo màn hình.
func (s *Service) expireDue(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, due []DueAttempt, now time.Time) (int, error) {
	ids, orderIDs := make([]uuid.UUID, 0, len(due)), make([]uuid.UUID, 0, len(due))
	for _, d := range due {
		ids, orderIDs = append(ids, d.ID), append(orderIDs, d.OrderID)
	}
	locked, err := order.LockSkipBusy(ctx, tx, orderIDs)
	if err != nil {
		return 0, err //nolint:wrapcheck // order đã bọc
	}
	orderIDs = orderIDs[:0]
	for _, o := range locked {
		orderIDs = append(orderIDs, o.ID)
	}
	q := store.New(tx)
	rows, err := q.LockDueAttempts(ctx, store.LockDueAttemptsParams{Ids: ids, OrderIds: orderIDs, Now: now})
	if err != nil {
		return 0, fmt.Errorf("khóa lượt thanh toán quá hạn: %w", err)
	}
	web := make(map[uuid.UUID]bool, len(rows))
	for _, r := range rows {
		web[r.OrderID] = r.Origin == AttemptWebCheckout
	}
	cancel := slices.DeleteFunc(slices.Clone(locked), func(o order.LockedOrder) bool { return !web[o.ID] })
	left, err := s.orderWriter().CancelUnpaid(ctx, tx, cancel, now)
	if err != nil {
		return 0, err //nolint:wrapcheck // order đã bọc
	}
	rows = slices.DeleteFunc(rows, func(r store.LockDueAttemptsRow) bool { return slices.Contains(left, r.OrderID) })
	closing := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		closing = append(closing, r.ID)
	}
	if err := closeAttempts(ctx, q, AttemptExpired, now, closing...); err != nil {
		return 0, err
	}
	for _, r := range rows {
		if err := s.signalOrder(ctx, tx, tenantID, r.OrderID); err != nil {
			return 0, err
		}
	}
	return len(rows), nil
}

func expireAttemptsKind() queue.Kind {
	return commands.CommandKind(ExpireAttemptsSchedule, expireAttemptsEvery, expireAttemptsTimeout)
}

func expireAttemptsSchedule() schedules.Schedule {
	return schedules.Schedule{Name: ExpireAttemptsSchedule, Every: expireAttemptsEvery, PerTenant: true, Kind: expireAttemptsKind()}
}

// expireAttemptsCommand là lệnh của lịch; chạy lại lúc nào cũng an toàn (chỉ đóng lượt còn chờ, đã quá hạn).
type expireAttemptsCommand struct{ s *Service }

func (expireAttemptsCommand) Kind() queue.Kind       { return expireAttemptsKind() }
func (expireAttemptsCommand) AutoRetryNotSent() bool { return true }

// Lookup: lệnh dở dang luôn chạy lại được.
func (expireAttemptsCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusNotSent, nil
}

// Execute chạy ExpireAttempts cho tenant của lệnh; kết quả {"expired": n}. Lỗi → not_sent (chạy lại trong kỳ).
func (c expireAttemptsCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	if j.TenantID == nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	}
	n, err := c.s.ExpireAttempts(ctx, *j.TenantID)
	if err != nil {
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonExpireFailed}, nil //nolint:nilerr // chạy lại trong kỳ
	}
	b, err := json.Marshal(map[string]int{"expired": n})
	if err != nil {
		return commands.Outcome{}, fmt.Errorf("mã hóa kết quả đóng lượt thanh toán: %w", err)
	}
	return commands.Outcome{Status: commands.StatusDone, Result: b}, nil
}
