package fulfillment_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/datadeletion"
	"elimaz.com.vn/crm/internal/testkit/erasuretest"
)

// Dọn dữ liệu vận đơn của khách đã dọn 30 ngày (Task 607, QĐ-607-4): tên, SĐT, số nhà trong ship_to và yêu cầu đổi địa
// chỉ, ghi chú yêu cầu, payload thô của hãng, ghi chú gọi lại, nhãn đã in bị xóa; tiền, trạng thái, mã vận đơn giữ;
// vận đơn của khách khác không đổi; dấu, audit đúng một lần; chạy lại không đổi gì.
func TestEraseCustomers_Shipments(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	o, _, s := e.shipped(1)
	ko, _, ks := e.shipped(1)
	for _, id := range []uuid.UUID{s.ID, ks.ID} {
		e.seedShipmentPII(id)
	}
	e.ownerExec(`UPDATE ord.orders SET status = 'delivered' WHERE id = ANY($1)`, []uuid.UUID{o.ID, ko.ID})
	before := e.shipmentMoney(s.ID)
	e.purged(o.CustomerID)
	var log erasuretest.Log
	if n := e.erase(log.Audit); n != 1 {
		t.Fatalf("dọn: %d khách, muốn 1", n)
	}
	counts := log.One(t, e.tenant, o.CustomerID, "fulfillment")
	for _, k := range []string{"shipments", "events", "addressChanges", "callbackNotes", "files"} {
		if counts[k] != 1 {
			t.Errorf("số dòng đã dọn %s = %d, muốn 1 (%v)", k, counts[k], counts)
		}
	}
	if after := e.shipmentMoney(s.ID); after != before {
		t.Errorf("tiền/trạng thái vận đơn đổi: %v → %v", before, after)
	}
	pii := map[string]string{
		"ship_to": `SELECT count(*) FROM fulfillment.shipments WHERE id = $1
			AND (ship_to ->> 'name' <> '' OR ship_to ->> 'phone' <> '' OR ship_to ->> 'line' <> '')`,
		"ghi chú cho hãng": `SELECT count(*) FROM fulfillment.shipments WHERE id = $1 AND options ? 'note'`,
		"payload hãng":     `SELECT count(*) FROM fulfillment.shipment_events WHERE shipment_id = $1 AND raw <> '{}'::jsonb`,
		"đổi địa chỉ": `SELECT count(*) FROM fulfillment.address_change_requests WHERE shipment_id = $1
			AND (new_address ->> 'phone' <> '' OR note IS NOT NULL)`,
		"ghi chú gọi lại": `SELECT count(*) FROM fulfillment.callback_task_logs l JOIN fulfillment.callback_tasks c
			ON c.id = l.task_id WHERE c.shipment_id = $1 AND l.note <> ''`,
		"nhãn": `SELECT count(*) FROM platform.files f JOIN fulfillment.shipments s ON s.label_file_id = f.id
			WHERE s.id = $1 AND f.deleted_at IS NULL`,
	}
	for name, q := range pii {
		if n := e.count(q, s.ID); n != 0 {
			t.Errorf("%s của khách đã dọn còn: %d", name, n)
		}
		if n := e.count(q, ks.ID); n == 0 {
			t.Errorf("%s của khách khác bị chạm", name)
		}
	}
	if n := e.count(`SELECT count(*) FROM fulfillment.address_change_requests WHERE shipment_id = $1
		AND new_address ->> 'provinceCode' = '79'`, s.ID); n != 1 {
		t.Errorf("tỉnh của yêu cầu đổi địa chỉ không giữ")
	}
	if n := e.erase(log.Audit); n != 0 || len(log.Got) != 0 {
		t.Fatalf("dọn lần hai: %d, %v", n, log.Got)
	}
}

// Tệp nhãn của lô in dùng chung vận đơn của khách đã dọn và của khách khác chưa dọn: giữ (nhãn của khách khác còn tải
// được); khi khách cuối cùng của lô được dọn thì tệp được đánh dấu xóa.
func TestEraseCustomers_ShipmentsSharedLabelKept(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	o, _, s := e.shipped(1)
	ko, _, ks := e.shipped(1)
	e.seedShipmentPII(s.ID)
	e.ownerExec(`UPDATE fulfillment.shipments SET label_file_id = (SELECT label_file_id FROM fulfillment.shipments
		WHERE id = $1) WHERE id = $2`, s.ID, ks.ID)
	e.ownerExec(`UPDATE ord.orders SET status = 'delivered' WHERE id = ANY($1)`, []uuid.UUID{o.ID, ko.ID})
	e.purged(o.CustomerID)
	var log erasuretest.Log
	if n := e.erase(log.Audit); n != 1 {
		t.Fatalf("dọn: %d", n)
	}
	if c := log.One(t, e.tenant, o.CustomerID, "fulfillment"); c["files"] != 0 {
		t.Errorf("đánh dấu xóa %d tệp nhãn dùng chung", c["files"])
	}
	if n := e.count(`SELECT count(*) FROM platform.files f JOIN fulfillment.shipments s ON s.label_file_id = f.id
		WHERE s.id = $1 AND f.deleted_at IS NULL`, ks.ID); n != 1 {
		t.Errorf("nhãn của khách khác bị xóa")
	}
	e.purged(ko.CustomerID)
	if n := e.erase(log.Audit); n != 1 {
		t.Fatalf("dọn khách cuối của lô: %d", n)
	}
	if c := log.One(t, e.tenant, ko.CustomerID, "fulfillment"); c["files"] != 1 {
		t.Errorf("khách cuối của lô: đánh dấu xóa %d tệp nhãn, muốn 1", c["files"])
	}
	if n := e.count(`SELECT count(*) FROM platform.files f JOIN fulfillment.shipments s ON s.label_file_id = f.id
		WHERE s.id = $1 AND f.deleted_at IS NOT NULL`, ks.ID); n != 1 {
		t.Errorf("tệp nhãn của lô chưa bị đánh dấu xóa khi mọi khách đã dọn")
	}
}

