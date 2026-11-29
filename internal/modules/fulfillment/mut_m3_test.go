package fulfillment_test

import (
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/shipstate"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Mutation M3 (gremlins): hãng sửa "đã giao" thành hoàn mà đơn không còn delivered (đã về confirmed ở đường khác; dựng bằng chủ bảng) →
// ReverseDelivery không đảo (applied = false) → không cảnh báo carrier-corrected.
func TestMutM3_CarrierReversalNotAppliedNoAlert(t *testing.T) {
	t.Parallel()
	e, o, _, _, s := deliveredD1(t)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE ord.orders SET status = 'confirmed' WHERE id = $1", o.ID)
		return err //nolint:wrapcheck // test
	})
	want := []shipstate.Effect{shipstate.EffDeliveryReversed, shipstate.EffReturning}
	if got := e.apply(s.ID, ev("r", fulfillment.CanonReturning, 17, 0)).Effects; !slices.Equal(got, want) {
		t.Fatalf("tác động = %v, muốn %v", got, want)
	}
	e.shipmentIs(s.ID, fulfillment.StatusReturning)
	if n := e.historyReason(o.ID, "carrier_corrected"); n != 0 {
		t.Fatalf("lịch sử đơn carrier_corrected = %d, muốn 0 (không đảo)", n)
	}
	if a := e.correctedAlerts(); len(a) != 0 {
		t.Fatalf("cảnh báo carrier-corrected = %v, muốn không (đơn không được đảo)", a)
	}
}

// Mutation M3 (gremlins): khóa sự kiện dài đúng 200 ký tự (CHECK của shipment_events) được nhận; lần áp của hãng không
// ghi người làm → loại "carrier" theo nguồn (lịch sử đơn ghi carrier); raw_status rỗng → lấy mã chuẩn, có giá trị →
// giữ nguyên.
func TestMutM3_ApplyKeyLimitActorRawStatus(t *testing.T) {
	t.Parallel()
	e, o, _, _, s := newD1Shipment(t)
	pick := ev(strings.Repeat("k", 200), fulfillment.CanonPickedUp, 8, 0)
	pick.RawStatus = ""
	in := e.input(s.ID, pick, ev("d", fulfillment.CanonDelivered, 15, 0))
	in.Actor = order.Actor{TenantID: e.tenant}
	if _, err := e.tryApply(in); err != nil {
		t.Fatalf("ApplyTracking: %v", err)
	}
	e.shipmentIs(s.ID, fulfillment.StatusDelivered)
	e.orderIs(o.ID, order.StatusDelivered)
	for key, want := range map[string]string{pick.Key: string(fulfillment.CanonPickedUp), "d": "raw-" + string(fulfillment.CanonDelivered)} {
		if n := e.count(`SELECT count(*) FROM fulfillment.shipment_events WHERE shipment_id = $1 AND event_key = $2
			AND raw_status = $3 AND raw->>'rawStatus' = $3`, s.ID, key, want); n != 1 {
			t.Errorf("sự kiện %.10s…: raw_status khác %q", key, want)
		}
	}
	if n := e.count(`SELECT count(*) FROM ord.order_status_history WHERE order_id = $1 AND to_status = 'delivered'
		AND actor_type = 'carrier'`, o.ID); n != 1 {
		t.Errorf("lịch sử đơn delivered người làm carrier = %d, muốn 1", n)
	}
}
