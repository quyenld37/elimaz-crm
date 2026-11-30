package order_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/datadeletion"
	"elimaz.com.vn/crm/internal/testkit/erasuretest"
)

// Dọn dữ liệu đơn của khách đã dọn 30 ngày (Task 607, QĐ-607-4): tên, SĐT, số nhà trong địa chỉ giao, SĐT tra cứu, ghi
// chú cho hãng, ghi chú đơn, ghi chú và tin yêu cầu, ảnh yêu cầu bị xóa; tiền, trạng thái, dòng hàng, tỉnh/xã, version
// giữ nguyên; đơn của khách khác không đổi; dấu, audit đúng một lần; chạy lại không đổi gì.
func TestEraseCustomers_Orders(t *testing.T) {
	t.Parallel()
	e := newOrderEnv(t)
	v := e.variant(200000, 10)
	o := e.mustCreate(e.input(30000, item(v, 1)))
	keep := e.mustCreate(e.input(30000, item(v, 1)))
	for _, id := range []uuid.UUID{o.ID, keep.ID} {
		e.seedOrderPII(id)
	}
	e.exec(`UPDATE ord.orders SET status = 'delivered', carrier_note = 'gọi trước 12 Lê Lợi',
		ship_address = ship_address || '{"provinceCode": "79", "wardCode": "26734"}' WHERE id = ANY($1)`,
		[]uuid.UUID{o.ID, keep.ID})
	before := e.orderMoney(o.ID)
	e.purgeCustomer(o.CustomerID)

	var log erasuretest.Log
	if n := e.erase(log.Audit); n != 1 {
		t.Fatalf("dọn: %d khách, muốn 1", n)
	}
	if c := log.One(t, e.tenant, o.CustomerID, "order"); c["orders"] != 1 || c["orderNotes"] != 1 ||
		c["requestMessages"] != 1 || c["files"] != 1 {
		t.Fatalf("số dòng đã dọn = %v", c)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND ship_address = '{"name": "", "phone": "", "line": "",
		"provinceCode": "79", "wardCode": "26734"}'::jsonb AND ship_phone = '' AND ship_phone_reversed = ''
		AND carrier_note = '' AND status = 'delivered'`, o.ID); n != 1 {
		t.Errorf("đơn chưa ẩn danh đúng")
	}
	if after := e.orderMoney(o.ID); after != before {
		t.Errorf("tiền/version đổi: %v → %v", before, after)
	}
	checks := map[string]string{
		"ghi chú đơn":     `SELECT count(*) FROM ord.order_notes WHERE order_id = $1 AND body = 'Khách dặn: nhà số 12'`,
		"ghi chú yêu cầu": `SELECT count(*) FROM ord.order_requests WHERE order_id = $1 AND customer_note IS NOT NULL`,
		"tin yêu cầu": `SELECT count(*) FROM ord.order_request_messages m JOIN ord.order_requests r ON r.id = m.request_id
			WHERE r.order_id = $1 AND m.body <> '` + datadeletion.ErasedText + `'`,
		"ảnh yêu cầu": `SELECT count(*) FROM platform.files f JOIN ord.order_request_files rf ON rf.file_id = f.id
			JOIN ord.order_requests r ON r.id = rf.request_id WHERE r.order_id = $1 AND f.deleted_at IS NULL`,
	}
	for name, q := range checks {
		if n := e.count(q, o.ID); n != 0 {
			t.Errorf("%s của khách đã dọn còn: %d", name, n)
		}
		if n := e.count(q, keep.ID); n != 1 {
			t.Errorf("%s của khách khác bị chạm: %d", name, n)
		}
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND ship_phone <> '' AND carrier_note <> ''`, keep.ID); n != 1 {
		t.Errorf("đơn của khách khác bị chạm")
	}
	if n := e.erase(log.Audit); n != 0 || len(log.Got) != 0 {
		t.Fatalf("dọn lần hai: %d, %v", n, log.Got)
	}
}

