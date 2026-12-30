package invoice_test

import (
	"encoding/json"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/inventory/invtest"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

// Hóa đơn nháp trên PostgreSQL thật (plan hoa-don-dien-tu-may-chu, PR HD-3): đơn tạo và giao qua module order như màn
// hình; module invoice chạy bằng crm_app trong tenancy.WithTenant (RLS thật). Dữ liệu người mua là dữ liệu thử.

// draftAt là lúc khách đặt mọi đơn thử: 10/12/2026 10:00 giờ Việt Nam.
func draftAt() time.Time { return time.Date(2026, 12, 10, 3, 0, 0, 0, time.UTC) }

type draftEnv struct {
	t         *testing.T
	staff     *testkit.Staff
	tenant, b uuid.UUID
	shop      *invtest.Shop
	actor     order.Actor
	v1, v2    uuid.UUID // biến thể 250.000 và 180.000
	consumer  events.Consumer
}

// newDraftEnv: tenant A có kho, hai sản phẩm còn hàng, pháp nhân đã kết nối, dòng Đơn hàng bật từ 01/12/2026, không luật
// chặn nào; tenant B trống.
func newDraftEnv(t *testing.T) *draftEnv {
	t.Helper()
	s := testkit.OpenStaff(t)
	s.SeedAdminUnits(t)
	e := &draftEnv{t: t, staff: s, tenant: s.Tenant(t, "A"), b: s.Tenant(t, "B")}
	e.actor = order.Actor{TenantID: e.tenant, UserID: s.User(t, e.tenant, "nv-hoa-don@elimaz.test", "active")}
	e.consumer = invoice.New(invoice.Deps{}).Consumers()[0]
	s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		e.shop = invtest.NewShop(t, tx, e.tenant)
		e.v1 = e.shop.Variant(t, tx, e.shop.Seller, 250_000, 50)
		e.v2 = e.shop.Variant(t, tx, e.shop.Seller, 180_000, 50)
		return order.EnsureDefaults(t.Context(), tx, e.tenant)
	})
	s.ExecSQL(t, e.tenant, `INSERT INTO invoice.entities (tenant_id, name, tax_code, address, provider, username, series, status)
		VALUES ($1, 'Hộ kinh doanh thử', '0100000001', '1 Phố Thử', 'fake', 'thu', 'C26TEL', 'active')`, e.tenant)
	e.settings(func(st *invoice.Settings) {})
	return e
}

// try chạy fn bằng crm_app trong ngữ cảnh tenant A.
func (e *draftEnv) try(fn func(tx pgx.Tx) error) error {
	return tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, fn) //nolint:wrapcheck // test
}

// app là try, lỗi thì dừng test.
func (e *draftEnv) app(fn func(tx pgx.Tx) error) {
	e.t.Helper()
	err := e.try(fn)
	if err != nil {
		e.t.Fatalf("chạy bằng crm_app: %v", err)
	}
}

// settings lưu cài đặt: bản nền (Đơn hàng bật từ 01/12/2026, tự tạo nháp, không luật chặn, người mua theo tên khách) rồi
// áp edit.
func (e *draftEnv) settings(edit func(*invoice.Settings)) {
	e.t.Helper()
	st := invoice.DefaultSettings()
	st.Orders, st.StartDay, st.Block = true, "2026-12-01", invoice.BlockRules{}
	st.BuyerName, st.BuyerPhone, st.BuyerAddress = "CUSTOMER_NAME", "CUSTOMER_MOBILE", "CUSTOMER_ADDRESS"
	edit(&st)
	e.app(func(tx pgx.Tx) error {
		_, version, err := invoice.GetSettings(e.t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		return invoice.PutSettings(e.t.Context(), tx, version, st, e.actor.UserID)
	})
}

func (e *draftEnv) ow() order.Writer {
	return order.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
}

// place tạo đơn đã xác nhận: 2 chiếc v1 giảm 20.000đ và 1 chiếc v2, phí ship 30.000đ, khách "Chị Mai".
func (e *draftEnv) place() order.Order {
	e.t.Helper()
	const phone = "0900000123"
	var o order.Order
	e.app(func(tx pgx.Tx) error {
		res, err := e.ow().Create(e.t.Context(), tx, order.CreateInput{
			IdempotencyKey: uuid.New(), Channel: order.ChannelWeb, Intent: order.IntentConfirmed, SellerID: e.shop.Seller,
			WarehouseID: e.shop.Warehouse,
			Customer:    customer.OrderCustomerInput{FullName: "Chị Mai", Phone: phone, Source: "web"},
			Lines:       []order.LineInput{{VariantID: e.v1, Quantity: 2, LineDiscount: 20_000}, {VariantID: e.v2, Quantity: 1}},
			ShippingFee: 30_000,
			ShipAddress: &order.ShipAddress{Name: "Chị Mai", Phone: logging.Phone(phone), Line: "12 Lê Lợi", ProvinceCode: "T01", WardCode: "T01001"},
		}, e.actor, draftAt())
		o = res.Order
		return err //nolint:wrapcheck // test
	})
	return o
}

// attach tạo vận đơn giả cho đơn o và gắn vào đơn, trả mã vận đơn.
func (e *draftEnv) attach(o order.Order) uuid.UUID {
	e.t.Helper()
	shipment := uuid.New()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		testkit.StubShipment(e.t, tx, o.ID, shipment)
		return nil
	})
	e.app(func(tx pgx.Tx) error {
		return e.ow().AttachShipmentBy(e.t.Context(), tx, e.shop.Seller, o.ID, shipment, e.actor, draftAt())
	})
	return shipment
}