// Đơn còn mở thì chưa dọn (QĐ-607-5); vận đơn đang bị giữ khóa: không chờ, không ghi dấu, kỳ sau dọn.
func TestEraseCustomers_ShipmentsWaitOpenAndLocked(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	o, _, s := e.shipped(1)
	e.purged(o.CustomerID)
	if n := e.erase(nil); n != 0 {
		t.Fatalf("dọn khi đơn còn mở: %d", n)
	}
	e.ownerExec(`UPDATE ord.orders SET status = 'delivered' WHERE id = $1`, o.ID)
	release := e.staff.HoldLock(t, e.tenant, `SELECT 1 FROM fulfillment.shipments WHERE id = $1 FOR UPDATE`, s.ID)
	if n := e.erase(nil); n != 0 {
		t.Errorf("dọn khi vận đơn bị giữ: %d", n)
	}
	release()
	if n := e.count(`SELECT count(*) FROM fulfillment.erased_customers`); n != 0 {
		t.Fatalf("ghi dấu khi chưa dọn")
	}
	if n := e.erase(nil); n != 1 {
		t.Fatalf("kỳ sau: %d", n)
	}
}

// purged đặt khách id là đã xóa 31 ngày và đã dọn (như customer.PurgeDeleted).
func (e *shipEnv) purged(id uuid.UUID) {
	e.ownerExec(`UPDATE customer.customers SET deleted_at = now() - interval '31 days', purged_at = now() WHERE id = $1`, id)
}

// erase chạy fulfillment.EraseCustomers bằng crm_app trong tenant A.
func (e *shipEnv) erase(audit datadeletion.ErasureAudit) int64 {
	e.t.Helper()
	var n int64
	if err := e.app(func(tx pgx.Tx) (err error) {
		n, err = fulfillment.EraseCustomers(e.t.Context(), tx, time.Now(), audit)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return n
}

// seedShipmentPII chèn cho vận đơn id: payload hãng có SĐT, yêu cầu đổi địa chỉ có ghi chú, việc gọi lại có ghi chú,
// nhãn đã in.
func (e *shipEnv) seedShipmentPII(id uuid.UUID) {
	e.t.Helper()
	e.ownerExec(`UPDATE fulfillment.shipments SET ship_to = '{"name": "Chị Lan", "phone": "0901234567",
		"line": "12 Lê Lợi", "provinceCode": "79"}', options = options || '{"note": "giao số 12 Lê Lợi"}'
		WHERE id = $1`, id)
	e.ownerExec(`INSERT INTO fulfillment.shipment_events (tenant_id, shipment_id, event_key, raw_status, status,
		occurred_at, raw) VALUES (current_setting('app.tenant_id')::uuid, $1, 'erase-1', 'x', 'shipping', now(),
		'{"receiver_phone": "0901234567"}')`, id)
	e.ownerExec(`INSERT INTO fulfillment.address_change_requests (tenant_id, shipment_id, new_address, mode, status,
		requested_by, note) VALUES (current_setting('app.tenant_id')::uuid, $1, '{"name": "Lan", "phone": "0909999999",
		"line": "5 Hai Bà Trưng", "provinceCode": "79"}', 'manual', 'rejected', $2, 'nhà mới')`, id, e.actor.UserID)
	e.ownerExec(`WITH s AS (SELECT order_id FROM fulfillment.shipments WHERE id = $1),
		t AS (INSERT INTO fulfillment.callback_tasks (tenant_id, shipment_id, order_id, attempt_no, failed_at, due_at, status)
			SELECT current_setting('app.tenant_id')::uuid, $1, order_id, 1, now(), now(), 'done' FROM s RETURNING id)
		INSERT INTO fulfillment.callback_task_logs (tenant_id, task_id, outcome, note, actor_id)
		SELECT current_setting('app.tenant_id')::uuid, id, 'no_answer', 'khách hẹn giao số 12', $2 FROM t`, id, e.actor.UserID)
	e.ownerExec(`WITH f AS (INSERT INTO platform.files (tenant_id, purpose, bucket, key, original_name, declared_type,
			size_bytes, content_sha256, status)
		VALUES (current_setting('app.tenant_id')::uuid, 'carrier_label', 'private', 'tmp/' || $1::text, 'n.pdf',
			'application/pdf', 10, decode(repeat('cd', 32), 'hex'), 'ready') RETURNING id)
		UPDATE fulfillment.shipments SET label_file_id = f.id FROM f WHERE fulfillment.shipments.id = $1::uuid`, id)
}

// shipmentMoney trả các cột tiền, trạng thái, mã của vận đơn id.
func (e *shipEnv) shipmentMoney(id uuid.UUID) [4]string {
	e.t.Helper()
	var m [4]string
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT cod_amount::text, fee::text, status, coalesce(tracking_code, '')
			FROM fulfillment.shipments WHERE id = $1`, id).Scan(&m[0], &m[1], &m[2], &m[3])
	})
	return m
}
