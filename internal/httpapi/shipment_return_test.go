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