// Khách đã dọn còn đơn đang mở (QĐ-607-5): chưa dọn, không ghi dấu; đơn kết thúc thì kỳ sau dọn. Đơn đang bị giữ khóa:
// không chờ (SKIP LOCKED), để kỳ sau.
func TestEraseCustomers_OrdersWaitOpenAndLocked(t *testing.T) {
	t.Parallel()
	e := newOrderEnv(t)
	o := e.mustCreate(e.input(30000, item(e.variant(200000, 10), 1)))
	e.purgeCustomer(o.CustomerID)
	if n := e.erase(nil); n != 0 {
		t.Fatalf("dọn khi đơn còn mở: %d", n)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND ship_phone <> ''`, o.ID); n != 1 {
		t.Fatalf("đơn đang mở bị ẩn danh")
	}
	e.exec(`UPDATE ord.orders SET status = 'cancelled' WHERE id = $1`, o.ID)
	release := e.staff.HoldLock(t, e.tenant, `SELECT 1 FROM ord.orders WHERE id = $1 FOR UPDATE`, o.ID)
	if n := e.erase(nil); n != 0 {
		t.Errorf("dọn khi đơn bị giữ: %d", n)
	}
	release()
	if n := e.count(`SELECT count(*) FROM ord.erased_customers`); n != 0 {
		t.Fatalf("ghi dấu khi chưa dọn")
	}
	if n := e.erase(nil); n != 1 {
		t.Fatalf("dọn sau khi đơn kết thúc: %d", n)
	}
}

// erase chạy order.EraseCustomers bằng crm_app trong tenant A.
func (e *orderEnv) erase(audit datadeletion.ErasureAudit) int64 {
	e.t.Helper()
	var n int64
	if err := e.app(func(tx pgx.Tx) (err error) {
		n, err = order.EraseCustomers(e.t.Context(), tx, time.Now(), audit)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return n
}

// exec chạy câu ghi bằng chủ bảng trong tenant A.
func (e *orderEnv) exec(sql string, args ...any) { e.staff.ExecSQL(e.t, e.tenant, sql, args...) }

// purgeCustomer đặt khách id là đã xóa 31 ngày và đã dọn (như customer.PurgeDeleted).
func (e *orderEnv) purgeCustomer(id uuid.UUID) {
	e.exec(`UPDATE customer.customers SET deleted_at = now() - interval '31 days', purged_at = now() WHERE id = $1`, id)
}

// seedOrderPII chèn cho đơn id một ghi chú, một yêu cầu đổi có ghi chú khách, một tin và một ảnh.
func (e *orderEnv) seedOrderPII(id uuid.UUID) {
	e.t.Helper()
	ref := "YC-" + strings8(id)
	e.exec(`INSERT INTO ord.order_notes (tenant_id, order_id, body, author_id)
		VALUES (current_setting('app.tenant_id')::uuid, $1, 'Khách dặn: nhà số 12', $2)`, id, e.actor.UserID)
	e.exec(`WITH r AS (INSERT INTO ord.order_requests (tenant_id, order_id, ref, kind, reason_code, source, customer_note)
			VALUES (current_setting('app.tenant_id')::uuid, $1, $2, 'return', 'WRONG_SIZE', 'web', 'SĐT mới 0987654321')
			RETURNING id),
		m AS (INSERT INTO ord.order_request_messages (tenant_id, request_id, author_type, body, visible_to_customer)
			SELECT current_setting('app.tenant_id')::uuid, id, 'customer', 'ảnh đây', true FROM r),
		f AS (INSERT INTO platform.files (tenant_id, purpose, bucket, key, original_name, declared_type, size_bytes,
				content_sha256, status)
			VALUES (current_setting('app.tenant_id')::uuid, 'order_request_photo', 'private', 'tmp/' || $2, 'a.jpg',
				'image/jpeg', 10, decode(repeat('cd', 32), 'hex'), 'ready') RETURNING id)
		INSERT INTO ord.order_request_files (tenant_id, request_id, file_id, position)
		SELECT current_setting('app.tenant_id')::uuid, r.id, f.id, 1 FROM r, f`, id, ref)
}

// strings8 trả 8 ký tự hoa, số đầu của id (mã yêu cầu thử YC-XXXXXXXX).
func strings8(id uuid.UUID) string {
	const hex = "0123456789ABCDEF"
	out := make([]byte, 8)
	for i := range out {
		out[i] = hex[id[12+i/2]>>(4*(1-i%2))&0xF]
	}
	return string(out)
}

// orderMoney trả các cột tiền, trạng thái, version của đơn id (kiểm dọn không đổi số liệu).
func (e *orderEnv) orderMoney(id uuid.UUID) [5]int64 {
	e.t.Helper()
	var m [5]int64
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT grand_total, cod_amount, subtotal, shipping_fee_charged, version
			FROM ord.orders WHERE id = $1`, id).Scan(&m[0], &m[1], &m[2], &m[3], &m[4])
	})
	return m
}
