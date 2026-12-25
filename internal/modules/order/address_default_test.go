package order_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
)

// Địa chỉ mặc định của khách lúc xác nhận đơn (Đơn hàng PR 8).

// defaultLine là số nhà của địa chỉ mặc định của khách trong các test này (khác fullAddress).
const defaultLine = "8 Hai Bà Trưng"

// customerWithDefault tạo khách có địa chỉ mặc định đủ tỉnh, xã.
func (e *orderEnv) customerWithDefault() uuid.UUID {
	e.t.Helper()
	c := e.newCustomer("Chị Lan", "0901000001")
	if err := e.app(func(tx pgx.Tx) error {
		w := customer.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
		_, err := w.AddAddress(e.t.Context(), tx, c.ID, customer.AddressInput{
			Name: "Chị Lan", Phone: "0901000002", Line: defaultLine, ProvinceCode: "T01", WardCode: "T01001",
		}, true, customer.Actor{ID: e.actor.UserID}, e.now())
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("thêm địa chỉ mặc định: %v", err)
	}
	return c.ID
}

// orderOf tạo đơn ý định intent của khách c, địa chỉ addr (nil: không địa chỉ).
func (e *orderEnv) orderOf(c uuid.UUID, intent string, addr *order.ShipAddress) order.Order {
	e.t.Helper()
	in := e.m2Input(0, ln(e.variant(100000, 5), 1, 0))
	in.Customer, in.Intent, in.ShipAddress = customer.OrderCustomerInput{CustomerID: &c}, intent, addr
	return e.mustCreateM2(in).Order
}

// Đơn chưa có địa chỉ, khách có địa chỉ mặc định: xác nhận được, địa chỉ chép vào đơn, order.updated (version 2) trước
// order.confirmed (version 3); audit chỉ ghi cờ addressFilled.
func TestConfirm_FillsDefaultAddress(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	c := e.customerWithDefault()
	for _, intent := range []string{order.IntentNew, order.IntentDraft} {
		o := e.orderOf(c, intent, nil)
		got, err := e.confirm(o.ID, o.Version, e.actor, e.now())
		if err != nil {
			t.Fatalf("%s: Confirm: %v", intent, err)
		}
		if a := got.ShipAddress; got.Status != order.StatusConfirmed || got.Version != 3 || !got.AddressComplete ||
			string(a.Line) != defaultLine || a.ProvinceCode != "T01" || a.WardCode != "T01001" {
			t.Errorf("%s: sau xác nhận: %+v", intent, got)
		}
		if e.eventCount(o.ID, order.TopicOrderUpdated, 2) != 1 || e.eventCount(o.ID, order.TopicOrderConfirmed, 3) != 1 {
			t.Errorf("%s: thiếu order.updated seq 2 hay order.confirmed seq 3", intent)
		}
		if got.AuditFields()["addressFilled"] != true {
			t.Errorf("%s: audit thiếu addressFilled: %v", intent, got.AuditFields())
		}
		if e.get(o.ID).AddressFilled {
			t.Errorf("%s: đọc lại đơn không được mang cờ addressFilled", intent)
		}
	}
}

// Đơn đã có địa chỉ thì giữ nguyên dù khách có địa chỉ mặc định khác: đủ → xác nhận, không order.updated; thiếu xã →
// ErrAddressIncomplete, đơn không đổi.
func TestConfirm_KeepsOwnAddress(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	c := e.customerWithDefault()
	o := e.orderOf(c, order.IntentNew, fullAddress())
	got, err := e.confirm(o.ID, o.Version, e.actor, e.now())
	if err != nil {
		t.Fatalf("Confirm: %v", err)
	}
	if got.ShipAddress != o.ShipAddress || got.Version != 2 || got.AddressFilled {
		t.Errorf("địa chỉ của đơn bị đổi: %+v", got)
	}
	partial := fullAddress()
	partial.WardCode = ""
	p := e.orderOf(c, order.IntentNew, partial)
	e.wantAddressIncomplete(p)
}

// Đơn không địa chỉ, khách không có địa chỉ mặc định dùng được: ErrAddressIncomplete, đơn không đổi.
func TestConfirm_NoAddress(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	e.wantAddressIncomplete(e.createIntent(order.IntentNew, nil, 0))

	c := e.customerWithDefault()
	e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customer_addresses SET ward_code = '' WHERE customer_id = $1`, c)
	e.wantAddressIncomplete(e.orderOf(c, order.IntentNew, nil))
}

// wantAddressIncomplete: xác nhận đơn o → ErrAddressIncomplete, trạng thái, version, địa chỉ của o không đổi.
func (e *orderEnv) wantAddressIncomplete(o order.Order) {
	e.t.Helper()
	if _, err := e.confirm(o.ID, o.Version, e.actor, e.now()); !errors.Is(err, order.ErrAddressIncomplete) {
		e.t.Errorf("xác nhận: %v, mong ErrAddressIncomplete", err)
	}
	if got := e.get(o.ID); got.Status != o.Status || got.Version != o.Version || got.ShipAddress != o.ShipAddress {
		e.t.Errorf("đơn bị đổi: %+v", got)
	}
}
