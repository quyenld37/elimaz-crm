package fulfillment_test

import (
	"context"
	"errors"
	"slices"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/carriers/fake"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
)

// partialCarrier là hãng giả nhận giao một phần (Capabilities.PartialDelivery, như SPX) và nhớ danh sách món của mỗi
// lần tạo theo mã vận đơn CRM.
type partialCarrier struct {
	*fake.Carrier

	mu    sync.Mutex
	items map[string][]fulfillment.ParcelItem
}

func (*partialCarrier) Capabilities() fulfillment.Capabilities {
	return fulfillment.Capabilities{Create: true, LookupByRef: true, PartialDelivery: true}
}

func (p *partialCarrier) CreateShipment(ctx context.Context, acc fulfillment.Account, r fulfillment.CreateRequest) (fulfillment.CreateResult, error) {
	p.mu.Lock()
	p.items[r.Code] = slices.Clone(r.Items)
	p.mu.Unlock()
	return p.Carrier.CreateShipment(ctx, acc, r) //nolint:wrapcheck // test
}

func (p *partialCarrier) sent(code string) []fulfillment.ParcelItem {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.items[code]
}

// usePartialCarrier đặt hãng của Service và lệnh tạo là partialCarrier bọc hãng giả của e.
func (e *shipEnv) usePartialCarrier() *partialCarrier {
	e.t.Helper()
	pc := &partialCarrier{Carrier: e.carrier, items: map[string][]fulfillment.ParcelItem{}}
	o := fulfillment.CommandOptions{
		DB: e.staff.App, Adapters: []fulfillment.CarrierAdapter{pc},
		Events: events.NewRegistry(), Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{},
	}
	e.svc = fulfillment.New(fulfillment.Deps{
		DB: o.DB, Queue: o.Queue, Events: o.Events, Bus: o.Realtime, Carriers: mustRegistry(e.t, pc),
	}).Service
	e.useCommands([]commands.Handler{fulfillment.NewCreateCommand(o)})
	return pc
}

// Task 625 (QĐ-625-4, 5): giao một phần với hãng nhận tùy chọn đó → lệnh tạo nhận danh sách món từ dòng đơn (tên chụp,
// gam của biến thể, giá sau giảm mỗi món; lẻ đồng tách dòng để tổng khớp net_amount). Biến thể chưa có cân nặng →
// ErrItemWeightMissing (bọc ErrShipInvalid), không vận đơn. Không bật, hay hãng không nhận tùy chọn → không món, không
// đòi cân nặng. Mặc định giao một phần của tài khoản áp khi đơn không có tùy chọn riêng; "deny" của đơn thắng.
func TestShip_PartialItems(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	pc := e.usePartialCarrier()
	allow := fulfillment.Options{PartialDelivery: fulfillment.PartialAllow}

	o, v := e.order(3) // 3 × 250.000
	_, err := e.ship(fulfillment.ShipInput{OrderID: o.ID, CarrierAccountID: e.account, Options: allow})
	if !errors.Is(err, fulfillment.ErrItemWeightMissing) || !errors.Is(err, fulfillment.ErrShipInvalid) {
		t.Fatalf("chưa có cân nặng: %v, muốn ErrItemWeightMissing + ErrShipInvalid", err)
	}
	if n := e.count("SELECT count(*) FROM fulfillment.shipments WHERE order_id = $1", o.ID); n != 0 {
		t.Fatalf("%d vận đơn, muốn 0", n)
	}
	e.ownerExec("UPDATE catalog.variants SET weight_grams = 320 WHERE id = $1", v)
	// Giảm dòng 1 đ: net 749.999 / 3 món → 1 món 249.999 + 2 món 250.000 (tổng tiền đơn sửa cùng transaction).
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), `UPDATE ord.order_items SET line_discount = line_discount + 1,
			net_amount = net_amount - 1 WHERE order_id = $1`, o.ID); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), `UPDATE ord.orders SET line_discount_total = line_discount_total + 1,
			discount_total = discount_total + 1, grand_total = grand_total - 1, cod_amount = cod_amount - 1 WHERE id = $1`, o.ID)
		return err //nolint:wrapcheck // test
	})
	s, err := e.ship(fulfillment.ShipInput{OrderID: o.ID, CarrierAccountID: e.account, Options: allow})
	if err != nil {
		t.Fatalf("giao một phần: %v", err)
	}
	e.drain()
	name := o.Items[0].Name
	want := []fulfillment.ParcelItem{
		{Name: name, WeightGrams: 320, Price: 249999, Qty: 1},
		{Name: name, WeightGrams: 320, Price: 250000, Qty: 2},
	}
	if got := pc.sent(s.Code); !slices.Equal(got, want) {
		t.Fatalf("món gửi hãng = %+v, muốn %+v", got, want)
	}
	if v := e.view(s.ID); v.Options.PartialDelivery != fulfillment.PartialAllow {
		t.Errorf("vận đơn không nhớ tùy chọn: %+v", v.Options)
	}

	// Không bật: không món, không đòi cân nặng (biến thể mới chưa có cân nặng).
	o2, _ := e.order(1)
	s2, err := e.ship(fulfillment.ShipInput{OrderID: o2.ID, CarrierAccountID: e.account})
	if err != nil {
		t.Fatalf("không bật giao một phần: %v", err)
	}
	e.drain()
	if got := pc.sent(s2.Code); len(got) != 0 {
		t.Errorf("không bật mà gửi món: %+v", got)
	}

	// Mặc định của tài khoản: allow → đòi cân nặng; đơn ghi "deny" → không món.
	e.ownerExec(`UPDATE fulfillment.carrier_accounts SET default_options = '{"partialDelivery":"allow"}' WHERE id = $1`, e.account)
	o3, _ := e.order(1)
	if _, err := e.ship(fulfillment.ShipInput{OrderID: o3.ID, CarrierAccountID: e.account}); !errors.Is(err, fulfillment.ErrItemWeightMissing) {
		t.Fatalf("mặc định tài khoản allow: %v, muốn ErrItemWeightMissing", err)
	}
	s3, err := e.ship(fulfillment.ShipInput{
		OrderID: o3.ID, CarrierAccountID: e.account, Options: fulfillment.Options{PartialDelivery: fulfillment.PartialDeny},
	})
	if err != nil {
		t.Fatalf("đơn deny: %v", err)
	}
	e.drain()
	if got := pc.sent(s3.Code); len(got) != 0 {
		t.Errorf("deny mà gửi món: %+v", got)
	}
}