// deliver gắn vận đơn cho đơn o và báo hãng giao xong (không chạy consumer).
func (e *draftEnv) deliver(o order.Order) {
	e.t.Helper()
	shipment, w := e.attach(o), e.ow()
	e.app(func(tx pgx.Tx) error {
		by := order.Actor{TenantID: e.tenant, Type: inventory.ActorCarrier}
		_, err := w.OnShipmentEvent(e.t.Context(), tx, e.shop.Seller, o.ID, shipment, order.StepDelivered, by, draftAt().Add(time.Hour))
		return err //nolint:wrapcheck // test
	})
}

// deliverPartial gắn vận đơn cho đơn o rồi ghi giao một phần như máy chủ làm (MarkDeliveredPartial và phiếu
// partial_delivery trong cùng transaction): khách nhận 1 chiếc của dòng đầu và cả dòng hai, không nhận 1 chiếc dòng đầu.
func (e *draftEnv) deliverPartial(o order.Order) {
	e.t.Helper()
	shipment, w := e.attach(o), e.ow()
	e.app(func(tx pgx.Tx) error {
		ctx, at := e.t.Context(), draftAt().Add(time.Hour)
		got := []order.DeliveredLine{{OrderItemID: o.Items[0].ID, Qty: 1}, {OrderItemID: o.Items[1].ID, Qty: 1}}
		if _, err := w.MarkDeliveredPartial(ctx, tx, e.shop.Seller, o.ID, shipment, got, e.actor, at); err != nil {
			return err //nolint:wrapcheck // test
		}
		missed := []order.ReturnLineInput{{OrderItemID: o.Items[0].ID, Quantity: 1}}
		_, err := w.CreatePartialReturn(ctx, tx, e.shop.Seller, o.ID, shipment, missed, e.actor, at)
		return err //nolint:wrapcheck // test
	})
}

// delivered là sự kiện order.delivered của đơn o, giao cho consumer.
func (e *draftEnv) delivered(o order.Order) {
	e.t.Helper()
	payload, err := json.Marshal(order.Changed{OrderID: o.ID, SellerID: e.shop.Seller, Status: order.StatusDelivered})
	if err != nil {
		e.t.Fatal(err)
	}
	e.app(func(tx pgx.Tx) error {
		return e.consumer.Handle(e.t.Context(), events.StoredEvent{
			ID: uuid.New(), TenantID: e.tenant, Topic: order.TopicOrderDelivered, AggregateID: o.ID.String(), Payload: payload,
		}, tx)
	})
}

// deliveredOrder: một đơn đã giao và đã qua consumer.
func (e *draftEnv) deliveredOrder() order.Order {
	e.t.Helper()
	o := e.place()
	e.deliver(o)
	e.delivered(o)
	return o
}

// list trả mọi hóa đơn của tenant (crm_app), mới trước.
func (e *draftEnv) list(f invoice.InvoiceFilter) []invoice.Invoice {
	e.t.Helper()
	var out []invoice.Invoice
	e.app(func(tx pgx.Tx) (err error) {
		out, _, err = invoice.ListInvoices(e.t.Context(), tx, f)
		return err //nolint:wrapcheck // test
	})
	return out
}

// only trả hóa đơn duy nhất của tenant; số khác 1 thì dừng test.
func (e *draftEnv) only() invoice.Invoice {
	e.t.Helper()
	all := e.list(invoice.InvoiceFilter{})
	if len(all) != 1 {
		e.t.Fatalf("có %d hóa đơn, muốn đúng 1", len(all))
	}
	return all[0]
}

