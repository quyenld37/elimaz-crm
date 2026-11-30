package customer_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/platform/datadeletion"
)

// Dọn 30 ngày (Task 607) xóa nội dung ghi chú khách và góp ý gắn hồ sơ của nhóm đã xóa (cả hồ sơ con), ghi đúng một
// dòng audit customer.purge mỗi nhóm (không giá trị cá nhân); khách khác, tenant khác không đổi; chạy lại không đổi gì.
func TestPurgeDeleted_WipesNotesFeedbackAudit(t *testing.T) {
	t.Parallel()
	e := newWriteEnv(t)
	a := e.create(customer.CreateInput{FullName: "Nguyễn Lan", Phone: "0912345678"})
	child := e.create(customer.CreateInput{FullName: "Lan FB"})
	keep := e.create(customer.CreateInput{FullName: "Khách khác", Phone: "0911111111"})
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE customer.customers SET root_id = $1 WHERE id = $2`, a.ID, child.ID)
		return err //nolint:wrapcheck // test
	})
	for _, id := range []uuid.UUID{a.ID, child.ID, keep.ID} {
		e.seedNoteFeedback(e.tenant, id)
	}
	otherCust := e.otherCustomer()
	e.seedNoteFeedback(e.other, otherCust)

	if _, err := e.deleteCustomer(e.tenant, a.ID, a.Version, e.now); err != nil {
		t.Fatal(err)
	}
	expired := e.now.Add((customer.SoftDeleteDays*24 + 1) * time.Hour)
	if n := e.purgeAt(expired); n != 1 {
		t.Fatalf("dọn: %d nhóm, muốn 1", n)
	}
	if n := e.purgeAt(expired); n != 0 {
		t.Fatalf("dọn lần hai: %d", n)
	}
	for _, id := range []uuid.UUID{a.ID, child.ID} {
		if n := e.count(`SELECT count(*) FROM customer.customer_notes WHERE customer_id = $1 AND body = $2`, id,
			datadeletion.ErasedText); n != 1 {
			t.Errorf("ghi chú của %s chưa xóa (%d)", id, n)
		}
		if n := e.count(`SELECT count(*) FROM customer.feedback WHERE customer_id = $1 AND body = $2
			AND name IS NULL AND contact IS NULL AND topic = 'delivery' AND mood = 2`, id, datadeletion.ErasedText); n != 1 {
			t.Errorf("góp ý của %s chưa xóa (%d)", id, n)
		}
	}
	if n := e.count(`SELECT count(*) FROM customer.customer_notes WHERE customer_id = $1 AND body = 'Hay đổi size'`,
		keep.ID); n != 1 {
		t.Errorf("ghi chú của khách khác bị chạm")
	}
	if n := e.count(`SELECT count(*) FROM customer.feedback WHERE customer_id = $1 AND name = 'Lan' AND contact = '0912'`,
		keep.ID); n != 1 {
		t.Errorf("góp ý của khách khác bị chạm")
	}
	if n := e.staff.CountIn(t, e.other, `SELECT count(*) FROM customer.customer_notes WHERE body = 'Hay đổi size'`); n != 1 {
		t.Errorf("tenant khác bị chạm")
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'customer.purge' AND entity_id = $1
		AND actor_type = 'system' AND entity_type = 'customer'
		AND after::text NOT LIKE '%Lan%' AND after::text NOT LIKE '%0912%'`, a.ID.String()); n != 1 {
		t.Errorf("audit customer.purge: %d dòng, muốn 1", n)
	}
	// Ngoài việc dọn (cờ app.erasure tắt), ghi chú vẫn chỉ ghi thêm.
	if err := e.try(e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE customer.customer_notes SET body = 'x' WHERE customer_id = $1`, keep.ID)
		return err //nolint:wrapcheck // test
	}); err == nil {
		t.Errorf("sửa ghi chú ngoài việc dọn không bị chặn")
	}
}

// seedNoteFeedback chèn một ghi chú và một góp ý (có tên, liên hệ) gắn hồ sơ id của tenant.
func (e *writeEnv) seedNoteFeedback(tenant, id uuid.UUID) {
	e.t.Helper()
	e.staff.Exec(e.t, tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(e.t.Context(), `INSERT INTO customer.customer_notes (tenant_id, customer_id, body, author_id)
			VALUES (current_setting('app.tenant_id')::uuid, $1, 'Hay đổi size', $2)`, id, uuid.New()); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(e.t.Context(), `INSERT INTO customer.feedback (tenant_id, topic, mood, body, name, contact, customer_id)
			VALUES (current_setting('app.tenant_id')::uuid, 'delivery', 2, 'Giao chậm, nhà ở 12 Lý Thường Kiệt', 'Lan',
			        '0912', $1)`, id)
		return err //nolint:wrapcheck // test
	})
}

// otherCustomer tạo một khách ở tenant B (ghi trực tiếp, chỉ để kiểm không bị chạm).
func (e *writeEnv) otherCustomer() uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	e.staff.Exec(e.t, e.other, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `INSERT INTO customer.customers (tenant_id, full_name, name_search)
			VALUES (current_setting('app.tenant_id')::uuid, 'Lan B', 'lan b') RETURNING id`).Scan(&id)
	})
	return id
}
