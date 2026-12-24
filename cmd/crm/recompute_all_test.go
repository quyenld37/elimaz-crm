package main

import (
	"bytes"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/inventory/invtest"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
	"elimaz.com.vn/crm/internal/testkit"
)

// oldCustomer tạo ở tenant một khách đã mua: mỗi mốc trong at là một đơn giao xong lúc đó; không chạy consumer, rồi ghi
// tay số cũ (đủ số đơn, chưa có ngày mua) như khách có từ trước migration 0809.
func oldCustomer(t *testing.T, s *testkit.Staff, tenant uuid.UUID, shop *invtest.Shop, user uuid.UUID, at ...time.Time,
) uuid.UUID {
	t.Helper()
	cw := customer.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
	ow := order.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
	staff := order.Actor{TenantID: tenant, UserID: user}
	carrier := order.Actor{TenantID: tenant, Type: inventory.ActorCarrier}
	var id uuid.UUID
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		c, err := cw.CreateCustomer(t.Context(), tx, customer.CreateInput{FullName: "Khách cũ"},
			customer.Actor{Type: customer.ActorSystem}, at[0])
		id = c.ID
		return err //nolint:wrapcheck // test
	})
	for _, now := range at {
		var v uuid.UUID
		s.Exec(t, tenant, func(tx pgx.Tx) error {
			v = shop.Variant(t, tx, shop.Seller, 100000, 5)
			return nil
		})
		var o order.Order
		s.Exec(t, tenant, func(tx pgx.Tx) error {
			res, err := ow.Create(t.Context(), tx, order.CreateInput{
				IdempotencyKey: uuid.New(), Channel: order.ChannelManual, Intent: order.IntentConfirmed, SellerID: shop.Seller,
				WarehouseID: shop.Warehouse, Customer: customer.OrderCustomerInput{CustomerID: &id},
				Lines: []order.LineInput{{VariantID: v, Quantity: 1}},
				ShipAddress: &order.ShipAddress{
					Name: "Chị Lan", Phone: logging.Phone("0901234567"), Line: "12 Lê Lợi", ProvinceCode: "T01", WardCode: "T01001",
				},
			}, staff, now)
			o = res.Order
			return err //nolint:wrapcheck // test
		})
		shipment := uuid.New()
		s.Exec(t, tenant, func(tx pgx.Tx) error {
			testkit.StubShipment(t, tx, o.ID, shipment)
			return nil
		})
		s.Exec(t, tenant, func(tx pgx.Tx) error {
			return ow.AttachShipmentBy(t.Context(), tx, shop.Seller, o.ID, shipment, staff, now)
		})
		s.Exec(t, tenant, func(tx pgx.Tx) error {
			_, err := ow.OnShipmentEvent(t.Context(), tx, shop.Seller, o.ID, shipment, order.StepDelivered, carrier, now)
			return err //nolint:wrapcheck // test
		})
	}
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE customer.customers SET order_count = $2, delivered_count = $2,
			lifecycle = 'customer', last_order_at = $3 WHERE id = $1`, id, len(at), at[len(at)-1])
		return err //nolint:wrapcheck // test
	})
	return id
}

// backfillTarget: khách cũ cần điền ngày mua, kèm ngày mong đợi.
type backfillTarget struct {
	tenant, id  uuid.UUID
	first, last time.Time
}

// seedOldCustomers dựng 3 khách cũ: một ở tenant A, hai ở tenant B.
func seedOldCustomers(t *testing.T, s *testkit.Staff) []backfillTarget {
	t.Helper()
	day := func(d int) time.Time { return time.Date(2027, time.January, d, 3, 0, 0, 0, time.UTC) }
	var targets []backfillTarget
	for code, orders := range map[string][][]time.Time{"A": {{day(2)}}, "B": {{day(3), day(13)}, {day(4)}}} {
		tenant := s.Tenant(t, code)
		user := s.User(t, tenant, "nv-kh1-"+code+"@elimaz.test", "active")
		var shop *invtest.Shop
		s.Exec(t, tenant, func(tx pgx.Tx) error {
			shop = invtest.NewShop(t, tx, tenant)
			return order.EnsureDefaults(t.Context(), tx, tenant)
		})
		for _, at := range orders {
			id := oldCustomer(t, s, tenant, shop, user, at...)
			targets = append(targets, backfillTarget{tenant, id, at[0], at[len(at)-1]})
		}
	}
	return targets
}

type numbers struct {
	orders int
	spent  int64
}

// sameNumbers ghi số của lần chạy đầu vào first, các lần sau phải giống.
func sameNumbers(t *testing.T, run, i int, first *[]numbers, orders int, spent int64) {
	t.Helper()
	got := numbers{orders, spent}
	if run == 0 {
		*first = append(*first, got)
	} else if got != (*first)[i] {
		t.Errorf("khách %d: chạy lần hai đổi số: %+v → %+v", i, (*first)[i], got)
	}
}

// KH-1: khách có sẵn số cũ → `crm recompute-all-customer-stats` điền đủ ngày mua ở mọi tenant; chạy lần hai không đổi gì,
// không tăng version.
func TestBackfillPurchaseDates(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	s.SeedAdminUnits(t)
	targets := seedOldCustomers(t, s)

	type row struct {
		First, Last *time.Time
		Orders      int
		Spent       int64
		Version     int64
		Updated     time.Time
	}
	read := func(c backfillTarget) row {
		t.Helper()
		var r row
		s.Exec(t, c.tenant, func(tx pgx.Tx) error {
			return tx.QueryRow(t.Context(), `SELECT first_purchase_at, last_purchase_at, order_count, total_spent, version,
				updated_at FROM customer.customers WHERE id = $1`, c.id).
				Scan(&r.First, &r.Last, &r.Orders, &r.Spent, &r.Version, &r.Updated)
		})
		return r
	}
	before := make([]row, len(targets))
	for i, c := range targets {
		if before[i] = read(c); before[i].First != nil || before[i].Last != nil {
			t.Fatalf("trước lệnh đã có ngày mua: %+v", before[i])
		}
	}

	getenv := recomputeEnvVars(s.App.Pool.Config().ConnString())
	var first []numbers
	for run1 := range 2 {
		var out, errOut bytes.Buffer
		if code := run(t.Context(), []string{recomputeAllCommand}, getenv, &out, &errOut); code != exitOK {
			t.Fatalf("lần %d: mã thoát %d, stderr %s", run1+1, code, errOut.String())
		}
		if !strings.Contains(out.String(), "đã tính lại 3 khách") {
			t.Errorf("lần %d: kết quả %q, mong 3 khách", run1+1, out.String())
		}
		for i, c := range targets {
			r := read(c)
			if r.First == nil || r.Last == nil || !r.First.Equal(c.first) || !r.Last.Equal(c.last) {
				t.Errorf("lần %d, khách %d: ngày mua %v, %v; muốn %v, %v", run1+1, i, r.First, r.Last, c.first, c.last)
			}
			if r.Version != before[i].Version || !r.Updated.Equal(before[i].Updated) {
				t.Errorf("lần %d, khách %d: version hay updated_at đổi", run1+1, i)
			}
			sameNumbers(t, run1, i, &first, r.Orders, r.Spent)
		}
	}
}
