package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Xem trước phí đổi địa chỉ qua HTTP (Task 624): requestAddressFeeEstimate, getAddressFeeEstimate.

// feeMemCarrier là memCarrier ước tính được phí đổi địa chỉ (lệnh chạy ở test của fulfillment; ở đây chỉ cần khả năng).
type feeMemCarrier struct{ *memCarrier }

func (feeMemCarrier) Capabilities() fulfillment.Capabilities {
	return fulfillment.Capabilities{Create: true, LookupByRef: true, AddressFee: true}
}

func (feeMemCarrier) EstimateAddressFee(context.Context, fulfillment.Account, string, fulfillment.Address,
) (fulfillment.AddressFee, error) {
	return fulfillment.AddressFee{ShippingFee: 32000, AdjustmentFee: 15000}, nil
}

const feeReader = "xem-phi-doi-dia-chi@elimaz.test"

// Vận đơn chờ thu gom có addressFeePreview; chỉ fulfillment.read → POST 403; POST hai lần cùng khóa → cùng thân 201
// pending, một lệnh addrfee:<id>; mã sai dạng → 400; GET pending rồi ok kèm hai số phí; GET bằng vận đơn khác → 404; vận
// đơn đã giao → addressFeePreview false, POST 409 address_fee_not_available.
func TestAddressFeeEstimateAPI(t *testing.T) {
	t.Parallel()
	e := newCarrierAPIEnv(t, func(m *memCarrier) fulfillment.CarrierAdapter { return feeMemCarrier{m} })
	e.staff.Grant(t, e.shop.Tenant, e.staff.User(t, e.shop.Tenant, feeReader, "active"), []string{"fulfillment.read"}, "all", "")
	id := e.awaitingShipment("f")
	if code, s := e.get("/api/v1/shipments/" + id); code != http.StatusOK || s["addressFeePreview"] != true {
		t.Fatalf("vận đơn chờ thu gom = %d addressFeePreview %v", code, s["addressFeePreview"])
	}
	path := "/api/v1/shipments/" + id + "/address-fee-estimates"
	body := `{"provinceCode":"79","wardCode":"26734"}`
	if rec := serveAs(e.srv, e.keys, http.MethodPost, path, feeReader, "r0", body); rec.Code != http.StatusForbidden {
		t.Fatalf("thiếu fulfillment.ship = %d %s, muốn 403", rec.Code, rec.Body.String())
	}
	rec1 := serveAs(e.srv, e.keys, http.MethodPost, path, cancelUser, "f1", body)
	rec2 := serveAs(e.srv, e.keys, http.MethodPost, path, cancelUser, "f1", body)
	if rec1.Code != http.StatusCreated || rec2.Code != http.StatusCreated || rec1.Body.String() != rec2.Body.String() {
		t.Fatalf("bấm hai lần cùng khóa: %d %d\n%s\n%s", rec1.Code, rec2.Code, rec1.Body.String(), rec2.Body.String())
	}
	est := decodeJSON(t, rec1)
	estID := fmt.Sprint(est["id"])
	if est["status"] != "pending" || est["shippingFee"] != nil {
		t.Fatalf("sau POST = %v", est)
	}
	if n := e.count("SELECT count(*) FROM platform.jobs WHERE dedupe_key = $1", "addrfee:"+estID); n != 1 {
		t.Fatalf("lệnh xem trước phí = %d, muốn 1", n)
	}
	if code, b := e.cancel(path, "f2", `{"provinceCode":"HCM","wardCode":"26734"}`); code != http.StatusBadRequest {
		t.Fatalf("mã tỉnh sai dạng = %d %v, muốn 400", code, b)
	}

	getPath := path + "/" + estID
	rec := serveAs(e.srv, e.keys, http.MethodGet, getPath, feeReader, "", "")
	if got := decodeJSON(t, rec); rec.Code != http.StatusOK || got["status"] != "pending" {
		t.Fatalf("GET pending = %d %v", rec.Code, got)
	}
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE fulfillment.address_fee_estimates
			SET status = 'ok', shipping_fee = 32000, adjustment_fee = 15000 WHERE id = $1`, estID)
		return err //nolint:wrapcheck // test
	})
	rec = serveAs(e.srv, e.keys, http.MethodGet, getPath, feeReader, "", "")
	if got := decodeJSON(t, rec); rec.Code != http.StatusOK || got["status"] != "ok" || got["shippingFee"] != 32000.0 ||
		got["adjustmentFee"] != 15000.0 || got["errorCode"] != nil {
		t.Fatalf("GET ok = %d %v", rec.Code, got)
	}

	other := e.awaitingShipment("g")
	rec = serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/shipments/"+other+"/address-fee-estimates/"+estID, feeReader, "", "")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("GET bằng vận đơn khác = %d, muốn 404", rec.Code)
	}
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE fulfillment.shipments SET status = 'delivered' WHERE id = $1", other)
		return err //nolint:wrapcheck // test
	})
	if code, s := e.get("/api/v1/shipments/" + other); code != http.StatusOK || s["addressFeePreview"] != false {
		t.Fatalf("vận đơn đã giao = %d addressFeePreview %v", code, s["addressFeePreview"])
	}
	if code, b := e.cancel("/api/v1/shipments/"+other+"/address-fee-estimates", "f3", body); code != http.StatusConflict ||
		b["error"] != "address_fee_not_available" {
		t.Fatalf("đã giao = %d %v, muốn 409 address_fee_not_available", code, b)
	}
}
