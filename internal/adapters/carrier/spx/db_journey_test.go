package spx_test

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/shiptest"
)

// Adapter SPX thật nối database thật: đơn trong database → lệnh tạo gọi spxtest → đẩy mã trạng thái ở spxtest → lệnh tra
// → vận đơn, đơn, tồn, sổ COD. Mỗi kiện một biến thể tồn 5 và một đơn 1 cái: 250.000 + ship 30.000 = COD 280.000.

const journeyCOD = 280000

// dbEnv: tenant A có tài khoản SPX active, worker chạy lệnh và consumer thật của fulfillment, cùng consumer sổ COD, tiền hoàn.
type dbEnv struct {
	*env

	staff        *testkit.Staff
	shop         *shiptest.Shop
	tenant, user uuid.UUID
	account      uuid.UUID
	now          time.Time // đồng hồ của Service, chỉ đổi giữa hai lần chạy worker
	reg          *events.Registry
	svc          *fulfillment.Service
	cash         *cash.Service
	worker       *queue.Worker
}

func newDBEnv(t *testing.T) *dbEnv {
	t.Helper()
	e := &dbEnv{env: newEnv(t), staff: testkit.OpenStaff(t), now: time.Now().UTC().Truncate(time.Second), reg: events.NewRegistry()}
	e.tenant = e.staff.Tenant(t, "A")
	e.user = e.staff.User(t, e.tenant, "kho@elimaz.test", "active")
	keys, keyErr := fieldcrypt.ParseKeyring(logging.Secret("k1:" + base64.StdEncoding.EncodeToString(make([]byte, 32))))
	carriers, regErr := fulfillment.NewRegistry(e.ad)
	if err := errors.Join(keyErr, regErr); err != nil {
		t.Fatal(err)
	}
	m := fulfillment.New(fulfillment.Deps{
		DB: e.staff.App, Queue: queue.NewQueue(), Events: e.reg, Bus: &realtimetest.RecordingBus{}, Carriers: carriers,
		Keys: keys, Now: func() time.Time { return e.now },
	})
	money := cash.New(cash.Deps{
		DB: e.staff.App, Queue: queue.NewQueue(), Events: e.reg, Bus: &realtimetest.RecordingBus{},
		Now: func() time.Time { return e.now },
	})
	e.svc, e.cash = m.Service, money.Service
	for _, c := range append(m.Consumers(), money.Consumers()...) {
		if err := e.reg.Register(c); err != nil {
			t.Fatal(err)
		}
	}
	e.worker = queue.NewWorker(e.staff.App, e.reg.JobHandlers(), queue.WorkerOptions{
		WorkerID: "test/" + uuid.NewString(), Commands: commands.NewRunner(e.staff.App, m.CommandHandlers()),
	})
	e.setUpShop(t)
	return e
}

