package automation_test

import (
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

// Khách đã xóa mềm (Task 570, ADR-49: customers_v.deleted_at của gốc) không vào danh sách nhắn lại; khách khác vẫn vào.
func TestFollowUps_SkipsDeletedCustomer(t *testing.T) {
	t.Parallel()
	f := newFuEnv(t)
	a, _ := f.inbox(f.page, "psid-sd-a", "Chị An", 5*time.Hour, 4*time.Hour)
	d, _ := f.inbox(f.page, "psid-sd-d", "Chị Dung", 5*time.Hour, 4*time.Hour)
	f.staff.Exec(t, f.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE customer.customers SET deleted_at = now()
			WHERE id = (SELECT customer_id FROM conversation.conversations WHERE id = $1)`, d)
		return err //nolint:wrapcheck // test
	})
	got := f.list(readerOf(f.tenant, f.page), nil, 3)
	if len(got) != 1 || got[0].ConversationID != a {
		t.Fatalf("danh sách nhắn lại = %+v, muốn chỉ hội thoại %s", got, a)
	}
}
