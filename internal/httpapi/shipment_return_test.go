package httpapi

import (
	"context"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// "Khách hủy — yêu cầu hoàn" qua HTTP (Task 622): requestShipmentReturn.

// returnMemCarrier là memCarrier hoàn hàng được qua API.
type returnMemCarrier struct{ *memCarrier }

func (returnMemCarrier) Capabilities() fulfillment.Capabilities {
	return fulfillment.Capabilities{Create: true, LookupByRef: true, ReturnToSender: true}
}

func (returnMemCarrier) ReturnToSender(context.Context, fulfillment.Account, string) (fulfillment.UpdateResult, error) {
	return fulfillment.UpdateDone, nil
}

// Thiếu fulfillment.cancel → 403; chờ thu gom → 409 shipment_return_not_allowed; đang chuyển: bấm hai lần cùng khóa →
// cùng thân pending, một lệnh, một audit; khóa khác → 409 shipment_return_requested.
func TestRequestShipmentReturnAPI(t *testing.T) {
	t.Parallel()
	e := newCarrierAPIEnv(t, func(m *memCarrier) fulfillment.CarrierAdapter { return returnMemCarrier{m} })
	id := e.awaitingShipment("r")
	path := "/api/v1/shipments/" + id + "/return-request"
	if rec := serveAs(e.srv, e.keys, http.MethodPost, path, shipAll, "n1", ""); rec.Code != http.StatusForbidden {
		t.Fatalf("thiếu fulfillment.cancel = %d %s, muốn 403", rec.Code, rec.Body.String())
	}
	if code, b := e.cancel(path, "r0", ""); code != http.StatusConflict || b["error"] != "shipment_return_not_allowed" {
		t.Fatalf("chờ thu gom = %d %v, muốn 409 shipment_return_not_allowed", code, b)
	}
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE fulfillment.shipments SET status = 'shipping' WHERE id = $1", id)
		return err //nolint:wrapcheck // test
	})
	rec1 := serveAs(e.srv, e.keys, http.MethodPost, path, cancelUser, "r1", "")
	rec2 := serveAs(e.srv, e.keys, http.MethodPost, path, cancelUser, "r1", "")
	if rec1.Code != http.StatusOK || rec2.Code != http.StatusOK || rec1.Body.String() != rec2.Body.String() {
		t.Fatalf("bấm hai lần cùng khóa: %d %d\n%s\n%s", rec1.Code, rec2.Code, rec1.Body.String(), rec2.Body.String())
	}
	if s := decodeJSON(t, rec1); s["returnRequest"] != "pending" || s["returnRequestable"] != false {
		t.Fatalf("sau yêu cầu = %v", s)
	}
	if n := e.count("SELECT count(*) FROM platform.jobs WHERE dedupe_key LIKE $1", "return:"+id+":%"); n != 1 {
		t.Fatalf("lệnh hoàn = %d, muốn 1", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'fulfillment.shipment.return_request'
		AND after->>'returnRequest' = 'pending'`); n != 1 {
		t.Fatalf("audit return_request = %d, muốn 1", n)
	}
	if code, b := e.cancel(path, "r2", ""); code != http.StatusConflict || b["error"] != "shipment_return_requested" {
		t.Fatalf("khóa khác = %d %v, muốn 409 shipment_return_requested", code, b)
	}
}

// messageMemCarrier là memCarrier hoàn qua nhắn nhóm chung với hãng (Task 630, như SPX: còn 1.12 cho phiếu xem xét).
type messageMemCarrier struct{ returnMemCarrier }

func (messageMemCarrier) Capabilities() fulfillment.Capabilities {
	return fulfillment.Capabilities{Create: true, LookupByRef: true, ReturnToSender: true, ReturnByMessage: true}
}

// Task 630 qua HTTP: hãng nhắn nhóm → yêu cầu hoàn kèm lý do → to_message, không lệnh; "Đã nhắn" chưa có yêu cầu → 409
// shipment_return_not_allowed; bấm "Đã nhắn" hai lần cùng khóa → cùng thân messaged (người, lúc), một audit.
func TestMarkShipmentReturnMessagedAPI(t *testing.T) {
	t.Parallel()
	e := newCarrierAPIEnv(t, func(m *memCarrier) fulfillment.CarrierAdapter {
		return messageMemCarrier{returnMemCarrier{m}}
	})
	id := e.awaitingShipment("m")
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE fulfillment.shipments SET status = 'shipping' WHERE id = $1", id)
		return err //nolint:wrapcheck // test
	})
	path := "/api/v1/shipments/" + id + "/return-request"
	if code, b := e.cancel(path+"/messaged", "m0", ""); code != http.StatusConflict || b["error"] != "shipment_return_not_allowed" {
		t.Fatalf("Đã nhắn khi chưa yêu cầu = %d %v, muốn 409", code, b)
	}
	rec := serveAs(e.srv, e.keys, http.MethodPost, path, cancelUser, "m1", `{"reason":"Khách đổi ý"}`)
	s := decodeJSON(t, rec)
	if rec.Code != http.StatusOK || s["returnMessage"] != "to_message" || s["returnRequest"] != nil || s["returnReason"] != "Khách đổi ý" ||
		s["returnByMessage"] != true {
		t.Fatalf("yêu cầu hoàn nhắn nhóm = %d %v", rec.Code, s)
	}
	if n := e.count("SELECT count(*) FROM platform.jobs WHERE dedupe_key LIKE $1", "return:"+id+":%"); n != 0 {
		t.Fatalf("lệnh hoàn = %d, muốn 0 (nhắn nhóm)", n)
	}
	rec1 := serveAs(e.srv, e.keys, http.MethodPost, path+"/messaged", cancelUser, "m2", "")
	rec2 := serveAs(e.srv, e.keys, http.MethodPost, path+"/messaged", cancelUser, "m2", "")
	if rec1.Code != http.StatusOK || rec1.Body.String() != rec2.Body.String() {
		t.Fatalf("Đã nhắn hai lần cùng khóa: %d %d\n%s\n%s", rec1.Code, rec2.Code, rec1.Body.String(), rec2.Body.String())
	}
	if m := decodeJSON(t, rec1); m["returnMessage"] != "messaged" || m["returnMessagedAt"] == nil || m["returnMessagedBy"] == nil ||
		m["returnMessagedByName"] == nil {
		t.Fatalf("sau Đã nhắn = %v", m)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'fulfillment.shipment.return_messaged'
		AND after->>'returnRequest' = 'messaged'`); n != 1 {
		t.Fatalf("audit return_messaged = %d, muốn 1", n)
	}
}
