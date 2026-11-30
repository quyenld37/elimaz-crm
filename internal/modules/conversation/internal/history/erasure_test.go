package history_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/history"
	"elimaz.com.vn/crm/internal/platform/datadeletion"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit/erasuretest"
)

// Dọn dữ liệu chat của khách đã dọn 30 ngày (Task 607, QĐ-607-7): mọi tin, lịch sử sửa, tệp chỉ khách đó dùng, ảnh đại
// diện bị xóa; hội thoại không còn hẹn gọi lại/nhật ký gọi bị xóa, còn thì giữ vỏ rỗng; ghi chú hẹn gọi lại, ghi chú
// cuộc gọi về rỗng (giữ kết quả gọi); tệp còn tin của khách khác dùng thì giữ; khách khác, tenant khác không đổi; dấu và
// audit đúng một lần; chạy lại không đổi gì.
func TestEraseCustomers_Conversation(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	only, shared, face := e.file(), e.file(), e.file()
	inbox := e.thread("x-inbox", months(1))
	x := e.customerOf(inbox)
	msg := e.message(inbox, "x-1", months(1), only, shared)
	e.revision(msg)
	e.avatar(inbox, face)
	e.tagAndAssign(inbox)
	kept := e.threadOf(x, "x-kept")
	e.message(kept, "x-2", months(1))
	e.exec(`UPDATE conversation.conversations SET last_snippet = 'SĐT 0912345678' WHERE id = $1`, kept)
	staffUser := e.staff.User(t, e.tenant, "sale@elimaz.test", "active")
	e.exec(`INSERT INTO conversation.reminders (tenant_id, conversation_id, user_id, remind_at, note, status, source,
		created_by) VALUES (current_setting('app.tenant_id')::uuid, $1, $2, now(), 'gọi chị Lan', 'done', 'manual', $2)`,
		kept, staffUser)
	e.exec(`INSERT INTO conversation.call_logs (tenant_id, customer_id, conversation_id, outcome, note, created_by)
		VALUES (current_setting('app.tenant_id')::uuid, $1, $2, 'closed', 'nhà số 12', $3)`, x, kept, staffUser)
	other := e.thread("y-inbox", months(1))
	y := e.customerOf(other)
	e.message(other, "y-1", months(1), shared)
	e.exec(`INSERT INTO conversation.call_logs (tenant_id, customer_id, conversation_id, outcome, note, created_by)
		VALUES (current_setting('app.tenant_id')::uuid, $1, $2, 'closed', 'khách Y', $3)`, y, other, staffUser)
	tenantB, xb := e.otherTenantPurged()
	e.purge(x)

	var log erasuretest.Log
	if n := e.erase(log.Audit); n != 1 {
		t.Fatalf("dọn: %d khách, muốn 1", n)
	}
	if c := log.One(t, e.tenant, x, "conversation"); c["messages"] != 2 || c["conversations"] != 1 || c["files"] != 2 {
		t.Fatalf("số dòng đã dọn = %v", c)
	}
	checks := map[string]string{
		"tin của khách còn":           `SELECT count(*) FROM conversation.messages WHERE external_id IN ('x-1', 'x-2')`,
		"lịch sử sửa còn":             `SELECT count(*) FROM conversation.message_revisions`,
		"hội thoại rỗng còn":          `SELECT count(*) FROM conversation.conversations WHERE external_thread_ref = 'x-inbox'`,
		"vỏ hội thoại còn đoạn trích": `SELECT count(*) FROM conversation.conversations WHERE external_thread_ref = 'x-kept' AND (last_snippet IS NOT NULL OR avatar_file_id IS NOT NULL)`,
		"ghi chú hẹn gọi lại còn":     `SELECT count(*) FROM conversation.reminders WHERE note IS NOT NULL`,
		"ghi chú cuộc gọi của X còn":  `SELECT count(*) FROM conversation.call_logs WHERE note = 'nhà số 12'`,
		"tệp của X chưa xóa":          `SELECT count(*) FROM platform.files WHERE id IN ($1, $2) AND deleted_at IS NULL`,
	}
	for name, q := range checks {
		args := []any{}
		if name == "tệp của X chưa xóa" {
			args = []any{only, face}
		}
		if n := e.count(q, args...); n != 0 {
			t.Errorf("%s: %d", name, n)
		}
	}
	keepChecks := map[string]string{
		"vỏ hội thoại có hẹn":    `SELECT count(*) FROM conversation.conversations WHERE external_thread_ref = 'x-kept'`,
		"kết quả gọi giữ":        `SELECT count(*) FROM conversation.call_logs WHERE customer_id = '` + x.String() + `' AND outcome = 'closed'`,
		"tin của Y":              `SELECT count(*) FROM conversation.messages WHERE external_id = 'y-1'`,
		"ghi chú cuộc gọi của Y": `SELECT count(*) FROM conversation.call_logs WHERE note = 'khách Y'`,
		"tệp dùng chung còn":     `SELECT count(*) FROM platform.files WHERE id = '` + shared.String() + `' AND deleted_at IS NULL`,
		"dấu đã dọn":             `SELECT count(*) FROM conversation.erased_customers WHERE customer_id = '` + x.String() + `'`,
	}
	for name, q := range keepChecks {
		if n := e.count(q); n != 1 {
			t.Errorf("%s: %d, muốn 1", name, n)
		}
	}
	if n := e.staff.CountIn(t, tenantB, `SELECT count(*) FROM conversation.messages WHERE conversation_id IN
		(SELECT id FROM conversation.conversations WHERE customer_id = $1)`, xb); n != 1 {
		t.Errorf("tenant B bị chạm: %d tin", n)
	}
	if n := e.erase(log.Audit); n != 0 || len(log.Got) != 0 {
		t.Fatalf("dọn lần hai: %d, audit %v", n, log.Got)
	}
}