// Hãng không nhận giao một phần (hãng giả thường): allow không dựng món, không đòi cân nặng.
func TestShip_PartialItemsUnsupportedCarrier(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	o, _ := e.order(1)
	if _, err := e.ship(fulfillment.ShipInput{
		OrderID: o.ID, CarrierAccountID: e.account, Options: fulfillment.Options{PartialDelivery: fulfillment.PartialAllow},
	}); err != nil {
		t.Fatalf("hãng không nhận giao một phần: %v", err)
	}
}

// Phí giao một phần hãng báo (fee_breakdown.partial_delivery) hiện ở dòng báo phí ok; không có hay 0 → nil.
func TestListQuotes_PartialDeliveryFee(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	o, _ := e.order(1)
	req := uuid.New()
	for _, b := range []string{`{"basic": 25000, "partial_delivery": 3000}`, `{"basic": 25000, "partial_delivery": 0}`} {
		e.ownerExec(`INSERT INTO fulfillment.shipping_quotes (tenant_id, order_id, request_id, carrier_account_id, carrier_key,
			status, service, fee_total, fee_breakdown, input_hash, valid_until)
			VALUES ($1, $2, $3, $4, 'fake', 'ok', CASE WHEN $5::jsonb->>'partial_delivery' = '0' THEN '1' ELSE '2' END,
			28000, $5::jsonb, '\x00', now() + interval '1 hour')`, e.tenant, o.ID, req, e.account, b)
	}
	var rows []fulfillment.QuoteRow
	if err := e.app(func(tx pgx.Tx) (err error) {
		_, rows, err = e.svc.ListQuotes(t.Context(), tx, o.ID, &req)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	got := map[string]*int64{}
	for _, r := range rows {
		got[r.Service] = r.PartialDeliveryFee
	}
	if f := got["2"]; f == nil || *f != 3000 {
		t.Errorf("dịch vụ có phí giao một phần: %v", f)
	}
	if f, ok := got["1"]; !ok || f != nil {
		t.Errorf("phí 0 phải là nil: %v %v", f, ok)
	}
}