// setUpShop dựng kho có địa chỉ lấy hàng, bảng địa giới SPX, và tài khoản SPX active qua lệnh kiểm kết nối thật.
func (e *dbEnv) setUpShop(t *testing.T) {
	t.Helper()
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		e.shop = shiptest.NewShop(t, tx, e.tenant)
		p, err := inventory.GetWarehousePickup(t.Context(), tx, e.shop.Warehouse)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err := inventory.SetWarehousePickup(t.Context(), tx, e.shop.Warehouse, p.Version, inventory.PickupAddress{
			Name: "Kho Thử", Line: "1 Đường Thử", ProvinceCode: "01", WardCode: "00070",
		}, "0900000002"); err != nil {
			return err //nolint:wrapcheck // test
		}
		for key, name := range testLocations() {
			level, code, _ := strings.Cut(key, ":")
			if _, err := tx.Exec(t.Context(), `INSERT INTO fulfillment.carrier_locations
				(tenant_id, carrier_key, level, our_code, carrier_code, carrier_name, synced_at)
				VALUES ($1, $2, $3, $4, $5, $5, now())`, e.tenant, spx.Key, level, code, name); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
	a := fulfillment.Actor{TenantID: e.tenant, UserID: e.user}
	e.app(t, func(tx pgx.Tx) error {
		acc, err := e.svc.CreateAccount(t.Context(), tx, fulfillment.AccountInput{
			SellerID: &e.shop.Seller, CarrierKey: spx.Key, Mode: fulfillment.ModeAPI, Name: "SPX thử",
			ExternalAccountRef: "spx-1", WarehouseID: e.shop.Warehouse, Credentials: e.acc.Creds,
		}, a)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		e.account = acc.ID
		_, err = e.svc.CheckAccount(t.Context(), tx, acc.ID, a)
		return err //nolint:wrapcheck // test
	})
	e.drain(t)
}

func (e *dbEnv) app(t *testing.T, fn func(tx pgx.Tx) error) {
	t.Helper()
	testkit.InTenant(t, e.staff.App, e.tenant, fn)
}

func (e *dbEnv) drain(t *testing.T) {
	t.Helper()
	testkit.DrainDue(t, e.staff.Owner, e.worker)
}

func (e *dbEnv) writer() order.Writer {
	return order.Writer{Events: e.reg, Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
}

// parcel là một đơn đã gửi SPX, đang chờ lấy; start là mốc 0 của các bước đẩy bằng push.
type parcel struct {
	t                    *testing.T
	e                    *dbEnv
	order, ship, variant uuid.UUID
	tracking             string
	start                time.Time
}

// world là mọi thứ một bước hành trình được phép đổi. stock: on_hand, held, in_transit; posts: loại bút toán COD đã ghi
// (mỗi bút toán một chữ, theo abc); review: loại việc "Cần xem" đang mở.
type world struct {
	ship, order   string
	stock         [3]int32
	cod           cash.Balances
	posts, review string
}

// Các trạng thái đích dùng chung của các ca.
func waitingWorld() world {
	return world{ship: "awaiting_pickup", order: order.StatusConfirmed, stock: [3]int32{5, 1, 0}}
}

func shippingWorld() world {
	return world{
		ship: "shipping", order: order.StatusConfirmed, stock: [3]int32{5, 0, 1}, posts: "expected",
		cod: cash.Balances{ToCollect: journeyCOD, SalesClearing: -journeyCOD},
	}
}

func deliveredWorld() world {
	return world{
		ship: "delivered", order: order.StatusDelivered, stock: [3]int32{4, 0, 0}, posts: "collected,expected",
		cod: cash.Balances{CarrierHolding: journeyCOD, SalesClearing: -journeyCOD},
	}
}

func returningWorld() world {
	return world{ship: "returning", order: order.StatusConfirmed, stock: [3]int32{5, 0, 1}, posts: "expected,returned"}
}

func (w world) withReview(kinds string) world { w.review = kinds; return w }

// send tạo đơn, gửi SPX và kiểm vận đơn đã có mã hãng, đang chờ lấy.
func (e *dbEnv) send(t *testing.T) *parcel {
	t.Helper()
	return e.sendPaid(t, 0)
}

// sendPaid như send, khách đã cọc deposit trước khi gửi (0: không cọc).
func (e *dbEnv) sendPaid(t *testing.T, deposit int64) *parcel {
	t.Helper()
	p := &parcel{t: t, e: e, start: e.now}
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		p.variant = e.shop.Variant(t, tx, e.shop.Seller, 250000, 5)
		return nil
	})
	e.app(t, func(tx pgx.Tx) error {
		o, err := e.shop.OrderTo(t.Context(), tx, e.shop.Seller, e.user, 30000, order.ShipAddress{
			Name: "Khách Thử", Phone: "0900000001", Line: "2 Đường Thử", ProvinceCode: "01", WardCode: "00004",
		}, order.ItemInput{VariantID: p.variant, Qty: 1})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if deposit > 0 {
			if _, err := e.cash.RecordPayment(t.Context(), tx, e.tenant, cash.PaymentInput{
				OrderID: o.ID, Method: cash.MethodDeposit, Amount: deposit, Reference: "CK-0001",
			}, cash.Actor{Type: cash.ActorStaff, ID: e.user}); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		v, err := e.svc.Ship(t.Context(), tx, fulfillment.ShipInput{
			OrderID: o.ID, CarrierAccountID: e.account, WeightGrams: 500, DeclaredValue: journeyCOD,
			Options: fulfillment.Options{Payer: "shop", Pickup: true}, OptionsSet: true,
		}, e.staffActor())
		p.order, p.ship = o.ID, v.ID
		return err //nolint:wrapcheck // test
	})
	e.drain(t)
	s := p.shipment()
	p.tracking = s.TrackingCode
	if p.tracking == "" || !e.srv.Has(s.Code) {
		t.Fatalf("SPX giả không có kiện %q, mã hãng %q", s.Code, p.tracking)
	}
	p.is("vừa gửi SPX", waitingWorld())
	return p
}

func (e *dbEnv) staffActor() order.Actor {
	return order.Actor{TenantID: e.tenant, UserID: e.user, Type: "staff"}
}

func (p *parcel) shipment() fulfillment.Shipment {
	p.t.Helper()
	var s fulfillment.Shipment
	p.e.app(p.t, func(tx pgx.Tx) (err error) {
		s, err = fulfillment.Get(p.t.Context(), tx, p.ship)
		return err //nolint:wrapcheck // test
	})
	return s
}

// push thêm bước mã code xảy ra ở giờ thứ hour vào hành trình ở SPX (chưa tra).
func (p *parcel) push(code string, hour int) {
	p.e.srv.Push(p.tracking, fulfillment.CarrierEvent{
		RawStatus: code, OccurredAt: p.start.Add(time.Duration(hour) * time.Hour),
	})
}

// pushAll để SPX báo lần lượt các mã, cách nhau một giờ như push.
func (p *parcel) pushAll(codes []string) {
	p.t.Helper()
	for i, code := range codes {
		p.push(code, i+1)
	}
}

// sync tra vận đơn một lần (nút "Tra lại"), phải tra được. Đồng hồ nhích một phút vì tra lại trong cùng phút là một việc.
func (p *parcel) sync() {
	p.t.Helper()
	p.e.now = p.e.now.Add(time.Minute)
	calls := p.e.srv.Calls(spxtest.OpSearch)
	p.e.app(p.t, func(tx pgx.Tx) error {
		_, err := p.e.svc.SyncShipment(p.t.Context(), tx, p.ship, fulfillment.Actor{TenantID: p.e.tenant, UserID: p.e.user})
		return err //nolint:wrapcheck // test
	})
	p.e.drain(p.t)
	var v fulfillment.ShipmentView
	p.e.app(p.t, func(tx pgx.Tx) (err error) {
		v, err = p.e.svc.ShipmentView(p.t.Context(), tx, p.ship)
		return err //nolint:wrapcheck // test
	})
	if v.LastSyncError != "" || p.e.srv.Calls(spxtest.OpSearch) == calls {
		p.t.Fatalf("tra SPX không thành: lỗi %q, số lần gọi vẫn %d", v.LastSyncError, calls)
	}
}

// step đẩy một mã rồi tra, và kiểm kết quả.
func (p *parcel) step(code string, hour int, want world) {
	p.t.Helper()
	p.push(code, hour)
	p.sync()
	p.is("sau mã "+code, want)
}

func (p *parcel) read() world {
	p.t.Helper()
	var w world
	p.e.app(p.t, func(tx pgx.Tx) error {
		ctx := p.t.Context()
		s, err := fulfillment.Get(ctx, tx, p.ship)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		o, err := order.Get(ctx, tx, p.e.shop.Seller, p.order)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		st, err := inventory.Availability(ctx, tx, p.e.shop.Warehouse, []uuid.UUID{p.variant})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		w = world{ship: string(s.Status), order: o.Status, stock: [3]int32{st[0].OnHand, st[0].Held, st[0].InTransit}}
		if w.cod, err = cash.BalancesFor(ctx, tx, p.ship); err != nil {
			return err //nolint:wrapcheck // test
		}
		return tx.QueryRow(ctx, `SELECT
			(SELECT coalesce(string_agg(kind, ',' ORDER BY kind), '') FROM cash.cod_transfers WHERE shipment_id = $1),
			(SELECT coalesce(string_agg(kind, ',' ORDER BY kind), '') FROM fulfillment.shipment_anomalies
				WHERE shipment_id = $1 AND status = 'open')`, p.ship).Scan(&w.posts, &w.review)
	})
	return w
}

func (p *parcel) is(when string, want world) {
	p.t.Helper()
	if got := p.read(); got != want {
		p.t.Fatalf("%s:\n  có   %+v\n  muốn %+v", when, got, want)
	}
}

// count đếm dòng của câu q với $1 là mã vận đơn.
func (p *parcel) count(q string) int {
	p.t.Helper()
	return p.e.staff.CountIn(p.t, p.e.tenant, q, p.ship)
}

// Mọi mã của testdata/statuses.json và một mã lạ, tới khi vận đơn đang chờ lấy.
func TestDB_EveryCodeFromAwaitingPickup(t *testing.T) {
	t.Parallel()
	cancelled := waitingWorld()
	cancelled.ship = "cancelled" // SPX tự hủy: chỉ gỡ vận đơn, đơn vẫn confirmed và giữ hàng để gửi lại
	cases := map[string]world{
		"1001": waitingWorld(),
		"2001": shippingWorld(),
		"2006": shippingWorld(),
		"3001": waitingWorld().withReview("unmapped_status"),
		"4001": deliveredWorld(),
		"5001": waitingWorld().withReview("unmapped_status"),
		"5002": waitingWorld().withReview("lost_or_damaged"),
		"5003": waitingWorld().withReview("lost_or_damaged"),
		"6001": returningWorld(),
		"6002": waitingWorld().withReview("unmapped_status"),
		"6003": returningWorld(), // hãng báo đã trả shop: còn chờ kho nhận
		"7001": cancelled,
		"9999": waitingWorld().withReview("unmapped_status"),
	}
	var f struct {
		Map map[string]string `json:"map"`
	}
	b, err := os.ReadFile(filepath.Join("testdata", "statuses.json"))
	if err == nil {
		err = json.Unmarshal(b, &f)
	}
	if err != nil || len(f.Map) == 0 {
		t.Fatalf("đọc statuses.json: %v", err)
	}
	for code := range f.Map {
		if _, ok := cases[code]; !ok {
			t.Errorf("mã %s chưa có ca", code)
		}
	}
	e := newDBEnv(t)
	for code, want := range cases {
		t.Run(code, func(t *testing.T) {
			p := e.send(t)
			p.step(code, 1, want)
			var o order.Order
			e.app(t, func(tx pgx.Tx) (err error) {
				o, err = order.Get(t.Context(), tx, e.shop.Seller, p.order)
				return err //nolint:wrapcheck // test
			})
			if attached := o.CurrentShipmentID != nil; attached != (code != "7001") {
				t.Errorf("đơn còn gắn vận đơn = %v", attached)
			}
			if n := p.count(`SELECT count(*) FROM fulfillment.shipments WHERE id = $1
				AND carrier_reported_returned_at IS NOT NULL`); (n == 1) != (code == "6003") {
				t.Errorf("mốc hãng báo đã trả shop = %d", n)
			}
		})
	}
}

// SPX không có mã "giao thất bại": lần giao hỏng là 3001, CRM giữ Đang chuyển và mở việc Cần xem;
// SPX báo tiếp mã CRM hiểu thì việc tự đóng.
func TestDB_FailedAttemptThenDelivered(t *testing.T) {
	t.Parallel()
	p := newDBEnv(t).send(t)
	p.step("2001", 1, shippingWorld())
	p.step("2006", 2, shippingWorld())
	p.step("3001", 3, shippingWorld().withReview("unmapped_status"))
	p.step("2006", 4, shippingWorld())
	p.step("4001", 5, deliveredWorld())
}

func TestDB_FailedAttemptThenReturnedToWarehouse(t *testing.T) {
	t.Parallel()
	e := newDBEnv(t)
	p := e.send(t)
	back := returningWorld()
	p.step("2001", 1, shippingWorld())
	p.step("3001", 2, shippingWorld().withReview("unmapped_status"))
	p.step("6001", 3, back)
	p.step("6003", 4, back)

	e.app(t, func(tx pgx.Tx) error {
		r, err := order.CarrierReturnFor(t.Context(), tx, e.shop.Seller, p.ship)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(r.Items) != 1 || r.Items[0].Quantity != 1 {
			t.Fatalf("phiếu hoàn = %+v, muốn một dòng 1 cái", r.Items)
		}
		_, err = e.writer().ReceiveReturnQty(t.Context(), tx, e.shop.Seller, r.ID, r.Version,
			[]order.ReceiveQtyLine{{OrderItemID: r.Items[0].OrderItemID, Sellable: 1}}, e.staffActor(), e.now)
		return err //nolint:wrapcheck // test
	})
	e.drain(t)
	back.ship, back.order, back.stock = "returned", order.StatusReturned, [3]int32{5, 0, 0}
	p.is("kho đã nhận hàng hoàn", back)
}

// Tra lại cùng hành trình không ghi thêm gì: vận đơn giữ version, không thêm lịch sử, dòng sổ tồn hay bút toán.
func TestDB_RepeatedSyncChangesNothing(t *testing.T) {
	t.Parallel()
	e := newDBEnv(t)
	for _, c := range []struct {
		name  string
		codes []string
		want  world
	}{
		{"đang chuyển", []string{"2001", "2006"}, shippingWorld()},
		{"đã giao", []string{"2001", "2006", "4001"}, deliveredWorld()},
		{"đang hoàn, có mã lạ", []string{"2001", "3001", "6001"}, returningWorld()},
	} {
		t.Run(c.name, func(t *testing.T) {
			p := e.send(t)
			p.pushAll(c.codes)
			p.sync()
			p.is("lần tra đầu", c.want)
			rows := func() [4]int {
				return [4]int{
					int(p.shipment().Version),
					p.count(`SELECT count(*) FROM fulfillment.shipment_events WHERE shipment_id = $1`),
					p.count(`SELECT count(*) FROM inventory.stock_ledger WHERE variant_id =
						(SELECT i.variant_id FROM ord.order_items i JOIN fulfillment.shipments s ON s.order_id = i.order_id
						 WHERE s.id = $1)`),
					p.count(`SELECT count(*) FROM fulfillment.shipment_anomalies WHERE shipment_id = $1`),
				}
			}
			before := rows()
			for range 3 {
				p.sync()
			}
			p.is("tra thêm ba lần", c.want)
			if after := rows(); after != before {
				t.Errorf("version, lịch sử, sổ tồn, việc cần xem = %v, trước đó %v", after, before)
			}
		})
	}
}

func TestDB_OutOfOrderAndLateEvents(t *testing.T) {
	t.Parallel()
	e := newDBEnv(t)

	t.Run("một lần tra, SPX trả đảo thứ tự", func(t *testing.T) {
		p := e.send(t)
		p.push("4001", 3)
		p.push("2006", 2)
		p.push("2001", 1)
		p.sync()
		p.is("áp theo giờ xảy ra", deliveredWorld())
		if n := p.count(`SELECT count(*) FROM fulfillment.shipment_events WHERE shipment_id = $1 AND applied
			AND raw_status IN ('2001', '4001')`); n != 2 {
			t.Errorf("bước đã áp = %d, muốn 2 (2001 rồi 4001)", n)
		}
	})
	for _, c := range []struct {
		name, last string
		want       world
	}{
		{"đã giao", "4001", deliveredWorld()},
		{"đang hoàn", "6001", returningWorld()},
	} {
		t.Run("tin cũ đến sau khi "+c.name, func(t *testing.T) {
			p := e.send(t)
			p.step(c.last, 5, c.want)
			p.step("2001", 1, c.want)
			p.step("2006", 2, c.want)
			if n := p.count(`SELECT count(*) FROM fulfillment.shipment_events WHERE shipment_id = $1 AND NOT applied
				AND ignored_reason = 'older' AND raw_status IN ('2001', '2006')`); n != 2 {
				t.Errorf("tin cũ ghi lịch sử = %d, muốn 2", n)
			}
		})
	}
}

// Mã lạ không chặn mã rõ tới sau, kể cả mã rõ có giờ xảy ra trước mã lạ. Việc Cần xem chỉ tự đóng khi mã rõ xảy ra sau mã lạ.
func TestDB_UnknownCodeThenKnown(t *testing.T) {
	t.Parallel()
	p := newDBEnv(t).send(t)
	const review = "unmapped_status"
	p.step("9999", 5, waitingWorld().withReview(review))
	p.step("2001", 3, shippingWorld().withReview(review))
	p.step("8888", 6, shippingWorld().withReview(review)) // đã có việc mở cùng loại: không mở thêm
	p.step("4001", 7, deliveredWorld())
}

// cancelOrder: nhân viên hủy đơn của kiện theo ý khách; worker chưa chạy nên SPX chưa được gọi.
func (p *parcel) cancelOrder() {
	p.t.Helper()
	p.e.app(p.t, func(tx pgx.Tx) error {
		o, err := order.Get(p.t.Context(), tx, p.e.shop.Seller, p.order)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = p.e.writer().Cancel(p.t.Context(), tx, p.e.shop.Seller, o.ID, o.Version, "", order.CancelCustomerChangedMind, "",
			p.e.staffActor(), p.e.now)
		return err //nolint:wrapcheck // test
	})
	asked := waitingWorld()
	asked.order = order.StatusCancelRequested
	p.is("chờ SPX trả lời", asked)
}

// refunds là các khoản phải hoàn của đơn.
func (p *parcel) refunds() []cash.RefundObligation {
	p.t.Helper()
	var out []cash.RefundObligation
	p.e.app(p.t, func(tx pgx.Tx) (err error) {
		out, _, err = p.e.cash.ListRefundObligations(p.t.Context(), tx, p.e.shop.Seller, cash.RefundFilter{OrderID: &p.order}, nil, 10)
		return err //nolint:wrapcheck // test
	})
	return out
}

// Khách hủy đơn đang chờ lấy: CRM gọi SPX hủy một lần, SPX trả 7001 → đơn hủy, tồn nhả, không bút toán COD.
func TestDB_OrderCancelAcceptedBySPX(t *testing.T) {
	t.Parallel()
	e := newDBEnv(t)
	p := e.send(t)
	p.cancelOrder()
	e.drain(t)
	p.is("SPX đã nhận hủy", world{ship: "cancelled", order: order.StatusCancelled, stock: [3]int32{5, 0, 0}})
	if n := e.srv.Calls(carriertest.OpCancel); n != 1 {
		t.Errorf("gọi SPX hủy %d lần, muốn 1", n)
	}
}

// Đơn đã cọc 100.000 và đã gửi SPX: khoản hoàn cọc chỉ mở khi SPX nhận hủy (đơn cancelled), đúng số cọc, một khoản.
func TestDB_DepositRefundedWhenSPXAcceptsCancel(t *testing.T) {
	t.Parallel()
	const deposit = 100000
	e := newDBEnv(t)
	p := e.sendPaid(t, deposit)
	p.cancelOrder()
	if obs := p.refunds(); len(obs) != 0 {
		t.Fatalf("SPX chưa trả lời mà đã có khoản hoàn: %+v", obs)
	}
	e.drain(t)
	p.is("SPX đã nhận hủy", world{ship: "cancelled", order: order.StatusCancelled, stock: [3]int32{5, 0, 0}})
	obs := p.refunds()
	if len(obs) != 1 || obs[0].Source != cash.RefundOrderCancel || obs[0].Amount != deposit || obs[0].PaidAmount != 0 ||
		obs[0].Status != cash.RefundOpen {
		t.Errorf("khoản hoàn = %+v, muốn một khoản order_cancel %d đang mở", obs, deposit)
	}
}

// SPX đã lấy hàng mà CRM chưa biết (chưa tra): SPX từ chối hủy (13002), CRM tự tra lại rồi theo hành trình thật. Vận đơn, đơn
// không kẹt cancel_requested, đơn không bị hủy, không mở khoản hoàn cọc.
func TestDB_CancelRejectedFollowsRealJourney(t *testing.T) {
	t.Parallel()
	e := newDBEnv(t)
	for _, c := range []struct {
		name  string
		codes []string
		want  world
	}{
		{"đã lấy hàng", []string{"2001"}, shippingWorld()},
		{"SPX tạm giữ (3001)", []string{"2001", "3001"}, shippingWorld().withReview("unmapped_status")},
		{"đã giao", []string{"2001", "4001"}, deliveredWorld()},
		{"đang hoàn", []string{"2001", "6001"}, returningWorld()},
	} {
		t.Run(c.name, func(t *testing.T) {
			p := e.send(t)
			p.pushAll(c.codes)
			calls := e.srv.Calls(carriertest.OpCancel)
			p.cancelOrder()
			e.drain(t)
			p.is("SPX từ chối hủy", c.want)
			if n := e.srv.Calls(carriertest.OpCancel) - calls; n != 1 {
				t.Errorf("gọi SPX hủy %d lần, muốn 1", n)
			}
			if obs := p.refunds(); len(obs) != 0 {
				t.Errorf("đơn không hủy mà có khoản hoàn: %+v", obs)
			}
		})
	}
}

// SPX báo 7001 sau khi đã lấy hàng: hàng không ở kho nên CRM không tự nhả tồn, mở việc Cần xem.
func TestDB_CancelledAfterPickupNeedsReview(t *testing.T) {
	t.Parallel()
	p := newDBEnv(t).send(t)
	p.step("2001", 1, shippingWorld())
	p.step("7001", 2, shippingWorld().withReview("invalid_edge"))
}
