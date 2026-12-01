package fulfillment_test

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/carriers/fake"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// "Khách hủy — yêu cầu hoàn" (Task 622 B2, kế hoạch M3 CS-30/11-1 mục h): khách hủy khi hàng đã đi → nhân viên yêu cầu
// hãng hoàn (lệnh command.shipment.return gọi ReturnToSender ngoài transaction). Thành công → yêu cầu accepted, vận đơn
// và đơn không đổi (đơn chỉ đổi khi hãng báo hoàn qua tra trạng thái, luồng hàng hoàn có sẵn); thất bại, chưa gửi, không
// rõ → failed + việc Cần xem return_request_failed kèm mã; không tự gửi lại.

// newReturnEnv: shipEnv có lệnh hoàn trong worker, hãng giả hoàn theo chế độ mode (rỗng: hãng không hoàn qua API).
func newReturnEnv(t *testing.T, mode string) *shipEnv {
	t.Helper()
	e := newShipEnv(t)
	e.carrier.SetReturnMode(mode)
	e.useCommands(append(e.cmds, fulfillment.NewReturnCommand(e.svc)))
	return e
}

func (e *shipEnv) requestReturn(id uuid.UUID) (fulfillment.ShipmentView, error) {
	var v fulfillment.ShipmentView
	err := e.app(func(tx pgx.Tx) (err error) {
		v, err = e.svc.RequestReturn(e.t.Context(), tx, id, "", nil, e.orderActor())
		return err //nolint:wrapcheck // test
	})
	return v, err
}

// pickedUp: đơn đã gửi, hãng đã lấy hàng (vận đơn shipping).
func (e *shipEnv) pickedUp() (order.Order, fulfillment.ShipmentView) {
	e.t.Helper()
	o, _, s := e.shipped(1)
	e.carrier.Advance(s.TrackingCode, fake.RawPickedUp)
	e.syncNow(s.ID)
	return o, e.expectView(s.ID, "shipping", "")
}

func (e *shipEnv) returnJobs(id uuid.UUID) int {
	e.t.Helper()
	return e.count("SELECT count(*) FROM platform.jobs WHERE kind = $1 AND dedupe_key LIKE $2",
		fulfillment.ReturnKind().Name, "return:"+id.String()+":%")
}

func TestReturnRequest_Accepted(t *testing.T) {
	t.Parallel()
	e := newReturnEnv(t, fake.ReturnModeDone)
	o, s := e.pickedUp()
	if !s.ReturnRequestable || s.ReturnRequest != "" {
		t.Fatalf("trước khi yêu cầu: requestable %v, yêu cầu %q", s.ReturnRequestable, s.ReturnRequest)
	}
	v, err := e.requestReturn(s.ID)
	if err != nil || v.ReturnRequest != "pending" || v.ReturnRequestable || e.returnJobs(s.ID) != 1 {
		t.Fatalf("yêu cầu hoàn: %+v %v, lệnh %d", v.ReturnRequest, err, e.returnJobs(s.ID))
	}
	if _, err := e.requestReturn(s.ID); !errors.Is(err, fulfillment.ErrReturnRequested) {
		t.Fatalf("bấm lần hai khi đang chờ: %v, muốn ErrReturnRequested", err)
	}
	e.drain()
	got := e.view(s.ID)
	if got.ReturnRequest != "accepted" || got.Status != "shipping" || e.carrier.Calls("return") != 1 {
		t.Fatalf("sau khi hãng nhận: %q %s, gọi %d", got.ReturnRequest, got.Status, e.carrier.Calls("return"))
	}
	if e.openAnomalies(s.ID, "return_request_failed") != 0 {
		t.Fatal("hãng nhận mà vẫn mở Cần xem")
	}
	e.expectOrder(o.ID, order.StatusConfirmed, &s.ID) // đơn chỉ đổi khi hàng về (luồng hoàn có sẵn)
	if _, err := e.requestReturn(s.ID); !errors.Is(err, fulfillment.ErrReturnRequested) {
		t.Fatalf("bấm lại sau khi hãng nhận: %v, muốn ErrReturnRequested", err)
	}
	e.drain()
	if e.carrier.Calls("return") != 1 {
		t.Fatalf("gọi hãng %d lần, muốn 1", e.carrier.Calls("return"))
	}
}

// Thất bại: hãng trả operation_result 2, từ chối (mã lỗi), chắc chưa gửi, không rõ đã nhận → failed + Cần xem
// return_request_failed có lý do; gọi hãng đúng một lần (không tự thử lại); nhân viên bấm lại được (lệnh mới).
func TestReturnRequest_Failures(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ mode, reason string }{
		{fake.ReturnModeRejected, "carrier_refused_return"},
		{fake.ReturnModeError, "carrier_rejected"},
		{fake.ReturnModeNotSent, "carrier_not_sent"},
		{fake.ReturnModeTimeoutAfterSend, "return_outcome_unknown"},
	} {
		t.Run(c.mode, func(t *testing.T) { returnFailsOnce(t, c.mode, c.reason) })
	}
}

