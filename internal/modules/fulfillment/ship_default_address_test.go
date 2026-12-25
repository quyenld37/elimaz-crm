package fulfillment_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
)

// clearedOrder tạo đơn confirmed rồi xóa trống địa chỉ giao (đơn cũ xác nhận khi chưa bắt buộc địa chỉ).
func (e *shipEnv) clearedOrder() order.Order {
	e.t.Helper()
	o, _ := e.order(1)
	e.staff.ExecSQL(e.t, e.tenant, `UPDATE ord.orders SET ship_address = '{}', ship_phone = '', ship_phone_reversed = '',
		address_complete = false WHERE id = $1`, o.ID)
	return o
}

func (e *shipEnv) shipPlain(id uuid.UUID) (fulfillment.ShipmentView, error) {
	return e.ship(fulfillment.ShipInput{OrderID: id, CarrierAccountID: e.account})
}

// Gửi hãng đơn trống địa chỉ: khách có địa chỉ mặc định → chép vào đơn và vận đơn, order.updated, audit có addressFilled;
// đơn đã có địa chỉ thì không đổi; khách không có địa chỉ mặc định → đơn không đổi địa chỉ.
func TestShip_FillsDefaultAddress(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	e.staff.SeedAdminUnits(t)
	addDefault := func(o order.Order) {
		if err := e.app(func(tx pgx.Tx) error {
			w := customer.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
			_, err := w.AddAddress(t.Context(), tx, o.CustomerID, customer.AddressInput{
				Name: "Chị Lan", Phone: "0901000002", Line: "8 Hai Bà Trưng", ProvinceCode: "T01", WardCode: "T01001",
			}, true, customer.Actor{ID: e.actor.UserID}, o.UpdatedAt)
			return err //nolint:wrapcheck // test
		}); err != nil {
			t.Fatalf("thêm địa chỉ mặc định: %v", err)
		}
	}
	o := e.clearedOrder()
	addDefault(o)
	v, err := e.shipPlain(o.ID)
	if err != nil {
		t.Fatalf("Ship: %v", err)
	}
	if !v.AddressFilled || v.AuditFields()["addressFilled"] != true {
		t.Errorf("vận đơn không báo đã điền địa chỉ: %+v", v)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND address_complete
		AND ship_address->>'line' = '8 Hai Bà Trưng' AND ship_address->>'wardCode' = 'T01001'`, o.ID); n != 1 {
		t.Error("địa chỉ mặc định chưa vào đơn")
	}
	if n := e.count(`SELECT count(*) FROM fulfillment.shipments WHERE id = $1 AND ship_to::text LIKE '%8 Hai Bà Trưng%'`, v.ID); n != 1 {
		t.Error("bản chụp địa chỉ của vận đơn không phải địa chỉ mặc định")
	}
	if n := e.count(`SELECT count(*) FROM platform.domain_events WHERE aggregate_id = $1 AND topic = 'order.updated'
		AND seq = $2`, o.ID.String(), o.Version+1); n != 1 {
		t.Errorf("order.updated seq %d: %d dòng", o.Version+1, n)
	}

	own, _ := e.order(1)
	addDefault(own)
	if v, err = e.shipPlain(own.ID); err != nil || v.AddressFilled {
		t.Errorf("đơn đã có địa chỉ: %+v %v", v, err)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND ship_address->>'line' = '12 Lê Lợi, Q1'`, own.ID); n != 1 {
		t.Error("địa chỉ riêng của đơn bị đổi")
	}

	none := e.clearedOrder()
	if v, err = e.shipPlain(none.ID); v.AddressFilled {
		t.Errorf("khách không có địa chỉ mặc định: %+v %v", v, err)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND NOT address_complete`, none.ID); n != 1 {
		t.Error("đơn không có gì để điền lại bị đổi")
	}
}