// Hội thoại của khách đang bị giao dịch khác giữ: lượt dọn không chờ (SKIP LOCKED), không ghi dấu; kỳ sau dọn được.
func TestEraseCustomers_ConversationLockedWaits(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	conv := e.thread("x-locked", months(1))
	x := e.customerOf(conv)
	e.message(conv, "x-1", months(1))
	e.purge(x)
	release := e.staff.HoldLock(t, e.tenant, `SELECT 1 FROM conversation.conversations WHERE id = $1 FOR UPDATE`, conv)
	if n := e.erase(nil); n != 0 {
		t.Errorf("dọn khi hội thoại bị giữ: %d", n)
	}
	release()
	if n := e.count(`SELECT count(*) FROM conversation.erased_customers`); n != 0 {
		t.Errorf("ghi dấu khi chưa dọn")
	}
	if n := e.erase(nil); n != 1 {
		t.Errorf("kỳ sau: %d", n)
	}
	if n := e.count(`SELECT count(*) FROM conversation.messages`); n != 0 {
		t.Errorf("còn %d tin", n)
	}
}

// erase chạy hàm dọn bằng crm_app trong tenant A; trả số khách đã dọn.
func (e *env) erase(audit datadeletion.ErasureAudit) int64 {
	e.t.Helper()
	var n int64
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, func(tx pgx.Tx) (err error) {
		n, err = history.EraseCustomers(e.t.Context(), tx, now(), audit)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return n
}

// customerOf trả khách của hội thoại conv.
func (e *env) customerOf(conv uuid.UUID) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT customer_id FROM conversation.conversations WHERE id = $1`, conv).Scan(&id)
	})
	return id
}

// threadOf chèn thêm một hội thoại hộp thư (mã luồng ref) của khách cust.
func (e *env) threadOf(cust uuid.UUID, ref string) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `INSERT INTO conversation.conversations (tenant_id, channel_account_id,
			customer_id, kind, external_thread_ref, last_message_at) VALUES (current_setting('app.tenant_id')::uuid, $1, $2,
			'inbox', $3, now()) RETURNING id`, e.page, cust, ref).Scan(&id)
	})
	return id
}

// purge đặt khách id là đã xóa 31 ngày và đã dọn (như customer.PurgeDeleted).
func (e *env) purge(id uuid.UUID) {
	e.exec(`UPDATE customer.customers SET deleted_at = $2, purged_at = $3 WHERE id = $1`,
		id, now().Add(-31*24*time.Hour), now())
}

// otherTenantPurged dựng ở tenant B một khách đã dọn có một hội thoại một tin; trả tenant và khách.
func (e *env) otherTenantPurged() (uuid.UUID, uuid.UUID) {
	e.t.Helper()
	tb := e.staff.Tenant(e.t, "B")
	page := e.staff.ChannelAccount(e.t, tb, "facebook", "page-b-607", "Page B")
	var cust uuid.UUID
	e.staff.Exec(e.t, tb, func(tx pgx.Tx) error {
		ctx := e.t.Context()
		if err := tx.QueryRow(ctx, `INSERT INTO customer.customers (tenant_id, full_name, name_search, deleted_at, purged_at)
			VALUES (current_setting('app.tenant_id')::uuid, 'B', 'b', now() - interval '40 days', now()) RETURNING id`).Scan(&cust); err != nil {
			return err //nolint:wrapcheck // test
		}
		var conv uuid.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO conversation.conversations (tenant_id, channel_account_id, customer_id,
			kind, external_thread_ref, last_message_at) VALUES (current_setting('app.tenant_id')::uuid, $1, $2, 'inbox',
			'b-1', now()) RETURNING id`, page, cust).Scan(&conv); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(ctx, `INSERT INTO conversation.messages (tenant_id, conversation_id, channel_account_id,
			external_id, direction, kind, origin, body, sent_at) VALUES (current_setting('app.tenant_id')::uuid, $1, $2,
			'b-m1', 'in', 'message', 'customer', 'tin B', now())`, conv, page)
		return err //nolint:wrapcheck // test
	})
	return tb, cust
}
