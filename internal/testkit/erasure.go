package testkit

import (
	"context"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// ExecSQL chạy một câu ghi bằng chủ bảng trong ngữ cảnh tenant; lỗi làm test đỏ.
func (s *Staff) ExecSQL(t testing.TB, tenantID uuid.UUID, sql string, args ...any) {
	t.Helper()
	s.Exec(t, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), sql, args...)
		return err //nolint:wrapcheck // Exec báo lỗi kèm ngữ cảnh
	})
}

// HoldLock chạy câu khóa sql (vd SELECT … FOR UPDATE) trong một transaction crm_app của tenant và giữ khóa tới khi gọi
// hàm trả về (transaction kết thúc, chờ goroutine giữ khóa xong); test kiểm việc nền không chờ khóa (SKIP LOCKED).
func (s *Staff) HoldLock(t testing.TB, tenantID uuid.UUID, sql string, args ...any) (release func()) {
	t.Helper()
	held, done, finished := make(chan error, 1), make(chan struct{}), make(chan struct{})
	go func() {
		defer close(finished)
		_ = tenancy.WithTenant(context.Background(), s.App, tenantID, func(tx pgx.Tx) error {
			_, err := tx.Exec(context.Background(), sql, args...)
			held <- err
			if err == nil {
				<-done
			}
			return err //nolint:wrapcheck // báo qua held
		})
	}()
	if err := <-held; err != nil {
		<-finished
		t.Fatalf("testkit: giữ khóa: %v", err)
	}
	var once sync.Once
	release = func() {
		once.Do(func() {
			close(done)
			<-finished
		})
	}
	t.Cleanup(release) // test hỏng trước khi gọi release vẫn nhả khóa
	return release
}
