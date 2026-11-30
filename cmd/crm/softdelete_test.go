package main

import (
	"reflect"
	"runtime"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

// Ba hàm dọn của xóa mềm 30 ngày (Task 570) và ba hàm dọn dữ liệu khách ở module khác (Task 607) được nối vào lịch
// platform.cleanup_tenant.
func TestSoftDeleteCleanups_AllModules(t *testing.T) {
	t.Parallel()
	name := func(fn any) string { return runtime.FuncForPC(reflect.ValueOf(fn).Pointer()).Name() }
	var got []string
	for _, fn := range softDeleteCleanups() {
		got = append(got, name(fn))
	}
	for _, fn := range customerErasers() {
		got = append(got, name(fn))
	}
	for _, want := range []string{
		"elimaz.com.vn/crm/internal/modules/catalog.PurgeDeleted",
		"elimaz.com.vn/crm/internal/modules/customer.PurgeDeleted",
		"elimaz.com.vn/crm/internal/modules/inventory.PurgeDeletedSuppliers",
		"elimaz.com.vn/crm/internal/modules/conversation.EraseCustomers",
		"elimaz.com.vn/crm/internal/modules/order.EraseCustomers",
		"elimaz.com.vn/crm/internal/modules/fulfillment.EraseCustomers",
	} {
		if !slices.Contains(got, want) {
			t.Errorf("thiếu hàm dọn %s (có %v)", want, got)
		}
	}
	if n := len(softDeleteCleanups()); n != 6 {
		t.Errorf("số hàm dọn: %d, muốn 6", n)
	}
}

// Một lượt lịch dọn (mọi hàm trong một transaction tenant, đúng thứ tự): khách xóa 31 ngày được dọn (customer.purge),
// rồi cùng lượt mất tin chat, mỗi module ghi dấu và audit customer.erase (area, không dữ liệu cá nhân); lượt sau không
// ghi thêm audit.
func TestSoftDeleteCleanups_EraseSameRun(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	tenant := s.Tenant(t, "A")
	page := s.ChannelAccount(t, tenant, "facebook", "page-607", "Page")
	now := time.Now()
	var cust uuid.UUID
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `INSERT INTO customer.customers (tenant_id, full_name, name_search, deleted_at)
			VALUES (current_setting('app.tenant_id')::uuid, 'Chị Lan', 'chi lan', $1) RETURNING id`,
			now.Add(-31*24*time.Hour)).Scan(&cust)
	})
	conv := s.Conversation(t, tenant, page, cust, "psid-607")
	s.ExecSQL(t, tenant, `INSERT INTO conversation.messages (tenant_id, conversation_id, channel_account_id, external_id,
		direction, kind, origin, body, sent_at) VALUES ($1, $2, $3, 'm-607', 'in', 'message', 'customer',
		'SĐT em 0912345678', now())`, tenant, conv, page)
	run := func() {
		if err := tenancy.WithTenant(t.Context(), s.App, tenant, func(tx pgx.Tx) error {
			for _, fn := range softDeleteCleanups() {
				if _, err := fn(t.Context(), tx, now); err != nil {
					return err
				}
			}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
	}
	run()
	run()
	for q, want := range map[string]int{
		`SELECT count(*) FROM customer.customers WHERE purged_at IS NOT NULL`:                                1,
		`SELECT count(*) FROM conversation.messages`:                                                         0,
		`SELECT count(*) FROM conversation.erased_customers`:                                                 1,
		`SELECT count(*) FROM ord.erased_customers`:                                                          1,
		`SELECT count(*) FROM fulfillment.erased_customers`:                                                  1,
		`SELECT count(*) FROM identity.audit_logs WHERE action = 'customer.purge' AND actor_type = 'system'`: 1,
		`SELECT count(*) FROM identity.audit_logs WHERE action = 'customer.erase' AND entity_id = '` + cust.String() +
			`' AND after->>'area' IN ('conversation', 'order', 'fulfillment') AND after::text NOT LIKE '%0912%'`: 3,
	} {
		if n := s.CountIn(t, tenant, q); n != want {
			t.Errorf("%s = %d, muốn %d", q, n, want)
		}
	}
}