func (e *draftEnv) rebuild(ids ...uuid.UUID) invoice.BulkResult {
	e.t.Helper()
	var res invoice.BulkResult
	e.app(func(tx pgx.Tx) (err error) {
		res, err = invoice.Rebuild(e.t.Context(), tx, e.tenant, ids, e.actor.UserID)
		return err //nolint:wrapcheck // test
	})
	return res
}

func (e *draftEnv) remove(ids ...uuid.UUID) invoice.BulkResult {
	e.t.Helper()
	var res invoice.BulkResult
	e.app(func(tx pgx.Tx) (err error) {
		res, err = invoice.Delete(e.t.Context(), tx, ids)
		return err //nolint:wrapcheck // test
	})
	return res
}

func (e *draftEnv) create(orderID uuid.UUID) (id uuid.UUID, created bool, err error) {
	err = e.try(func(tx pgx.Tx) (err error) {
		id, created, err = invoice.CreateForOrder(e.t.Context(), tx, e.tenant, e.shop.Seller, orderID, e.actor.UserID)
		return err //nolint:wrapcheck // test
	})
	return id, created, err
}

func lineTotal(inv invoice.Invoice) int64 {
	var sum int64
	for _, l := range inv.Lines {
		sum += l.Amount
	}
	return sum
}

// Sự kiện order.delivered phát lại nhiều lần vẫn ra đúng một hóa đơn nháp, một dòng lịch sử; nội dung khớp đơn: hai dòng
// hàng, tổng 660.000đ (không tính phí ship theo mặc định), người mua theo người nhận của đơn.
func TestOnDelivered_Replay(t *testing.T) {
	t.Parallel()
	e := newDraftEnv(t)
	o := e.place()
	e.deliver(o)
	for range 3 {
		e.delivered(o)
	}
	inv := e.only()
	if inv.Status != invoice.StatusDraft || inv.Ref != o.Code || inv.OrderID != o.ID || inv.Kind != "sale" || inv.Total != 660_000 ||
		lineTotal(inv) != inv.Total || len(inv.Lines) != 2 {
		t.Fatalf("hóa đơn = %+v", inv.AuditFields())
	}
	if inv.Buyer.Name != "Chị Mai" || inv.Buyer.Phone == "" || inv.Buyer.Address == "" || !inv.SoldAt.Equal(draftAt()) {
		t.Errorf("người mua hoặc ngày bán sai: tên %q, ngày %s", inv.Buyer.Name, inv.SoldAt)
	}
	if l := inv.Lines[0]; l.Qty != 2 || l.Amount != 480_000 || l.UnitPrice != 240_000 || l.Unit == "" || l.VariantID == nil || *l.VariantID != e.v1 {
		t.Errorf("dòng đầu = %+v", l)
	}
	var got invoice.Invoice
	e.app(func(tx pgx.Tx) (err error) {
		got, err = invoice.GetInvoice(t.Context(), tx, inv.ID)
		return err //nolint:wrapcheck // test
	})
	if len(got.Events) != 1 || got.Events[0].Kind != invoice.EventCreated || got.Events[0].By != nil {
		t.Errorf("lịch sử = %+v, muốn một dòng created do máy", got.Events)
	}
	// Nhân viên bấm tạo tay cho đơn đã có hóa đơn: trả hóa đơn đó, không thêm.
	if id, created, err := e.create(o.ID); err != nil || created || id != inv.ID {
		t.Errorf("tạo tay lần nữa: id %s, created %v, err %v", id, created, err)
	}
	e.only()
}

