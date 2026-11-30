// Package erasuretest là phần thử của việc dọn dữ liệu khách đã xóa (Task 607): ghi lại các lần gọi audit của hàm dọn
// (datadeletion.ErasureAudit) để test đối chiếu.
package erasuretest

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/datadeletion"
)

// Log ghi lại các lần gọi audit của hàm dọn.
type Log struct {
	Got []datadeletion.CustomerErasure
}

// Audit là datadeletion.ErasureAudit: thêm e vào Got.
func (l *Log) Audit(_ context.Context, _ pgx.Tx, e datadeletion.CustomerErasure) error {
	l.Got = append(l.Got, e)
	return nil
}

// One đòi Got có đúng một lần dọn của khách customerID, tenant tenantID, vùng area; trả số dòng theo loại rồi xóa Got
// (lượt sau kiểm lại từ đầu).
func (l *Log) One(t testing.TB, tenantID, customerID uuid.UUID, area string) map[string]int64 {
	t.Helper()
	got := l.Got
	l.Got = nil
	if len(got) != 1 || got[0].CustomerID != customerID || got[0].TenantID != tenantID || got[0].Area != area {
		t.Fatalf("audit của việc dọn = %+v, muốn một lần cho khách %s vùng %s", got, customerID, area)
		return nil
	}
	return got[0].Counts
}