// returnFailsOnce: hãng ở chế độ mode → yêu cầu hoàn failed + Cần xem lý do reason, gọi hãng một lần, bấm lại được.
func returnFailsOnce(t *testing.T, mode, reason string) {
	t.Helper()
	e := newReturnEnv(t, mode)
	_, s := e.pickedUp()
	if _, err := e.requestReturn(s.ID); err != nil {
		t.Fatal(err)
	}
	e.drain()
	if got := e.view(s.ID); got.ReturnRequest != "failed" || !got.ReturnRequestable || got.Status != "shipping" {
		t.Fatalf("sau thất bại: %q requestable %v %s", got.ReturnRequest, got.ReturnRequestable, got.Status)
	}
	if n := e.count(`SELECT count(*) FROM fulfillment.shipment_anomalies WHERE shipment_id = $1
			AND kind = 'return_request_failed' AND status = 'open' AND detail->>'reason' = $2`, s.ID, reason); n != 1 {
		t.Fatalf("Cần xem return_request_failed lý do %s = %d", reason, n)
	}
	e.resolveInDoubt()
	e.drain()
	if e.carrier.Calls("return") != 1 {
		t.Fatalf("gọi hãng %d lần, muốn 1 (không tự gửi lại)", e.carrier.Calls("return"))
	}
	e.carrier.SetReturnMode(fake.ReturnModeDone)
	if _, err := e.requestReturn(s.ID); err != nil {
		t.Fatalf("bấm lại sau thất bại: %v", err)
	}
	e.drain()
	if got := e.view(s.ID); got.ReturnRequest != "accepted" || e.returnJobs(s.ID) != 2 {
		t.Fatalf("lần hai: %q, lệnh %d", got.ReturnRequest, e.returnJobs(s.ID))
	}
}

// Không yêu cầu được: vận đơn chờ thu gom (hủy thường được), hãng không hoàn qua API → ErrReturnNotAllowed, không lệnh.
func TestReturnRequest_NotAllowed(t *testing.T) {
	t.Parallel()
	e := newReturnEnv(t, fake.ReturnModeDone)
	_, _, s := e.shipped(1)
	if v := e.view(s.ID); v.ReturnRequestable {
		t.Fatal("chờ thu gom mà requestable")
	}
	if _, err := e.requestReturn(s.ID); !errors.Is(err, fulfillment.ErrReturnNotAllowed) {
		t.Fatalf("chờ thu gom: %v, muốn ErrReturnNotAllowed", err)
	}
	e2 := newReturnEnv(t, "")
	_, s2 := e2.pickedUp()
	if s2.ReturnRequestable {
		t.Fatal("hãng không hoàn qua API mà requestable")
	}
	if _, err := e2.requestReturn(s2.ID); !errors.Is(err, fulfillment.ErrReturnNotAllowed) {
		t.Fatalf("hãng không hỗ trợ: %v, muốn ErrReturnNotAllowed", err)
	}
	if e.returnJobs(s.ID) != 0 || e2.returnJobs(s2.ID) != 0 {
		t.Fatal("có lệnh hoàn dù bị từ chối")
	}
}

// Lệnh của lần cũ (không rõ → failed, nhân viên bấm lại) kết thúc muộn (in_doubt → dead): không ghi đè lần mới đang
// chờ, không mở Cần xem thêm; lần mới vẫn chạy và được hãng nhận.
func TestReturnRequest_StaleJobIgnored(t *testing.T) {
	t.Parallel()
	e := newReturnEnv(t, fake.ReturnModeTimeoutAfterSend)
	_, s := e.pickedUp()
	if _, err := e.requestReturn(s.ID); err != nil {
		t.Fatal(err)
	}
	e.drain()
	var old queue.Job
	var payload []byte
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT id, payload FROM platform.jobs WHERE kind = $1 AND status = 'in_doubt'`,
			fulfillment.ReturnKind().Name).Scan(&old.ID, &payload)
	})
	old.TenantID, old.Kind, old.Payload = &e.tenant, fulfillment.ReturnKind().Name, json.RawMessage(payload)
	e.carrier.SetReturnMode(fake.ReturnModeDone)
	if _, err := e.requestReturn(s.ID); err != nil {
		t.Fatalf("bấm lại: %v", err)
	}
	if err := e.app(func(tx pgx.Tx) error {
		return fulfillment.NewReturnCommand(e.svc).OnTerminal(t.Context(), old, queue.StatusDead, tx)
	}); err != nil {
		t.Fatal(err)
	}
	if got := e.view(s.ID); got.ReturnRequest != "pending" {
		t.Fatalf("lệnh cũ ghi đè lần mới: %q", got.ReturnRequest)
	}
	if n := e.count(`SELECT count(*) FROM fulfillment.shipment_anomalies WHERE shipment_id = $1
		AND kind = 'return_request_failed'`, s.ID); n != 1 {
		t.Fatalf("Cần xem return_request_failed = %d, muốn 1 (chỉ của lần không rõ)", n)
	}
	e.drain()
	if got := e.view(s.ID); got.ReturnRequest != "accepted" || e.carrier.Calls("return") != 2 {
		t.Fatalf("lần mới: %q, gọi hãng %d", got.ReturnRequest, e.carrier.Calls("return"))
	}
}