// Consumer không lập hóa đơn cho: đơn tạo trước ngày bắt đầu áp dụng, đơn đổi hàng (không phải đơn giao), đơn bán lẻ tại cửa hàng, khi dòng
// Đơn hàng tắt, khi kiểu tự tạo là manual, khi pháp nhân đang tắt, và đơn chưa giao xong.
func TestOnDelivered_SkipsOldAndReturnOrders(t *testing.T) {
	t.Parallel()
	e := newDraftEnv(t)
	o := e.place()
	e.delivered(o) // chưa giao: sự kiện đến sớm
	e.deliver(o)
	entity := func(active bool) {
		e.staff.ExecSQL(t, e.tenant, `UPDATE invoice.entities SET active = $1`, active)
	}
	orderSet := func(col, val string) {
		e.staff.ExecSQL(t, e.tenant, `UPDATE ord.orders SET `+col+` = $1 WHERE id = $2`, val, o.ID)
	}
	cases := []struct {
		name       string
		set, unset func()
	}{
		{"đơn trước ngày áp dụng", func() { e.settings(func(s *invoice.Settings) { s.StartDay = "2026-12-11" }) }, func() { e.settings(func(*invoice.Settings) {}) }},
		{"dòng Đơn hàng tắt", func() { e.settings(func(s *invoice.Settings) { s.Orders = false }) }, func() { e.settings(func(*invoice.Settings) {}) }},
		{"kiểu manual", func() { e.settings(func(s *invoice.Settings) { s.Apply = invoice.ApplyManual }) }, func() { e.settings(func(*invoice.Settings) {}) }},
		{"đơn đổi hàng", func() { orderSet("order_type", order.OrderTypeExchange) }, func() { orderSet("order_type", order.OrderTypeShip) }},
		{"đơn bán lẻ", func() { orderSet("channel", order.ChannelStore) }, func() { orderSet("channel", order.ChannelWeb) }},
		{"pháp nhân đang tắt", func() { entity(false) }, func() { entity(true) }},
	}
	for _, c := range cases {
		c.set()
		e.delivered(o)
		if n := len(e.list(invoice.InvoiceFilter{})); n != 0 {
			t.Fatalf("%s: consumer vẫn lập %d hóa đơn", c.name, n)
		}
		c.unset()
	}
	// Ngày áp dụng đúng bằng ngày tạo đơn (giờ Việt Nam) thì lập.
	e.settings(func(s *invoice.Settings) { s.StartDay = "2026-12-10" })
	e.delivered(o)
	e.only()
}

// Tạo tay: đơn chưa Thành công → ErrOrderNotDelivered; đơn trước ngày áp dụng → ErrOrderBeforeStart; đơn đổi hàng →
// ErrOrderUnsupported; đơn không có → order.ErrNotFound; pháp nhân tắt → ErrEntityInactive. Kiểu manual vẫn tạo tay được.
func TestCreate_NotDelivered(t *testing.T) {
	t.Parallel()
	e := newDraftEnv(t)
	e.settings(func(s *invoice.Settings) { s.Apply = invoice.ApplyManual })
	o := e.place()
	if _, _, err := e.create(o.ID); !errors.Is(err, invoice.ErrOrderNotDelivered) {
		t.Fatalf("đơn chưa giao: %v", err)
	}
	if _, _, err := e.create(uuid.New()); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("đơn không có: %v", err)
	}
	e.deliver(o)
	e.settings(func(s *invoice.Settings) { s.Apply, s.StartDay = invoice.ApplyManual, "2026-12-11" })
	if _, _, err := e.create(o.ID); !errors.Is(err, invoice.ErrOrderBeforeStart) {
		t.Errorf("đơn trước ngày áp dụng: %v", err)
	}
	e.settings(func(s *invoice.Settings) { s.Apply = invoice.ApplyManual })
	e.staff.ExecSQL(t, e.tenant, `UPDATE ord.orders SET order_type = 'exchange' WHERE id = $1`, o.ID)
	if _, _, err := e.create(o.ID); !errors.Is(err, invoice.ErrOrderUnsupported) {
		t.Errorf("đơn đổi hàng: %v", err)
	}
	e.staff.ExecSQL(t, e.tenant, `UPDATE ord.orders SET order_type = 'ship' WHERE id = $1`, o.ID)
	e.staff.ExecSQL(t, e.tenant, `UPDATE invoice.entities SET status = 'auth_failed'`)
	if _, _, err := e.create(o.ID); !errors.Is(err, invoice.ErrEntityInactive) {
		t.Errorf("pháp nhân chưa kết nối: %v", err)
	}
	if n := len(e.list(invoice.InvoiceFilter{})); n != 0 {
		t.Fatalf("lệnh bị từ chối vẫn để lại %d hóa đơn", n)
	}
	e.staff.ExecSQL(t, e.tenant, `UPDATE invoice.entities SET status = 'active'`)
	id, created, err := e.create(o.ID)
	if err != nil || !created {
		t.Fatalf("tạo tay: created %v, err %v", created, err)
	}
	if inv := e.only(); inv.ID != id || inv.Status != invoice.StatusDraft {
		t.Errorf("hóa đơn tạo tay: %+v", inv.AuditFields())
	}
}

