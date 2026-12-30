package fulfillment_test

import (
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// dispatchAddr là địa chỉ giao đủ tỉnh, xã cho test dữ kiện tự gửi (mã tùy ý: test không gọi hãng).
func dispatchAddr(name, phone, line string) order.ShipAddress {
	return order.ShipAddress{Name: name, Phone: logging.Phone(phone), Line: logging.Address(line), ProvinceCode: "T01", WardCode: "T01001"}
}

func (e *shipEnv) orderTo(addr order.ShipAddress, qty int32) order.Order {
	e.t.Helper()
	o, _ := e.orderFrom(qty, &addr)
	return o
}

func (e *shipEnv) dispatchFacts(id uuid.UUID, now time.Time) (fulfillment.DispatchFacts, error) {
	var f fulfillment.DispatchFacts
	err := e.app(func(tx pgx.Tx) (err error) {
		f, err = fulfillment.LoadDispatchFacts(e.t.Context(), tx, fulfillment.DefaultAutoDispatchSettings(), e.seller, id, now)
		return err //nolint:wrapcheck // test
	})
	return f, err
}

// returnedAt đặt đơn id sang returned với dòng lịch sử chuyển sang returned lúc at (dựng dữ liệu bằng chủ bảng).
func (e *shipEnv) returnedAt(id uuid.UUID, at time.Time) {
	e.ownerExec(`UPDATE ord.orders SET status = 'returned', confirmed_at = coalesce(confirmed_at, now()) WHERE id = $1`, id)
	e.ownerExec(`INSERT INTO ord.order_status_history (tenant_id, order_id, from_status, to_status, actor_type, occurred_at)
		VALUES ($1, $2, 'confirmed', 'returned', 'carrier', $3)`, e.tenant, id, at)
}

// LoadDispatchFacts (Task 581) trên PostgreSQL thật: dữ kiện của đơn, khách gốc (chỉ số, thẻ của cả nhóm), lần hoàn
// trong 180 ngày (biên ngày 181 không tính), phiên kiểm kho mở sổ, tài khoản mặc định của kho, khách khác cùng địa chỉ
// (khóa địa chỉ chuẩn hóa; khác dòng địa chỉ không tính).
func TestLoadDispatchFacts(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	e.staff.SeedAdminUnits(t)
	now := time.Now().UTC().Truncate(time.Second)
	o := e.orderTo(dispatchAddr("Chị Lan", "0901234567", "Số 12, Ngõ 5 Nguyễn Trãi"), 2)
	e.ownerExec(`UPDATE fulfillment.carrier_accounts SET is_default_for_warehouse = true, status = 'active' WHERE id = $1`, e.account)

	f, err := e.dispatchFacts(o.ID, now)
	if err != nil {
		t.Fatal(err)
	}
	checkFreshFacts(t, f, o)

	peer := e.seedDispatchRisk(o, now)

	f, err = e.dispatchFacts(o.ID, now)
	if err != nil {
		t.Fatal(err)
	}
	checkRiskFacts(t, f, peer)

	// Chấm với dữ kiện đã đọc (cộng báo phí, hàng giữ như bên gọi đưa vào): kênh tay → LOẠI; giả kênh web và hãng
	// được bật → Cần duyệt với K3, K4… đúng như dữ liệu.
	f.Quote, f.StockHeld = &fulfillment.DispatchQuote{Fee: 30000}, new(true)
	s := fulfillment.DefaultAutoDispatchSettings()
	if d := fulfillment.EvaluateDispatch(s, 1, f); d.Exclude != fulfillment.ExcludeChannel {
		t.Fatalf("đơn tay phải bị loại: %+v", d)
	}
	f.Channel = order.ChannelWeb
	s.Carriers = map[string]bool{"viettelpost": true, f.CarrierKey: true}
	d := fulfillment.EvaluateDispatch(s, 1, f)
	for code, want := range map[string]string{
		"K1": fulfillment.RuleStatusBlock, "K3": fulfillment.RuleStatusBlock, "K4": fulfillment.RuleStatusPass,
		"K6": fulfillment.RuleStatusPass, "K8": fulfillment.RuleStatusWarn, "H2": fulfillment.RuleStatusBlock,
		"A1": fulfillment.RuleStatusPass,
	} {
		if r, _ := d.Result(code); r.Status != want {
			t.Errorf("%s: %s, muốn %s (%s)", code, r.Status, want, r.Reason)
		}
	}

	// Đơn của người bán khác → order.ErrNotFound.
	errOther := e.app(func(tx pgx.Tx) error {
		_, err := fulfillment.LoadDispatchFacts(t.Context(), tx, s, e.shop.Partner, o.ID, now)
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(errOther, order.ErrNotFound) {
		t.Fatalf("người bán khác: %v", errOther)
	}
}

// checkFreshFacts: dữ kiện của đơn tay mới o (khách mới, kho không kiểm kê, chưa có đơn khác).
func checkFreshFacts(t *testing.T, f fulfillment.DispatchFacts, o order.Order) {
	t.Helper()
	if f.OrderID != o.ID || f.Version != o.Version || f.Status != order.StatusConfirmed || f.Channel != order.ChannelManual ||
		f.OrderType != "ship" || f.CODAmount != o.CODAmount || f.ShippingFeeCharged != 30000 || !f.AddressComplete ||
		f.Phone != "0901234567" || f.WarehouseID != o.WarehouseID {
		t.Fatalf("dữ kiện đơn: %+v", f)
	}
	if f.CarrierKey == "" || f.AccountAvailable == nil || !*f.AccountAvailable {
		t.Fatalf("tài khoản mặc định của kho: %q %v", f.CarrierKey, f.AccountAvailable)
	}
	if f.Customer == nil || f.Customer.Delivered != 0 || f.Customer.RecentReturns != 0 || len(f.Customer.Tags) != 0 {
		t.Fatalf("khách: %+v", f.Customer)
	}
	if len(f.Items) != 1 || f.Items[0].Quantity != 2 || f.PendingSamePhone == nil || *f.PendingSamePhone != 0 {
		t.Fatalf("dòng, đơn cùng SĐT: %+v %v", f.Items, f.PendingSamePhone)
	}
	if f.StocktakeOpen == nil || *f.StocktakeOpen || !f.AddressPeersRead || len(f.AddressPeers) != 0 {
		t.Fatalf("kho, cùng địa chỉ: %v %+v", f.StocktakeOpen, f.AddressPeers)
	}
	if f.Quote != nil || f.StockHeld != nil {
		t.Fatal("báo phí, hàng giữ là việc của bên gọi")
	}
}

// seedDispatchRisk dựng dữ liệu rủi ro quanh đơn o: khách gốc có chỉ số, thẻ "Bom hàng", hai đơn hoàn (ngày 180 và 181),
// phiên kiểm kho mở sổ, khách khác cùng địa chỉ có đơn hoàn, khách thứ ba khác số nhà, một đơn khác cùng SĐT chưa gửi.
// Trả đơn của khách khác cùng địa chỉ.
func (e *shipEnv) seedDispatchRisk(o order.Order, now time.Time) order.Order {
	e.t.Helper()
	// Khách: hồ sơ con gộp vào gốc có chỉ số; thẻ ở hồ sơ con; hai đơn hoàn — một trong 180 ngày, một ở ngày 181.
	var root uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		if err := tx.QueryRow(e.t.Context(), `INSERT INTO customer.customers (tenant_id, full_name, delivered_count, returned_count)
			VALUES ($1, 'Gốc', 4, 2) RETURNING id`, e.tenant).Scan(&root); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(e.t.Context(), `UPDATE customer.customers SET root_id = $2 WHERE id = $1`, o.CustomerID, root)
		return err //nolint:wrapcheck // test
	})
	e.ownerExec(`INSERT INTO customer.customer_tags (tenant_id, name, color) VALUES ($1, 'Bom hàng', 'red')`, e.tenant)
	e.ownerExec(`INSERT INTO customer.customer_tag_links (tenant_id, customer_id, tag_id, source)
		SELECT $1, $2, id, 'staff' FROM customer.customer_tags WHERE name = 'Bom hàng'`, e.tenant, o.CustomerID)
	recent := e.orderTo(dispatchAddr("Chị Lan", "0901234567", "khác"), 1)
	old := e.orderTo(dispatchAddr("Chị Lan", "0901234567", "khác"), 1)
	lost := e.orderTo(dispatchAddr("Chị Lan", "0901234567", "khác"), 1) // hãng làm mất hàng: không tính cho khách
	e.ownerExec(`UPDATE ord.orders SET customer_id = $2 WHERE id = ANY($1)`, []uuid.UUID{recent.ID, old.ID, lost.ID}, o.CustomerID)
	e.returnedAt(recent.ID, now.Add(-180*24*time.Hour))
	e.returnedAt(old.ID, now.Add(-181*24*time.Hour))
	e.returnedAt(lost.ID, now.Add(-24*time.Hour))
	e.ownerExec(`INSERT INTO ord.returns (tenant_id, code, order_id, kind, status, carrier_fault)
		VALUES ($1, 'TH0000876', $2, 'carrier_return', 'restocked', true)`, e.tenant, lost.ID)

	// Kho đang kiểm kê mở sổ.
	e.ownerExec(`INSERT INTO inventory.stocktakes (tenant_id, warehouse_id, code, kind, status)
		VALUES ($1, $2, 'KK-581001', 'opening', 'open')`, e.tenant, o.WarehouseID)

	// Khách khác cùng địa chỉ (viết khác: không dấu, không dấu câu) có đơn hoàn; khách thứ ba khác số nhà.
	peer := e.orderTo(dispatchAddr("Anh Nam", "0911111111", "so 12 ngo 5 nguyen trai"), 1)
	e.returnedAt(peer.ID, now.Add(-time.Hour))
	e.orderTo(dispatchAddr("Chị Hoa", "0922222222", "14 Ngõ 5 Nguyễn Trãi"), 1)
	// Đơn khác cùng SĐT, chưa gửi.
	e.orderTo(dispatchAddr("Chị Lan", "0901234567", "khác nữa"), 1)
	return peer
}

// checkRiskFacts: dữ kiện sau seedDispatchRisk.
func checkRiskFacts(t *testing.T, f fulfillment.DispatchFacts, peer order.Order) {
	t.Helper()
	if c := f.Customer; c == nil || c.Delivered != 4 || c.Returned != 2 || c.RecentReturns != 1 ||
		!slices.Equal(c.Tags, []string{"Bom hàng"}) {
		t.Fatalf("khách gốc: %+v", f.Customer)
	}
	if f.StocktakeOpen == nil || !*f.StocktakeOpen {
		t.Fatal("phiên kiểm kho mở sổ")
	}
	if *f.PendingSamePhone != 1 {
		t.Fatalf("đơn cùng SĐT chưa gửi: %d", *f.PendingSamePhone)
	}
	if len(f.AddressPeers) != 1 || f.AddressPeers[0].CustomerID != peer.CustomerID || !f.AddressPeers[0].Returned ||
		f.AddressPeers[0].Customer == nil {
		t.Fatalf("khách khác cùng địa chỉ: %+v", f.AddressPeers)
	}
}

// Lựa chọn hãng của khách trên web: tài khoản active hiện trên web → dùng được; tài khoản tạm dừng, hay lựa chọn có vấn
// đề → A4 chặn; tài khoản không còn → A4 chặn.
func TestLoadDispatchFactsWebChoice(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	e.staff.SeedAdminUnits(t)
	now := time.Now().UTC()
	o := e.orderTo(dispatchAddr("Chị Lan", "0901234567", "12 Lê Lợi"), 1)
	e.ownerExec(`UPDATE ord.orders SET channel = 'web' WHERE id = $1`, o.ID)
	choice := func(account uuid.UUID, problem string) {
		e.ownerExec(`UPDATE ord.orders SET web_shipping = jsonb_build_object('accountId', $2::text, 'carrierKey', 'fake',
			'service', 'STD', 'fee', 30000, 'problem', $3::text) WHERE id = $1`, o.ID, account, problem)
	}
	cases := []struct {
		name    string
		prepare func()
		want    bool
	}{
		{"active hiện trên web", func() {
			e.ownerExec(`UPDATE fulfillment.carrier_accounts SET status = 'active', show_on_web = true WHERE id = $1`, e.account)
			choice(e.account, "")
		}, true},
		{"lựa chọn có vấn đề", func() { choice(e.account, "fee_mismatch") }, false},
		{"tài khoản tạm dừng", func() {
			e.ownerExec(`UPDATE fulfillment.carrier_accounts SET status = 'paused' WHERE id = $1`, e.account)
			choice(e.account, "")
		}, false},
		{"tài khoản của người bán khác", func() {
			e.ownerExec(`UPDATE fulfillment.carrier_accounts SET status = 'active', show_on_web = true WHERE id = $1`, e.shop.PartnerAccount)
			choice(e.shop.PartnerAccount, "")
		}, false},
		{"tài khoản không còn", func() { choice(uuid.New(), "") }, false},
	}
	for _, c := range cases {
		c.prepare()
		f, err := e.dispatchFacts(o.ID, now)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if f.AccountAvailable == nil || *f.AccountAvailable != c.want || f.CarrierKey == "" {
			t.Fatalf("%s: %q %v, muốn %v", c.name, f.CarrierKey, f.AccountAvailable, c.want)
		}
	}
}