// Luật chặn "chưa ghép tên" bật: hóa đơn nằm ở Cần xử lý (noName). Ghép tên cho đủ sản phẩm rồi Tạo lại: thành nháp, tên
// dòng là tên xuất hóa đơn, tổng không đổi, lịch sử thêm một dòng rebuilt.
func TestRebuild_AfterMatch(t *testing.T) {
	t.Parallel()
	e := newDraftEnv(t)
	e.settings(func(s *invoice.Settings) { s.Block.NoName = true })
	e.deliveredOrder()
	inv := e.only()
	if inv.Status != invoice.StatusTodo || inv.Reason != invoice.ReasonNoName || inv.ErrorText == "" || inv.Total != 660_000 {
		t.Fatalf("trước khi ghép: %+v", inv.AuditFields())
	}
	e.app(func(tx pgx.Tx) error {
		n, err := invoice.CreateName(t.Context(), tx, e.tenant, "Áo sơ mi", true)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		for _, v := range []uuid.UUID{e.v1, e.v2} {
			if err := invoice.MatchVariant(t.Context(), tx, e.tenant, e.shop.Seller, v, n.ID, e.actor.UserID); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
	if res := e.rebuild(inv.ID, uuid.New()); res.Done != 1 || !slices.Equal(res.Skipped, []invoice.BulkSkip{{Code: invoice.SkipNotFound}}) {
		t.Fatalf("tạo lại: %+v", res)
	}
	var got invoice.Invoice
	e.app(func(tx pgx.Tx) (err error) {
		got, err = invoice.GetInvoice(t.Context(), tx, inv.ID)
		return err //nolint:wrapcheck // test
	})
	if got.Status != invoice.StatusDraft || got.Reason != "" || got.ErrorText != "" || got.Total != 660_000 || lineTotal(got) != got.Total ||
		len(got.Lines) != 2 || got.Lines[0].Name != "Áo sơ mi" || got.Version != inv.Version+1 {
		t.Errorf("sau khi tạo lại: %+v, dòng %+v", got.AuditFields(), got.Lines)
	}
	if len(got.Events) != 2 || got.Events[1].Kind != invoice.EventRebuilt || got.Events[1].By == nil || *got.Events[1].By != e.actor.UserID {
		t.Errorf("lịch sử = %+v", got.Events)
	}
}

// Xóa chỉ được hóa đơn nháp và cần xử lý; "Không xuất hóa đơn" → invoice_not_draft. Xóa xong không còn dòng hàng, lịch
// sử mồ côi, và đơn tạo lại hóa đơn được.
func TestDelete_OnlyDraftAndTodo(t *testing.T) {
	t.Parallel()
	e := newDraftEnv(t)
	draft := e.deliveredOrder()
	e.settings(func(s *invoice.Settings) { s.Block.NoName = true })
	e.deliveredOrder()
	e.settings(func(s *invoice.Settings) { s.SkipVariantIDs = []uuid.UUID{e.v1, e.v2} })
	e.deliveredOrder()
	byStatus := map[string]invoice.Invoice{}
	for _, inv := range e.list(invoice.InvoiceFilter{}) {
		byStatus[inv.Status] = inv
	}
	if len(byStatus) != 3 || byStatus[invoice.StatusSkipped].Total != 0 || len(byStatus[invoice.StatusSkipped].Lines) != 0 {
		t.Fatalf("muốn một nháp, một cần xử lý, một không xuất: %v", byStatus)
	}
	res := e.remove(byStatus[invoice.StatusDraft].ID, byStatus[invoice.StatusTodo].ID, byStatus[invoice.StatusSkipped].ID)
	want := []invoice.BulkSkip{{Ref: byStatus[invoice.StatusSkipped].Ref, Code: invoice.SkipNotDraft}}
	if res.Done != 2 || !slices.Equal(res.Skipped, want) {
		t.Fatalf("xóa: %+v, muốn 2 và %+v", res, want)
	}
	if left := e.only(); left.Status != invoice.StatusSkipped {
		t.Errorf("còn lại: %+v", left.AuditFields())
	}
	var lines, evs int
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT (SELECT count(*) FROM invoice.invoice_lines), (SELECT count(*) FROM invoice.invoice_events)`).Scan(&lines, &evs)
	})
	if lines != 0 || evs != 1 {
		t.Errorf("sau khi xóa còn %d dòng hàng, %d dòng lịch sử; muốn 0 và 1 (của hóa đơn không xuất)", lines, evs)
	}
	e.settings(func(*invoice.Settings) {})
	if _, created, err := e.create(draft.ID); err != nil || !created {
		t.Errorf("tạo lại hóa đơn cho đơn vừa xóa nháp: created %v, err %v", created, err)
	}
}

// Hóa đơn đang hoặc đã phát hành không dựng lại, không xóa được (invoice_issued_locked), nội dung giữ nguyên; thông tin
// xuất hóa đơn của đơn cũng khóa (ErrIssuedLocked).
func TestIssued_Immutable(t *testing.T) {
	t.Parallel()
	e := newDraftEnv(t)
	o := e.deliveredOrder()
	before := e.only()
	buyer := invoice.OrderBuyer{WantsInvoice: true, Kind: invoice.BuyerPerson, Name: "Người Mua Thử"}
	put := func() error {
		return e.try(func(tx pgx.Tx) error {
			_, err := invoice.PutOrderBuyer(t.Context(), tx, e.tenant, e.shop.Seller, o.ID, buyer, e.actor.UserID)
			return err //nolint:wrapcheck // test
		})
	}
	for _, status := range []string{invoice.StatusIssuing, invoice.StatusIssued} {
		e.staff.ExecSQL(t, e.tenant, `UPDATE invoice.invoices SET status = $1, number = '0000001' WHERE id = $2`, status, before.ID)
		e.settings(func(s *invoice.Settings) { s.Ship = invoice.ShipLine })
		locked := []invoice.BulkSkip{{Ref: before.Ref, Code: invoice.SkipIssuedLocked}}
		if res := e.rebuild(before.ID); res.Done != 0 || !slices.Equal(res.Skipped, locked) {
			t.Errorf("%s, tạo lại: %+v", status, res)
		}
		if res := e.remove(before.ID); res.Done != 0 || !slices.Equal(res.Skipped, locked) {
			t.Errorf("%s, xóa: %+v", status, res)
		}
		if err := put(); !errors.Is(err, invoice.ErrIssuedLocked) {
			t.Errorf("%s, sửa người mua: %v", status, err)
		}
		e.delivered(o) // sự kiện phát lại không đụng hóa đơn đã có
		after := e.only()
		if after.Status != status || after.Total != before.Total || after.Buyer != before.Buyer || after.Version != before.Version ||
			len(after.Lines) != len(before.Lines) || after.Number != "0000001" {
			t.Errorf("%s: hóa đơn bị đổi: %+v", status, after.AuditFields())
		}
	}
	// Hóa đơn còn là nháp thì lưu người mua dựng lại hóa đơn theo thông tin mới.
	e.staff.ExecSQL(t, e.tenant, `UPDATE invoice.invoices SET status = 'draft', number = NULL WHERE id = $1`, before.ID)
	if err := put(); err != nil {
		t.Fatal(err)
	}
	if after := e.only(); after.Buyer.Name != "Người Mua Thử" || after.Total != before.Total+30_000 || len(after.Lines) != 3 {
		t.Errorf("nháp sau khi lưu người mua: tên %q, tổng %d, %d dòng", after.Buyer.Name, after.Total, len(after.Lines))
	}
}

// Danh sách lọc theo tab, mã tham chiếu, lý do, việc, số hóa đơn và ba khoảng ngày; phân trang bằng cursor; số trên tab
// khớp danh sách.
func TestList_FiltersAndCounts(t *testing.T) {
	t.Parallel()
	e := newDraftEnv(t)
	first := e.deliveredOrder()
	e.deliveredOrder()
	e.settings(func(s *invoice.Settings) { s.Block.NoName = true })
	todo := e.deliveredOrder()
	e.staff.ExecSQL(t, e.tenant, `UPDATE invoice.invoices SET status = 'issued', action = 'issue', number = 'HD0007',
		issued_at = '2026-12-20T00:00:00Z' WHERE order_id = $1`, first.ID)
	day := func(d int) *time.Time {
		at := time.Date(2026, 12, d, 0, 0, 0, 0, time.UTC)
		return &at
	}
	hourAgo := time.Now().Add(-time.Hour) // ngày tạo hóa đơn là giờ thật của database
	cases := []struct {
		name string
		f    invoice.InvoiceFilter
		want int
	}{
		{"tất cả", invoice.InvoiceFilter{}, 3},
		{"tab nháp", invoice.InvoiceFilter{Status: invoice.StatusDraft}, 1},
		{"tab cần xử lý", invoice.InvoiceFilter{Status: invoice.StatusTodo}, 1},
		{"tab đã phát hành", invoice.InvoiceFilter{Status: invoice.StatusIssued}, 1},
		{"tab không xuất", invoice.InvoiceFilter{Status: invoice.StatusSkipped}, 0},
		{"mã tham chiếu", invoice.InvoiceFilter{Ref: todo.Code}, 1},
		{"mã tham chiếu có ký tự của LIKE", invoice.InvoiceFilter{Ref: "%"}, 0},
		{"lý do", invoice.InvoiceFilter{Reasons: []string{invoice.ReasonNoName}}, 1},
		{"lý do khác", invoice.InvoiceFilter{Reasons: []string{invoice.ReasonNoUnit}}, 0},
		{"việc phát hành", invoice.InvoiceFilter{Action: "issue"}, 1},
		{"số hóa đơn", invoice.InvoiceFilter{Number: "HD00"}, 1},
		{"ngày bán trong khoảng", invoice.InvoiceFilter{SoldFrom: day(10), SoldTo: day(11)}, 3},
		{"ngày bán ngoài khoảng", invoice.InvoiceFilter{SoldFrom: day(11)}, 0},
		{"ngày tạo về sau", invoice.InvoiceFilter{CreatedFrom: &hourAgo}, 3},
		{"ngày tạo trước", invoice.InvoiceFilter{CreatedTo: &hourAgo}, 0},
		{"ngày phát hành", invoice.InvoiceFilter{IssuedFrom: day(20), IssuedTo: day(21)}, 1},
		{"ngày phát hành ngoài khoảng", invoice.InvoiceFilter{IssuedFrom: day(21)}, 0},
	}
	for _, c := range cases {
		if got := e.list(c.f); len(got) != c.want {
			t.Errorf("%s: %d hóa đơn, muốn %d", c.name, len(got), c.want)
		}
	}
	var counts invoice.Counts
	var page1, page2 []invoice.Invoice
	var next, end *uuid.UUID
	e.app(func(tx pgx.Tx) (err error) {
		if counts, err = invoice.CountInvoices(t.Context(), tx); err != nil {
			return err //nolint:wrapcheck // test
		}
		if page1, next, err = invoice.ListInvoices(t.Context(), tx, invoice.InvoiceFilter{Limit: 2}); err != nil || next == nil {
			return err //nolint:wrapcheck // test
		}
		page2, end, err = invoice.ListInvoices(t.Context(), tx, invoice.InvoiceFilter{Limit: 2, Cursor: next})
		return err //nolint:wrapcheck // test
	})
	if counts != (invoice.Counts{Todo: 1, Draft: 1, Issued: 1}) {
		t.Errorf("số trên tab = %v", counts)
	}
	if len(page1) != 2 || len(page2) != 1 || end != nil || page1[0].OrderID != todo.ID || page2[0].OrderID != first.ID {
		t.Errorf("phân trang: trang 1 có %d, trang 2 có %d, còn trang sau %v", len(page1), len(page2), end != nil)
	}
	var mine []invoice.Invoice
	e.app(func(tx pgx.Tx) (err error) {
		mine, err = invoice.OrderInvoices(t.Context(), tx, first.ID)
		return err //nolint:wrapcheck // test
	})
	if len(mine) != 1 || mine[0].Number != "HD0007" || mine[0].IssuedAt == nil {
		t.Errorf("hóa đơn của đơn đầu = %+v", mine)
	}
}

// Shop khác không đọc, không dựng lại, không xóa được hóa đơn và thông tin xuất hóa đơn của shop này; sự kiện giao nhầm
// tenant không lập hóa đơn ở shop khác.
func TestInvoiceDraft_TenantIsolation(t *testing.T) {
	t.Parallel()
	e := newDraftEnv(t)
	o := e.deliveredOrder()
	inv := e.only()
	e.app(func(tx pgx.Tx) error {
		_, err := invoice.PutOrderBuyer(t.Context(), tx, e.tenant, e.shop.Seller, o.ID,
			invoice.OrderBuyer{WantsInvoice: true, Kind: invoice.BuyerPerson, Name: "Người Mua Thử"}, e.actor.UserID)
		return err //nolint:wrapcheck // test
	})
	other := func(fn func(tx pgx.Tx) error) error {
		return tenancy.WithTenant(t.Context(), e.staff.App, e.b, fn) //nolint:wrapcheck // test
	}
	if err := other(func(tx pgx.Tx) error { return otherShopReads(t, tx, e, inv.ID, o.ID) }); err != nil {
		t.Fatal(err)
	}
	if err := other(func(tx pgx.Tx) error { return otherShopWrites(t, tx, e, inv.ID, o.ID) }); err != nil {
		t.Fatal(err)
	}
	if after := e.only(); after.ID != inv.ID || after.Buyer.Name != "Người Mua Thử" {
		t.Errorf("hóa đơn của shop bị đổi: %+v", after.AuditFields())
	}
}

// otherShopReads chạy trong tx của shop B: không câu đọc nào thấy hóa đơn invID, đơn orderID của shop A.
func otherShopReads(t *testing.T, tx pgx.Tx, e *draftEnv, invID, orderID uuid.UUID) error {
	t.Helper()
	ctx := t.Context()
	if items, _, err := invoice.ListInvoices(ctx, tx, invoice.InvoiceFilter{}); err != nil || len(items) != 0 {
		t.Errorf("shop khác thấy %d hóa đơn (%v)", len(items), err)
	}
	if counts, err := invoice.CountInvoices(ctx, tx); err != nil || counts != (invoice.Counts{}) {
		t.Errorf("shop khác đếm được %v (%v)", counts, err)
	}
	if _, err := invoice.GetInvoice(ctx, tx, invID); !errors.Is(err, invoice.ErrInvoiceNotFound) {
		t.Errorf("shop khác mở hóa đơn: %v", err)
	}
	if ids, err := invoice.ScopeOrders(ctx, tx, []uuid.UUID{invID}); err != nil || len(ids) != 0 {
		t.Errorf("shop khác dò đơn của hóa đơn: %v (%v)", ids, err)
	}
	if _, err := invoice.GetOrderBuyer(ctx, tx, e.shop.Seller, orderID); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("shop khác đọc thông tin xuất hóa đơn của đơn: %v", err)
	}
	return nil
}

// otherShopWrites chạy trong tx của shop B: tạo lại, xóa hóa đơn của shop A đều báo không có; sự kiện của đơn shop A
// giao nhầm sang shop B không lập hóa đơn.
func otherShopWrites(t *testing.T, tx pgx.Tx, e *draftEnv, invID, orderID uuid.UUID) error {
	t.Helper()
	ctx := t.Context()
	missing := []invoice.BulkSkip{{Code: invoice.SkipNotFound}}
	if res, err := invoice.Rebuild(ctx, tx, e.b, []uuid.UUID{invID}, e.actor.UserID); err != nil || res.Done != 0 || !slices.Equal(res.Skipped, missing) {
		t.Errorf("shop khác tạo lại: %+v (%v)", res, err)
	}
	if res, err := invoice.Delete(ctx, tx, []uuid.UUID{invID}); err != nil || res.Done != 0 || !slices.Equal(res.Skipped, missing) {
		t.Errorf("shop khác xóa: %+v (%v)", res, err)
	}
	payload, err := json.Marshal(order.Changed{OrderID: orderID, SellerID: e.shop.Seller, Status: order.StatusDelivered})
	if err != nil {
		return err //nolint:wrapcheck // test
	}
	return e.consumer.Handle(ctx, events.StoredEvent{ID: uuid.New(), TenantID: e.b, Topic: order.TopicOrderDelivered, Payload: payload}, tx)
}

// Đơn giao một phần (2 chiếc v1 còn 480.000đ sau giảm, 1 chiếc v2 180.000đ; khách không nhận 1 chiếc v1): hóa đơn chỉ
// gồm phần đã nhận, 240.000đ + 180.000đ, dù lập bằng consumer, tạo tay hay Tạo lại.
func TestPartialDelivery_DraftByDeliveredPart(t *testing.T) {
	t.Parallel()
	e := newDraftEnv(t)
	check := func(name string, inv invoice.Invoice) {
		t.Helper()
		if inv.Status != invoice.StatusDraft || inv.Total != 420_000 || lineTotal(inv) != inv.Total || len(inv.Lines) != 2 {
			t.Fatalf("%s: %+v, %d dòng", name, inv.AuditFields(), len(inv.Lines))
		}
		if l := inv.Lines[0]; l.Qty != 1 || l.Amount != 240_000 || l.UnitPrice != 240_000 || l.VariantID == nil || *l.VariantID != e.v1 {
			t.Errorf("%s: dòng đầu = %+v", name, l)
		}
		if l := inv.Lines[1]; l.Qty != 1 || l.Amount != 180_000 {
			t.Errorf("%s: dòng hai = %+v", name, l)
		}
	}
	o := e.place()
	e.deliverPartial(o)
	e.delivered(o)
	auto := e.only()
	check("consumer", auto)
	if res := e.rebuild(auto.ID); res.Done != 1 {
		t.Fatalf("tạo lại: %+v", res)
	}
	check("tạo lại", e.only())
	if res := e.remove(auto.ID); res.Done != 1 {
		t.Fatalf("xóa: %+v", res)
	}
	e.settings(func(s *invoice.Settings) { s.Apply = invoice.ApplyManual })
	if _, created, err := e.create(o.ID); err != nil || !created {
		t.Fatalf("tạo tay: created %v, err %v", created, err)
	}
	check("tạo tay", e.only())
}
