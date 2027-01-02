package queries_test

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// moveEnv: tenant A, hai kho, hai biến thể đã nhập 100 cái mỗi kho bằng phiếu thật. Mọi thay đổi tồn đi qua
// inventory.Writer như mã sản phẩm, nên sổ đúng là sổ hệ thống sẽ ghi; đơn, vận đơn, phiếu trả dựng bằng reportseed.
type moveEnv struct {
	t              *testing.T
	staff          *testkit.Staff
	tenant         uuid.UUID
	seed           *reportseed.Seed
	w1, w2         uuid.UUID
	dress, shirt   uuid.UUID
	at             time.Time
	who            inventory.Actor
	stockIn1, seen string // mã, khóa của phiếu nhập đầu ở w1
}

func newMoveEnv(t *testing.T) *moveEnv {
	t.Helper()
	s := testkit.OpenStaff(t)
	e := &moveEnv{t: t, staff: s, tenant: s.Tenant(t, "A"), at: time.Now().Add(-time.Hour)}
	e.seed = reportseed.New(t, s.Owner, e.tenant)
	e.w1, e.w2 = e.seed.Warehouse("Kho 1"), e.seed.Warehouse("Kho 2")
	e.dress, e.shirt = e.seed.Variant(e.seed.Own(), "Đầm", "D-S"), e.seed.Variant(e.seed.Own(), "Áo", "A-S")
	e.who = inventory.Actor{Type: inventory.ActorStaff, ID: e.seed.Staff("Chị Kho")}
	first := e.document(inventory.KindImport, inventory.PartySupplier, e.w1, e.cost(e.dress, 100, 50000), e.cost(e.shirt, 100, 70000))
	e.stockIn1, e.seen = first.Code, "doc:"+first.ID.String()
	e.document(inventory.KindImport, inventory.PartyOther, e.w2, e.cost(e.dress, 100, 50000), e.cost(e.shirt, 100, 70000))
	return e
}

func (e *moveEnv) cost(v uuid.UUID, qty int32, cost int64) inventory.DocumentLine {
	return inventory.DocumentLine{VariantID: v, Quantity: qty, UnitCost: &cost}
}

// app chạy fn bằng crm_app trong một transaction: mọi dòng sổ của fn cùng một thời điểm.
func (e *moveEnv) app(fn func(tx pgx.Tx, w inventory.Writer) error) {
	e.t.Helper()
	w := inventory.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, func(tx pgx.Tx) error { return fn(tx, w) }); err != nil {
		e.t.Fatal(err)
	}
}

func (e *moveEnv) postIn(tx pgx.Tx, w inventory.Writer, kind, party string, wh uuid.UUID, lines ...inventory.DocumentLine,
) (inventory.Document, error) {
	ctx := e.t.Context()
	d, err := inventory.CreateDocument(ctx, tx, inventory.DocumentInput{WarehouseID: wh, Kind: kind, Party: party, Note: "Ghi chú phiếu"}, e.who)
	if err != nil {
		return d, err //nolint:wrapcheck // test
	}
	if d, err = inventory.ReplaceLines(ctx, tx, d.ID, d.Version, lines); err != nil {
		return d, err //nolint:wrapcheck // test
	}
	return w.PostDocument(ctx, tx, d.ID, d.Version, e.who) //nolint:wrapcheck // test
}

func (e *moveEnv) document(kind, party string, wh uuid.UUID, lines ...inventory.DocumentLine) inventory.Document {
	e.t.Helper()
	var d inventory.Document
	e.app(func(tx pgx.Tx, w inventory.Writer) (err error) {
		d, err = e.postIn(tx, w, kind, party, wh, lines...)
		return err
	})
	return d
}

// edit thay dòng của phiếu đã ghi sổ d; remove xóa phiếu đó (KHO-5).
func (e *moveEnv) edit(d inventory.Document, lines ...inventory.DocumentLine) inventory.Document {
	e.t.Helper()
	e.app(func(tx pgx.Tx, w inventory.Writer) (err error) {
		d, err = w.EditPosted(e.t.Context(), tx, d.ID, d.Version, inventory.DocumentEdit{Party: d.Party, Note: d.Note, Lines: lines}, e.who)
		return err //nolint:wrapcheck // test
	})
	return d
}

func (e *moveEnv) remove(d inventory.Document) {
	e.t.Helper()
	e.app(func(tx pgx.Tx, w inventory.Writer) error {
		return w.DeletePosted(e.t.Context(), tx, d.ID, d.Version, e.who)
	})
}

// moveOrder là một đơn ở kho wh: mã đơn, dòng đơn theo thứ tự, vận đơn, phiếu trả đầu tiên (nếu có).
type moveOrder struct {
	id, wh, shipment, ret uuid.UUID
	code, retCode         string
	items                 []uuid.UUID
	spec                  []reportseed.Item
}

func (e *moveEnv) order(wh uuid.UUID, returns []reportseed.ReturnSpec, items ...reportseed.Item) moveOrder {
	e.t.Helper()
	return e.orderOf(wh, reportseed.OrderSpec{Items: items, Returns: returns})
}

// orderOf như order, với các trường khác của spec; lịch sử và vận đơn do hàm này đặt.
func (e *moveEnv) orderOf(wh uuid.UUID, spec reportseed.OrderSpec) moveOrder {
	e.t.Helper()
	spec.History = []reportseed.Step{{To: "new", At: e.at}, {To: "delivered", At: e.at}}
	spec.Shipments = []reportseed.ShipmentSpec{{CarrierKey: "fake_a", Status: "delivered", CreatedAt: e.at}}
	o := moveOrder{wh: wh, spec: spec.Items}
	o.id = e.seed.Order(spec)
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(e.t.Context(), "UPDATE ord.orders SET warehouse_id = $2 WHERE id = $1", o.id, wh); err != nil {
			return err //nolint:wrapcheck // test
		}
		return tx.QueryRow(e.t.Context(), `SELECT o.code, o.current_shipment_id,
			ARRAY(SELECT i.id FROM ord.order_items i WHERE i.order_id = o.id ORDER BY i.position),
			coalesce((SELECT r.id FROM ord.returns r WHERE r.order_id = o.id LIMIT 1), o.id),
			coalesce((SELECT r.code FROM ord.returns r WHERE r.order_id = o.id LIMIT 1), '')
			FROM ord.orders o WHERE o.id = $1`, o.id).Scan(&o.code, &o.shipment, &o.items, &o.ret, &o.retCode)
	})
	return o
}

// send giữ hàng rồi hãng lấy hàng (held → in_transit).
func (e *moveEnv) send(tx pgx.Tx, w inventory.Writer, o moveOrder) error {
	lines := make([]inventory.ReserveLine, len(o.items))
	for i, it := range o.spec {
		lines[i] = inventory.ReserveLine{OrderItemID: o.items[i], VariantID: it.Variant, WarehouseID: o.wh, Qty: int32(it.Qty)} //nolint:gosec // test
	}
	if _, err := w.Reserve(e.t.Context(), tx, lines, e.who); err != nil {
		return err //nolint:wrapcheck // test
	}
	return w.StartTransitByItems(e.t.Context(), tx, o.items, e.who) //nolint:wrapcheck // test
}

func (e *moveEnv) sendAndDeliver(tx pgx.Tx, w inventory.Writer, o moveOrder) error {
	if err := e.send(tx, w, o); err != nil {
		return err
	}
	return w.ConsumeByItems(e.t.Context(), tx, o.items, e.who) //nolint:wrapcheck // test
}

// sendAndTakeBack: hãng lấy hàng rồi hoàn về, đơn chưa từng Thành công.
func (e *moveEnv) sendAndTakeBack(tx pgx.Tx, w inventory.Writer, o moveOrder) error {
	err := e.send(tx, w, o)
	if err == nil {
		err = w.ReleaseInTransitByItems(e.t.Context(), tx, o.items, e.who)
	}
	return err //nolint:wrapcheck // test
}

func (e *moveEnv) deliver(o moveOrder) {
	e.t.Helper()
	e.app(func(tx pgx.Tx, w inventory.Writer) error { return e.sendAndDeliver(tx, w, o) })
}

// event chèn một sự kiện vận đơn của đơn (chứng từ của bút toán đảo giao).
func (e *moveEnv) event(o moveOrder) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `INSERT INTO fulfillment.shipment_events (tenant_id, shipment_id, event_key, raw_status,
				status, occurred_at, raw, canonical, source, applied)
			VALUES ($1, $2, 'dao', 'x', 'returning', now(), '{}', 'returning', 'carrier_webhook', true) RETURNING id`,
			e.tenant, o.shipment).Scan(&id)
	})
	return id
}

func (e *moveEnv) customerReturn(qty int, refund int64) []reportseed.ReturnSpec {
	at := time.Now()
	return []reportseed.ReturnSpec{{
		Kind: "customer_return", Status: "restocked", ReceivedAt: &at, CreatedAt: e.at,
		Lines: []reportseed.ReturnLine{{Qty: qty, Sellable: qty, Refund: refund}},
	}}
}

// stocktake đếm lệch delta so với kệ của từng biến thể rồi áp dụng; trả mã phiên.
func (e *moveEnv) stocktake(wh uuid.UUID, delta map[uuid.UUID]int32) inventory.Stocktake {
	e.t.Helper()
	var st inventory.Stocktake
	e.app(func(tx pgx.Tx, w inventory.Writer) error {
		ctx := e.t.Context()
		var err error
		if st, err = inventory.StartStocktake(ctx, tx, wh, e.who); err != nil {
			return err //nolint:wrapcheck // test
		}
		for v, d := range delta {
			b, err := inventory.Availability(ctx, tx, wh, []uuid.UUID{v})
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			if _, err := inventory.RecordCount(ctx, tx, st.ID, v, b[0].OnHand-b[0].InTransit+d, nil, e.who); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		if st, _, err = inventory.GetStocktake(ctx, tx, st.ID); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = w.ApplyStocktake(ctx, tx, st.ID, st.Version, e.who)
		return err //nolint:wrapcheck // test
	})
	return st
}

func (e *moveEnv) list(f queries.MoveFilter) ([]queries.Move, *queries.MoveCursor, int) {
	e.t.Helper()
	return e.listAs(e.tenant, f)
}

func (e *moveEnv) listAs(tenant uuid.UUID, f queries.MoveFilter) (rows []queries.Move, next *queries.MoveCursor, total int) {
	e.t.Helper()
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, tenant, func(tx pgx.Tx) (err error) {
		rows, next, total, err = queries.StockMoves(e.t.Context(), tx, f)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return rows, next, total
}

func (e *moveEnv) byKey(scope queries.StockScope, key string) (m queries.Move, lines []queries.MoveLineRow, err error) {
	e.t.Helper()
	err = tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, func(tx pgx.Tx) (err error) {
		m, lines, err = queries.StockMoveByKey(e.t.Context(), tx, scope, key)
		return err //nolint:wrapcheck // test
	})
	return m, lines, err //nolint:wrapcheck // test so sentinel
}

func allStock() queries.StockScope { return queries.StockScope{AllWarehouses: true} }

// moveWant là phần so của một phiếu; money −1 là không có Tổng tiền.
type moveWant struct {
	key, code, direction, source string
	skus, units                  int
	money                        int64
	order                        string
	editable                     bool
}

func wantOf(ms []queries.Move) []moveWant {
	out := make([]moveWant, 0, len(ms))
	for _, m := range ms {
		w := moveWant{m.Key, m.Code, m.Direction, m.Source, m.SKUs, m.Units, -1, m.OrderCode, m.Editable}
		if m.Total != nil {
			w.money = *m.Total
		}
		out = append(out, w)
	}
	return out
}

// outKey là khóa của lần xuất duy nhất của đơn, theo giờ ghi sổ.
func (e *moveEnv) outKey(o moveOrder) string {
	e.t.Helper()
	var micros int64
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT DISTINCT (extract(epoch FROM l.created_at) * 1000000)::bigint
			FROM inventory.stock_ledger l JOIN inventory.stock_reservations r ON r.id = l.doc_id
			WHERE l.bucket = 'on_hand' AND r.order_item_id = ANY($1)`, o.items).Scan(&micros)
	})
	return fmt.Sprintf("out:%s:%d", o.id, micros)
}

// receiveOne nhập lại kho một cái đầm của phiếu khách trả của đơn.
func (e *moveEnv) receiveOne(o moveOrder) {
	e.t.Helper()
	e.app(func(tx pgx.Tx, w inventory.Writer) error {
		return w.ReceiveCustomerReturn(e.t.Context(), tx, o.ret,
			[]inventory.ReturnLine{{VariantID: e.dress, WarehouseID: o.wh, Qty: 1}}, e.who)
	})
}

// moveCase dựng một nguồn và trả mã để tìm, các phiếu phải có (mới nhất trước).
type moveCase struct {
	name string
	run  func(e *moveEnv) (code string, want []moveWant)
}

func orderMoveCases() []moveCase {
	return []moveCase{
		{"gửi hãng chưa sinh phiếu", func(e *moveEnv) (string, []moveWant) {
			o := e.order(e.w1, nil, reportseed.Item{Variant: e.dress, Qty: 2, Price: 100000})
			e.app(func(tx pgx.Tx, w inventory.Writer) error { return e.send(tx, w, o) })
			return o.code, nil
		}},
		{"đơn Thành công", func(e *moveEnv) (string, []moveWant) {
			o := e.order(e.w1, nil, reportseed.Item{Variant: e.dress, Qty: 2, Price: 100000},
				reportseed.Item{Variant: e.shirt, Qty: 1, Price: 150000})
			e.deliver(o)
			return o.code, []moveWant{{e.outKey(o), o.code, "out", "delivery", 2, 3, 350000, o.code, false}}
		}},
		{"giao một phần", func(e *moveEnv) (string, []moveWant) {
			o := e.order(e.w1, nil, reportseed.Item{Variant: e.dress, Qty: 3, Price: 100000})
			e.app(func(tx pgx.Tx, w inventory.Writer) error {
				if err := e.send(tx, w, o); err != nil {
					return err
				}
				return w.ConsumePartial(e.t.Context(), tx, []inventory.PartialLine{{OrderItemID: o.items[0], Qty: 1}}, e.who)
			})
			return o.code, []moveWant{{e.outKey(o), o.code, "out", "delivery", 1, 1, 100000, o.code, false}}
		}},
	}
}

func returnMoveCases() []moveCase {
	return []moveCase{
		{"khách trả", func(e *moveEnv) (string, []moveWant) {
			o := e.order(e.w1, e.customerReturn(1, 90000), reportseed.Item{Variant: e.dress, Qty: 2, Price: 100000})
			e.deliver(o)
			e.receiveOne(o)
			return o.code, []moveWant{
				{"ret:" + o.ret.String(), o.retCode, "in", "delivery", 1, 1, 90000, o.code, false},
				{e.outKey(o), o.code, "out", "delivery", 1, 2, 200000, o.code, false},
			}
		}},
		{"hãng đảo Thành công", func(e *moveEnv) (string, []moveWant) {
			o := e.order(e.w1, nil, reportseed.Item{Variant: e.shirt, Qty: 2, Price: 150000})
			e.deliver(o)
			ev, out := e.event(o), e.outKey(o)
			e.app(func(tx pgx.Tx, w inventory.Writer) error {
				return w.ReverseConsumption(e.t.Context(), tx, o.items, ev, "carrier_corrected", e.who)
			})
			return o.code, []moveWant{
				{"back:" + ev.String(), o.code, "in", "delivery", 1, 2, 300000, o.code, false},
				{out, o.code, "out", "delivery", 1, 2, 300000, o.code, false},
			}
		}},
		{"hoàn về chưa từng Thành công, mất một cái", func(e *moveEnv) (string, []moveWant) {
			o := e.order(e.w1, e.customerReturn(2, 0), reportseed.Item{Variant: e.dress, Qty: 2, Price: 100000})
			e.app(func(tx pgx.Tx, w inventory.Writer) error {
				if err := e.sendAndTakeBack(tx, w, o); err != nil {
					return err
				}
				return w.RecordLoss(e.t.Context(), tx, []inventory.LossLine{{VariantID: e.dress, WarehouseID: o.wh, Qty: 1}},
					o.ret, "carrier_missing", e.who)
			})
			return o.code, []moveWant{{"adj:loss:" + o.ret.String() + ":out", o.retCode, "out", "other", 1, 1, -1, o.code, false}}
		}},
		{"hãng hoàn về đủ", func(e *moveEnv) (string, []moveWant) {
			o := e.order(e.w1, nil, reportseed.Item{Variant: e.dress, Qty: 1, Price: 100000})
			e.app(func(tx pgx.Tx, w inventory.Writer) error { return e.sendAndTakeBack(tx, w, o) })
			return o.code, nil
		}},
	}
}

// posted ghi sổ một phiếu ở kho 1; trả id, mã phiếu.
func (e *moveEnv) posted(kind, party string, lines ...inventory.DocumentLine) (id, code string) {
	e.t.Helper()
	d := e.document(kind, party, e.w1, lines...)
	return d.ID.String(), d.Code
}

func documentMoveCases() []moveCase {
	return []moveCase{
		{"nhập từ nhà cung cấp", func(e *moveEnv) (string, []moveWant) {
			id, code := e.posted(inventory.KindImport, inventory.PartySupplier, e.cost(e.dress, 3, 50000), e.cost(e.shirt, 1, 70000))
			return code, []moveWant{{"doc:" + id, code, "in", "supplier", 2, 4, 220000, "", true}}
		}},
		{"nhập khác, một dòng thiếu giá", func(e *moveEnv) (string, []moveWant) {
			id, code := e.posted(inventory.KindImport, inventory.PartyOther, e.cost(e.dress, 1, 50000),
				inventory.DocumentLine{VariantID: e.shirt, Quantity: 1})
			return code, []moveWant{{"doc:" + id, code, "in", "other", 2, 2, -1, "", true}}
		}},
		{"xuất khác", func(e *moveEnv) (string, []moveWant) {
			id, code := e.posted(inventory.KindExport, inventory.PartyOther, e.cost(e.dress, 2, 50000))
			return code, []moveWant{{"doc:" + id, code, "out", "other", 1, 2, 100000, "", true}}
		}},
		{"điều chỉnh có cả tăng và giảm", func(e *moveEnv) (string, []moveWant) {
			id, code := e.posted(inventory.KindAdjust, "", inventory.DocumentLine{VariantID: e.dress, Quantity: 2},
				inventory.DocumentLine{VariantID: e.shirt, Quantity: -1})
			return code, []moveWant{
				{"adj:doc:" + id + ":out", code, "out", "other", 1, 1, -1, "", false},
				{"adj:doc:" + id + ":in", code, "in", "other", 1, 2, -1, "", false},
			}
		}},
		{"chuyển hàng lỗi không phải phiếu", func(e *moveEnv) (string, []moveWant) {
			_, code := e.posted(inventory.KindDamage, "", inventory.DocumentLine{VariantID: e.dress, Quantity: 2})
			return code, nil
		}},
		{"xuất hàng lỗi", func(e *moveEnv) (string, []moveWant) {
			e.posted(inventory.KindDamage, "", inventory.DocumentLine{VariantID: e.shirt, Quantity: 2})
			id, code := e.posted(inventory.KindDamageExport, "", inventory.DocumentLine{VariantID: e.shirt, Quantity: 1})
			return code, []moveWant{{"doc:" + id, code, "out", "other", 1, 1, -1, "", false}}
		}},
	}
}

func otherMoveCases() []moveCase {
	return []moveCase{
		{"phiếu nháp không hiện", func(e *moveEnv) (string, []moveWant) {
			var d inventory.Document
			e.app(func(tx pgx.Tx, _ inventory.Writer) (err error) {
				if d, err = inventory.CreateDocument(e.t.Context(), tx, inventory.DocumentInput{WarehouseID: e.w1, Kind: inventory.KindImport}, e.who); err != nil {
					return err //nolint:wrapcheck // test
				}
				_, err = inventory.ReplaceLines(e.t.Context(), tx, d.ID, d.Version, []inventory.DocumentLine{e.cost(e.dress, 1, 1000)})
				return err //nolint:wrapcheck // test
			})
			return d.Code, nil
		}},
		{"hàng hoàn của đơn cũ", func(e *moveEnv) (string, []moveWant) {
			var lr inventory.LegacyReturn
			var code string
			e.app(func(tx pgx.Tx, w inventory.Writer) (err error) {
				if lr, err = w.CreateLegacyReturn(e.t.Context(), tx, inventory.LegacyReturnInput{
					WarehouseID: e.w1, Reference: "VTP-KHO3", Lines: []inventory.LegacyLine{
						{VariantID: e.dress, Qty: 1, Condition: "sellable"}, {VariantID: e.shirt, Qty: 1, Condition: "damaged"},
					},
				}, e.who); err != nil {
					return err //nolint:wrapcheck // test
				}
				d, err := inventory.GetDocument(e.t.Context(), tx, lr.StockDocumentID)
				code = d.Code
				return err //nolint:wrapcheck // test
			})
			return code, []moveWant{{"doc:" + lr.StockDocumentID.String(), code, "in", "other", 2, 2, -1, "", false}}
		}},
		{"kiểm kho thừa 2 thiếu 1", func(e *moveEnv) (string, []moveWant) {
			st := e.stocktake(e.w1, map[uuid.UUID]int32{e.dress: 2, e.shirt: -1})
			key := "st:" + st.ID.String()
			return st.Code, []moveWant{
				{key + ":out", st.Code, "out", "stocktake", 1, 1, -1, "", false},
				{key + ":in", st.Code, "in", "stocktake", 1, 2, -1, "", false},
			}
		}},
	}
}

func moveCases() []moveCase {
	return slices.Concat(orderMoveCases(), returnMoveCases(), documentMoveCases(), otherMoveCases())
}

// TestStockMoves_Sources (plan kho hàng máy chủ, PR KHO-3): mỗi nguồn trong sổ hiện đúng một dạng phiếu.
func TestStockMoves_Sources(t *testing.T) {
	t.Parallel()
	e := newMoveEnv(t)
	for _, c := range moveCases() {
		code, want := c.run(e)
		rows, next, total := e.list(queries.MoveFilter{Scope: allStock(), Code: code})
		if want == nil {
			want = []moveWant{}
		}
		if got := wantOf(rows); !slices.Equal(got, want) || total != len(want) || next != nil {
			t.Errorf("%s:\n có %+v (total %d)\n muốn %+v", c.name, got, total, want)
		}
	}
}

// moveBare là phần của sổ kho mà ai xem sổ cũng thấy, để so trước và sau khi bị giới hạn xem đơn.
type moveBare struct {
	key, direction, source, warehouse string
	at                                time.Time
	skus, units                       int
}

func bareOf(ms []queries.Move) []moveBare {
	out := make([]moveBare, 0, len(ms))
	for _, m := range ms {
		out = append(out, moveBare{m.Key, m.Direction, m.Source, m.WarehouseName, m.At.UTC(), m.SKUs, m.Units})
	}
	return out
}

// listLimited là list của người chỉ thấy đơn do creator tạo (giới hạn xem đơn, PQ-5).
func (e *moveEnv) listLimited(creator uuid.UUID, f queries.MoveFilter) (rows []queries.Move, total int) {
	e.t.Helper()
	e.limited(creator, func(ctx context.Context, tx pgx.Tx) (err error) {
		rows, _, total, err = queries.StockMoves(ctx, tx, f)
		return err //nolint:wrapcheck // test
	})
	return rows, total
}

func (e *moveEnv) limited(creator uuid.UUID, fn func(ctx context.Context, tx pgx.Tx) error) {
	e.t.Helper()
	value, err := queries.OrderView{CreatedBy: &creator}.SettingValue()
	if err != nil {
		e.t.Fatal(err)
	}
	ctx := tenancy.WithSetting(e.t.Context(), db.Setting{Name: queries.OrderViewSetting, Value: value})
	if err := tenancy.WithTenant(ctx, e.staff.App, e.tenant, func(tx pgx.Tx) error { return fn(ctx, tx) }); err != nil {
		e.t.Fatal(err)
	}
}

// checkHiddenMove: phiếu m (bản đủ là full) của đơn ngoài phạm vi không có thông tin đơn, không tìm ra theo mã.
func (e *moveEnv) checkHiddenMove(creator uuid.UUID, m, full queries.Move) {
	e.t.Helper()
	if m.OrderID != nil || m.Code+m.OrderCode+m.CustomerName+m.Note+m.OrderNote != "" || m.Total != nil || m.Gross != nil {
		e.t.Errorf("phiếu của đơn ngoài phạm vi còn thông tin đơn: %+v", m)
	}
	for _, code := range []string{full.Code, full.OrderCode} {
		if rows, n := e.listLimited(creator, queries.MoveFilter{Scope: allStock(), Code: code}); n != 0 {
			e.t.Errorf("tìm theo mã %s ngoài phạm vi vẫn ra %+v", code, rows)
		}
	}
}

// Người bị giới hạn xem đơn thấy đủ phiếu, đủ số lượng của sổ kho; phiếu của đơn ngoài phạm vi trống mã đơn, mã phiếu trả,
// khách, tiền theo giá bán, và không tìm ra theo mã; phiếu khác, đơn trong phạm vi không đổi gì.
func TestStockMoves_OrderView(t *testing.T) {
	t.Parallel()
	e := newMoveEnv(t)
	creator := uuid.New()
	for _, c := range moveCases() {
		c.run(e)
	}
	o := e.order(e.w1, nil, reportseed.Item{Variant: e.dress, Qty: 2, Price: 100000})
	e.deliver(o)
	all := queries.MoveFilter{Scope: allStock(), Limit: 100}
	full, _, total := e.list(all)
	limited, n := e.listLimited(creator, all)
	if n != total || !slices.Equal(bareOf(limited), bareOf(full)) {
		t.Fatalf("sổ của người bị giới hạn khác sổ đủ (%d và %d phiếu):\n%+v\n%+v", n, total, bareOf(limited), bareOf(full))
	}
	hidden := 0
	for i, m := range limited {
		if full[i].OrderID == nil {
			if !reflect.DeepEqual(m, full[i]) {
				t.Errorf("phiếu không của đơn nào bị đổi: %+v, muốn %+v", m, full[i])
			}
			continue
		}
		hidden++
		e.checkHiddenMove(creator, m, full[i])
	}
	if hidden < 4 {
		t.Errorf("dữ liệu thử chỉ có %d phiếu của đơn", hidden)
	}

	key := e.outKey(o)
	e.limited(creator, func(ctx context.Context, tx pgx.Tx) error {
		m, lines, err := queries.StockMoveByKey(ctx, tx, allStock(), key)
		if err == nil && (m.Units != 2 || m.Total != nil || m.OrderCode != "" || len(lines) != 1 || lines[0].Quantity != 2 ||
			lines[0].UnitPrice != nil || lines[0].Total != nil || lines[0].Gross != nil || lines[0].Cost != nil) {
			t.Errorf("mở phiếu của đơn ngoài phạm vi: %+v, dòng %+v", m, lines)
		}
		return err //nolint:wrapcheck // test
	})
	e.staff.ExecSQL(t, e.tenant, "UPDATE ord.orders SET created_by = $1", creator)
	if own, _ := e.listLimited(creator, all); !reflect.DeepEqual(own, full) {
		t.Errorf("đơn trong phạm vi mà sổ vẫn bị trống:\n%+v\n%+v", own, full)
	}
}

// Trường đi kèm và dòng hàng của một phiếu; khóa hỏng, không có, ngoài phạm vi kho → ErrMoveNotFound.
func TestStockMoveByKey(t *testing.T) {
	t.Parallel()
	e := newMoveEnv(t)
	o := e.order(e.w1, nil, reportseed.Item{Variant: e.dress, Qty: 2, Price: 100000},
		reportseed.Item{Variant: e.shirt, Qty: 1, Price: 150000})
	e.deliver(o)
	key := e.outKey(o)

	m, lines, err := e.byKey(allStock(), key)
	if err != nil {
		t.Fatal(err)
	}
	if m.OrderID == nil || *m.OrderID != o.id || m.CustomerName != "Khách thử" || m.CreatedBy != nil || m.CreatedByName != "" ||
		m.WarehouseID != e.w1 || m.WarehouseName != "Kho 1" || m.Note != "Từ đơn hàng "+o.code || m.DocumentID != nil ||
		m.Version != nil {
		t.Errorf("phiếu giao hàng: %+v", m)
	}
	got := map[uuid.UUID][3]int64{}
	for _, l := range lines {
		if l.UnitPrice == nil || l.Total == nil || l.ProductID == uuid.Nil || l.Color != "Mặc định" || l.SKU != l.Size {
			t.Fatalf("dòng: %+v", l)
		}
		got[l.VariantID] = [3]int64{int64(l.Quantity), *l.UnitPrice, *l.Total}
	}
	if want := map[uuid.UUID][3]int64{e.dress: {2, 100000, 200000}, e.shirt: {1, 150000, 150000}}; !maps.Equal(got, want) {
		t.Errorf("dòng: %v, muốn %v", got, want)
	}

	doc, lines, err := e.byKey(queries.StockScope{WarehouseIDs: []uuid.UUID{e.w1}}, e.seen)
	if err != nil || doc.Code != e.stockIn1 || doc.Version == nil || !doc.Editable || doc.DocumentID == nil || len(lines) != 2 ||
		doc.Note != "Ghi chú phiếu" {
		t.Errorf("phiếu nhập: %+v, %d dòng, %v", doc, len(lines), err)
	}

	st := e.stocktake(e.w1, map[uuid.UUID]int32{e.dress: 1})
	if m, _, err := e.byKey(allStock(), "st:"+st.ID.String()+":in"); err != nil || m.StocktakeID == nil || *m.StocktakeID != st.ID {
		t.Errorf("phiếu bù trừ kiểm kho: %+v, %v", m, err)
	}
	for name, c := range map[string]struct {
		scope queries.StockScope
		key   string
	}{
		"kho khác":            {queries.StockScope{WarehouseIDs: []uuid.UUID{e.w2}}, key},
		"không kho nào":       {queries.StockScope{}, key},
		"không quyền xem kho": {queries.StockScope{AllWarehouses: true, Hidden: true}, key},
		"sai chiều":           {allStock(), "st:" + st.ID.String() + ":out"},
		"sai giờ":             {allStock(), fmt.Sprintf("out:%s:%d", o.id, 1)},
		"không có":            {allStock(), "doc:" + uuid.NewString()},
		"chữ lạ":              {allStock(), "khong-phai"},
		"giờ tràn":            {allStock(), "out:" + o.id.String() + ":9223372036854775807"},
	} {
		if _, _, err := e.byKey(c.scope, c.key); !errors.Is(err, queries.ErrMoveNotFound) {
			t.Errorf("%s: %v, muốn ErrMoveNotFound", name, err)
		}
	}
}

// Phiếu xuất theo đơn có tiền trước giảm, Giá vốn lúc giao, người phụ trách đơn (không có thì người lên đơn) và ghi chú nội bộ
// của đơn; phiếu nhập tay không có các phần đó. Mã chưa có Giá vốn lúc giao thì Cost trống chứ không phải 0.
func TestStockMoveByKey_OrderFacts(t *testing.T) {
	t.Parallel()
	e := newMoveEnv(t)
	seller, creator := e.seed.Staff("Chị Bán"), e.seed.Staff("Anh Lên Đơn")
	o := e.orderOf(e.w1, reportseed.OrderSpec{
		Items:  []reportseed.Item{{Variant: e.dress, Qty: 2, Price: 100000}, {Variant: e.shirt, Qty: 1, Price: 150000}},
		CareBy: seller, CreatedBy: creator, Discount: 35000,
	})
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO ord.order_notes (tenant_id, order_id, body, author_id, created_at)
			VALUES ($1, $2, 'Gói kỹ', $3, now() - interval '2 hours'), ($1, $2, 'Khách hẹn chiều', $3, now() - interval '1 hour')`,
			e.tenant, o.id, seller)
		return err //nolint:wrapcheck // test
	})
	e.deliver(o)
	setCosts := func(dress, shirt any) {
		for item, cost := range map[uuid.UUID]any{o.items[0]: dress, o.items[1]: shirt} {
			e.staff.ExecSQL(t, e.tenant, "UPDATE inventory.stock_reservations SET unit_cost = $2 WHERE order_item_id = $1", item, cost)
		}
	}
	setCosts(40000, nil)
	m, lines, err := e.byKey(allStock(), e.outKey(o))
	if err != nil {
		t.Fatal(err)
	}
	if m.Gross == nil || *m.Gross != 350000 || m.Total == nil || *m.Total != 315000 || m.CreatedByName != "Chị Bán" ||
		m.OrderNote != "Gói kỹ\nKhách hẹn chiều" {
		t.Errorf("phiếu xuất: %+v", m)
	}
	for _, l := range lines {
		switch {
		case l.Gross == nil || l.Total == nil:
			t.Errorf("dòng thiếu tiền: %+v", l)
		case l.VariantID == e.dress && (*l.Gross != 200000 || *l.Total != 180000 || l.Cost == nil || *l.Cost != 80000):
			t.Errorf("dòng có giảm giá: %+v", l)
		case l.VariantID == e.shirt && (*l.Gross != 150000 || *l.Total != 135000 || l.Cost != nil):
			t.Errorf("dòng chưa có Giá vốn: %+v", l)
		}
	}
	e.staff.ExecSQL(t, e.tenant, "UPDATE ord.orders SET care_by = NULL WHERE id = $1", o.id)
	if m, _, err := e.byKey(allStock(), e.outKey(o)); err != nil || m.CreatedByName != "Anh Lên Đơn" {
		t.Errorf("không có người phụ trách: %q, %v", m.CreatedByName, err)
	}
	doc, lines, err := e.byKey(allStock(), e.seen)
	if err != nil || doc.Gross != nil || doc.OrderNote != "" || doc.CreatedByName != "Chị Kho" || lines[0].Gross != nil || lines[0].Cost != nil {
		t.Errorf("phiếu nhập: %+v, %+v, %v", doc, lines, err)
	}
}

// TestStockMoves_MatchLedger: tổng SL có dấu của mọi phiếu theo mã và kho bằng tổng on_hand trong sổ. Dữ liệu đi qua mọi
// đường ghi on_hand hiện có; bảng ledgerSteps ghi đủ các đường đó. Thêm đường ghi mới thì phải thêm ca vào dữ liệu thử,
// không thì test này không thấy đường đó.
func TestStockMoves_MatchLedger(t *testing.T) {
	t.Parallel()
	e := newMoveEnv(t)
	for _, c := range moveCases() {
		c.run(e)
	}
	e.stocktake(e.w2, map[uuid.UUID]int32{e.shirt: -3})
	e.edit(e.document(inventory.KindImport, inventory.PartyOther, e.w1, e.cost(e.dress, 5, 50000)),
		e.cost(e.dress, 3, 50000), e.cost(e.shirt, 4, 70000))
	e.remove(e.document(inventory.KindExport, inventory.PartyOther, e.w2, e.cost(e.shirt, 2, 0)))

	type cell struct{ variant, warehouse uuid.UUID }
	ledger, steps := map[cell]int{}, []string{}
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		rows, err := tx.Query(t.Context(), `SELECT variant_id, warehouse_id, sum(delta)::int FROM inventory.stock_ledger
			WHERE bucket = 'on_hand' GROUP BY 1, 2`)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		var c cell
		var n int
		if _, err := pgx.ForEachRow(rows, []any{&c.variant, &c.warehouse, &n}, func() error { ledger[c] = n; return nil }); err != nil {
			return err //nolint:wrapcheck // test
		}
		return tx.QueryRow(t.Context(), `SELECT array_agg(DISTINCT doc_type || '/' || step ORDER BY doc_type || '/' || step)
			FROM inventory.stock_ledger WHERE bucket = 'on_hand'`).Scan(&steps)
	})
	want := []string{
		"adjust/loss", "adjust/post", "adjust/reverse_consume", "damage/post", "export/delete", "export/post", "import/edit_1",
		"import/post", "order/consume", "order/consume_partial", "return/return_receive", "stocktake/apply",
	}
	slices.Sort(steps)
	if !slices.Equal(steps, want) {
		t.Errorf("đường ghi on_hand của dữ liệu thử: %v, muốn %v", steps, want)
	}

	moves := map[cell]int{}
	rows, next, total := e.list(queries.MoveFilter{Scope: allStock(), Limit: 100})
	if next != nil || total != len(rows) {
		t.Fatalf("mong một trang: %d phiếu, total %d", len(rows), total)
	}
	for _, m := range rows {
		_, lines, err := e.byKey(allStock(), m.Key)
		if err != nil {
			t.Fatalf("%s: %v", m.Key, err)
		}
		sum, sign := 0, 1
		if m.Direction == queries.MoveOut {
			sign = -1
		}
		for _, l := range lines {
			moves[cell{l.VariantID, m.WarehouseID}] += sign * l.Quantity
			sum += l.Quantity
		}
		if sum != m.Units || len(lines) != m.SKUs {
			t.Errorf("%s: %d mã, %d cái; dòng có %d mã, %d cái", m.Key, m.SKUs, m.Units, len(lines), sum)
		}
	}
	if !maps.Equal(moves, ledger) {
		t.Errorf("tổng theo phiếu %v\nkhác sổ %v", moves, ledger)
	}
}

// TestStockMoves_HidesDeleted (KHO-5): phiếu đã xóa biến khỏi danh sách, tìm theo mã và mở theo khóa; phiếu đã sửa vẫn
// là một phiếu, hiện số mới, version mới.
func TestStockMoves_HidesDeleted(t *testing.T) {
	t.Parallel()
	e := newMoveEnv(t)
	kept := e.document(inventory.KindImport, inventory.PartyOther, e.w1, e.cost(e.dress, 5, 50000))
	gone := e.document(inventory.KindImport, inventory.PartyOther, e.w1, e.cost(e.dress, 7, 50000))
	_, _, before := e.list(queries.MoveFilter{Scope: allStock()})
	kept = e.edit(kept, e.cost(e.dress, 3, 60000), e.cost(e.shirt, 1, 20000))
	e.remove(gone)

	rows, _, total := e.list(queries.MoveFilter{Scope: allStock()})
	if total != before-1 || slices.ContainsFunc(rows, func(m queries.Move) bool { return m.Code == gone.Code }) {
		t.Errorf("danh sách có %d phiếu, mong %d và không có %s", total, before-1, gone.Code)
	}
	if rows, _, total := e.list(queries.MoveFilter{Scope: allStock(), Code: gone.Code}); len(rows) != 0 || total != 0 {
		t.Errorf("tìm theo mã phiếu đã xóa: %+v", rows)
	}
	if _, _, err := e.byKey(allStock(), "doc:"+gone.ID.String()); !errors.Is(err, queries.ErrMoveNotFound) {
		t.Errorf("mở phiếu đã xóa: %v, muốn ErrMoveNotFound", err)
	}
	rows, _, _ = e.list(queries.MoveFilter{Scope: allStock(), Code: kept.Code})
	want := []moveWant{{"doc:" + kept.ID.String(), kept.Code, "in", "other", 2, 4, 200000, "", true}}
	if got := wantOf(rows); !slices.Equal(got, want) || *rows[0].Version != kept.Version {
		t.Errorf("phiếu đã sửa:\n có %+v\n muốn %+v", got, want)
	}
}

// batch ghi bốn phiếu (nhập, xuất, điều chỉnh, giao hàng) trong một transaction: cùng một thời điểm.
func (e *moveEnv) batch() {
	e.t.Helper()
	o := e.order(e.w1, nil, reportseed.Item{Variant: e.dress, Qty: 1, Price: 100000})
	e.app(func(tx pgx.Tx, w inventory.Writer) error {
		for kind, qty := range map[string]int32{inventory.KindImport: 2, inventory.KindExport: 1, inventory.KindAdjust: -1} {
			if _, err := e.postIn(tx, w, kind, "", e.w1, inventory.DocumentLine{VariantID: e.shirt, Quantity: qty}); err != nil {
				return err
			}
		}
		return e.sendAndDeliver(tx, w, o)
	})
}

// pages đi hết các trang của f qua chuỗi con trỏ như API; trả từng trang.
func (e *moveEnv) pages(f queries.MoveFilter, wantTotal int) [][]queries.Move {
	e.t.Helper()
	var out [][]queries.Move
	for {
		rows, next, total := e.list(f)
		out = append(out, rows)
		if total != wantTotal {
			e.t.Fatalf("trang %d: total %d, muốn %d", len(out), total, wantTotal)
		}
		if next == nil {
			return out
		}
		parsed, ok := queries.ParseMoveCursor(next.String())
		if !ok || !parsed.At.Equal(next.At) || parsed.Key != next.Key {
			e.t.Fatalf("con trỏ đổi khi mã hóa: %+v → %+v", next, parsed)
		}
		f.Cursor = &parsed
	}
}

// TestStockMoves_Paging: 120 phiếu trộn nguồn, bốn phiếu mỗi thời điểm: ba trang 50, không lặp, không mất.
func TestStockMoves_Paging(t *testing.T) {
	t.Parallel()
	e := newMoveEnv(t)
	old, _, _ := e.list(queries.MoveFilter{Scope: allStock()})
	for range 30 {
		e.batch()
	}
	pages := e.pages(queries.MoveFilter{Scope: allStock(), From: old[0].At.Add(time.Microsecond), Limit: 50}, 120)
	all := slices.Concat(pages...)
	keys, instants := map[string]bool{}, map[time.Time]bool{}
	for i, m := range all {
		keys[m.Key], instants[m.At.UTC()] = true, true
		if i > 0 && (m.At.After(all[i-1].At) || m.At.Equal(all[i-1].At) && m.Key >= all[i-1].Key) {
			t.Errorf("%s đứng sau %s: sai thứ tự", m.Key, all[i-1].Key)
		}
	}
	if len(pages) != 3 || len(all) != 120 || len(keys) != 120 || len(instants) != 30 {
		t.Errorf("%d trang, %d phiếu, %d khóa, %d thời điểm; muốn 3, 120, 120, 30", len(pages), len(all), len(keys), len(instants))
	}
}

func TestStockMoves_Filters(t *testing.T) {
	t.Parallel()
	e := newMoveEnv(t)
	o := e.order(e.w1, e.customerReturn(1, 100000), reportseed.Item{Variant: e.dress, Qty: 1, Price: 100000})
	e.deliver(o)
	e.app(func(tx pgx.Tx, w inventory.Writer) error {
		return w.ReceiveCustomerReturn(e.t.Context(), tx, o.ret,
			[]inventory.ReturnLine{{VariantID: e.dress, WarehouseID: e.w1, Qty: 1}}, e.who)
	})
	e.stocktake(e.w2, map[uuid.UUID]int32{e.dress: 1})
	// Mới nhất trước: st:in (w2), ret (w1), out (w1), nhập khác (w2), nhập nhà cung cấp (w1).
	all, _, _ := e.list(queries.MoveFilter{Scope: allStock()})
	if len(all) != 5 {
		t.Fatalf("mong 5 phiếu: %+v", all)
	}
	only := func(ids ...uuid.UUID) queries.StockScope { return queries.StockScope{WarehouseIDs: ids} }
	end := &queries.MoveCursor{At: all[4].At, Key: all[4].Key}
	for name, c := range map[string]struct {
		f    queries.MoveFilter
		want []int // chỉ số trong all
	}{
		"chỉ nhập":              {queries.MoveFilter{Direction: queries.MoveIn}, []int{0, 1, 3, 4}},
		"chỉ xuất":              {queries.MoveFilter{Direction: queries.MoveOut}, []int{2}},
		"giao hàng":             {queries.MoveFilter{Source: queries.MoveDelivery}, []int{1, 2}},
		"nhà cung cấp":          {queries.MoveFilter{Source: queries.MoveSupplier}, []int{4}},
		"kiểm kho":              {queries.MoveFilter{Source: queries.MoveStocktake}, []int{0}},
		"khác":                  {queries.MoveFilter{Source: queries.MoveOther}, []int{3}},
		"xuất từ nhà cung cấp":  {queries.MoveFilter{Source: queries.MoveSupplier, Direction: queries.MoveOut}, nil},
		"kho 2":                 {queries.MoveFilter{WarehouseID: &e.w2}, []int{0, 3}},
		"phạm vi kho 1":         {queries.MoveFilter{Scope: only(e.w1)}, []int{1, 2, 4}},
		"kho ngoài phạm vi":     {queries.MoveFilter{Scope: only(e.w1), WarehouseID: &e.w2}, nil},
		"phạm vi rỗng":          {queries.MoveFilter{Scope: only([]uuid.UUID{}...)}, nil},
		"mã đơn, chữ thường":    {queries.MoveFilter{Code: " " + "dh" + o.code[2:] + " "}, []int{1, 2}},
		"mã phiếu trả":          {queries.MoveFilter{Code: o.retCode}, []int{1}},
		"mã phiếu nhập":         {queries.MoveFilter{Code: e.stockIn1}, []int{4}},
		"một phần mã":           {queries.MoveFilter{Code: o.code[:8]}, nil},
		"có mã thì bỏ qua ngày": {queries.MoveFilter{Code: o.code, From: time.Now().Add(time.Hour)}, []int{1, 2}},
		"từ đúng lúc nhận trả":  {queries.MoveFilter{From: all[1].At}, []int{0, 1}},
		"tới đúng lúc nhận trả": {queries.MoveFilter{To: all[1].At}, []int{2, 3, 4}},
		"mã đơn ở kho 2":        {queries.MoveFilter{Code: o.code, WarehouseID: &e.w2}, nil},
	} {
		if !c.f.Scope.AllWarehouses && c.f.Scope.WarehouseIDs == nil {
			c.f.Scope = allStock()
		}
		rows, _, total := e.list(c.f)
		got, want := make([]string, 0, len(rows)), make([]string, 0, len(c.want))
		for _, m := range rows {
			got = append(got, m.Key)
		}
		for _, i := range c.want {
			want = append(want, all[i].Key)
		}
		if !slices.Equal(got, want) || total != len(want) {
			t.Errorf("%s: %v (total %d), muốn %v", name, got, total, want)
		}
	}
	if rows, next, total := e.list(queries.MoveFilter{Scope: allStock(), Cursor: end}); len(rows) != 0 || next != nil || total != 5 {
		t.Errorf("trang sau trang cuối: %d phiếu, total %d; muốn 0, 5", len(rows), total)
	}
	if rows, _, total := e.listAs(e.staff.Tenant(t, "B"), queries.MoveFilter{Scope: allStock()}); len(rows) != 0 || total != 0 {
		t.Errorf("tenant B thấy %d phiếu, total %d", len(rows), total)
	}
}

func (e *moveEnv) lineList(f queries.MoveLineFilter) (rows []queries.MoveWithLine, next *queries.MoveCursor, total int) {
	e.t.Helper()
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, func(tx pgx.Tx) (err error) {
		rows, next, total, err = queries.StockMoveLines(e.t.Context(), tx, f)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return rows, next, total
}

func lineID(r queries.MoveWithLine) string { return r.Key + ":" + r.Line.VariantID.String() }

// moveHead là phần chung của phiếu mà dòng nào của nó cũng mang.
func moveHead(m queries.Move) string {
	return fmt.Sprint(m.Code, m.Direction, m.Source, m.At.UnixMicro(), m.WarehouseID, m.WarehouseName, m.Note, m.OrderNote,
		m.CreatedByName, m.CustomerName, m.OrderCode, m.OrderID)
}

func lineValue(l queries.MoveLineRow) string {
	money := func(v *int64) int64 {
		if v == nil {
			return -1
		}
		return *v
	}
	return fmt.Sprint(l.ProductID, l.SKU, l.ProductName, l.Color, l.Size, l.Quantity, money(l.UnitPrice), money(l.Total), money(l.Gross),
		l.ImageID, l.ImageFileID)
}

// checkMoveLines so các dòng rows của phiếu m với phiếu đó khi mở ra; ids là dòng theo id.
func (e *moveEnv) checkMoveLines(m queries.Move, rows []queries.MoveWithLine, ids map[string]queries.MoveLineRow) {
	t := e.t
	t.Helper()
	_, detail, err := e.byKey(allStock(), m.Key)
	if err != nil {
		t.Fatalf("%s: %v", m.Key, err)
	}
	units := 0
	for _, r := range rows {
		units += r.Line.Quantity
		if got, want := moveHead(r.Move), moveHead(m); got != want {
			t.Errorf("%s: phần phiếu %s, muốn %s", lineID(r), got, want)
		}
	}
	if len(rows) != m.SKUs || units != m.Units || len(detail) != m.SKUs {
		t.Errorf("%s: %d dòng, %d cái; muốn %d, %d", m.Key, len(rows), units, m.SKUs, m.Units)
	}
	for _, want := range detail {
		id := m.Key + ":" + want.VariantID.String()
		if got := lineValue(ids[id]); got != lineValue(want) {
			t.Errorf("%s: %s, muốn %s", id, got, lineValue(want))
		}
	}
}

// TestStockMoveLines_MatchMoves (plan kho hàng máy chủ, PR KHO-4): dòng gom theo key ra đúng các phiếu của StockMoves,
// đúng số mã, số cái, từng dòng như mở phiếu.
func TestStockMoveLines_MatchMoves(t *testing.T) {
	t.Parallel()
	e := newMoveEnv(t)
	for _, c := range moveCases() {
		c.run(e)
	}
	// Phiếu đã sửa hiện số mới, phiếu đã xóa không còn dòng nào (KHO-5).
	e.edit(e.document(inventory.KindImport, inventory.PartyOther, e.w1, e.cost(e.dress, 5, 50000)),
		e.cost(e.dress, 3, 60000), e.cost(e.shirt, 1, 20000))
	e.remove(e.document(inventory.KindImport, inventory.PartyOther, e.w1, e.cost(e.shirt, 4, 10000)))

	moves, _, _ := e.list(queries.MoveFilter{Scope: allStock(), Limit: 100})
	lines, next, total := e.lineList(queries.MoveLineFilter{MoveFilter: queries.MoveFilter{Scope: allStock(), Limit: 100}})
	if next != nil || total != len(lines) {
		t.Fatalf("mong một trang: %d dòng, total %d", len(lines), total)
	}
	byKey := map[string][]queries.MoveWithLine{}
	ids := map[string]queries.MoveLineRow{}
	for _, r := range lines {
		byKey[r.Key] = append(byKey[r.Key], r)
		ids[lineID(r)] = r.Line
	}
	if len(ids) != len(lines) || len(byKey) != len(moves) {
		t.Fatalf("%d dòng, %d id; %d khóa, %d phiếu", len(lines), len(ids), len(byKey), len(moves))
	}
	for _, m := range moves {
		e.checkMoveLines(m, byKey[m.Key], ids)
	}
}

// linePages đi hết các trang của f qua chuỗi con trỏ; trả số trang và mọi dòng.
func (e *moveEnv) linePages(f queries.MoveLineFilter, wantTotal int) (pages int, all []queries.MoveWithLine) {
	e.t.Helper()
	for {
		rows, next, total := e.lineList(f)
		pages, all = pages+1, append(all, rows...)
		if total != wantTotal {
			e.t.Fatalf("trang %d: total %d, muốn %d", pages, total, wantTotal)
		}
		if next == nil {
			return pages, all
		}
		parsed, ok := queries.ParseMoveCursor(next.String())
		if !ok {
			e.t.Fatalf("con trỏ hỏng: %+v", next)
		}
		f.Cursor = &parsed
	}
}

// tenImports ghi mười phiếu nhập hai mã trong một transaction: cùng một thời điểm.
func (e *moveEnv) tenImports() {
	e.t.Helper()
	e.app(func(tx pgx.Tx, w inventory.Writer) error {
		for range 10 {
			if _, err := e.postIn(tx, w, inventory.KindImport, inventory.PartyOther, e.w1,
				inventory.DocumentLine{VariantID: e.dress, Quantity: 1},
				inventory.DocumentLine{VariantID: e.shirt, Quantity: 1}); err != nil {
				return err
			}
		}
		return nil
	})
}

// TestStockMoveLines_Product (plan kho hàng máy chủ, PR KHO-4): 200 lần nhập của một mã, bốn trang, mới nhất trước,
// không lẫn mã khác; mười phiếu cùng một thời điểm không lặp, không mất.
func TestStockMoveLines_Product(t *testing.T) {
	t.Parallel()
	e := newMoveEnv(t)
	old, _, _ := e.list(queries.MoveFilter{Scope: allStock()})
	for range 20 {
		e.tenImports()
	}
	base := queries.MoveFilter{Scope: allStock(), From: old[0].At.Add(time.Microsecond), Limit: 50}
	pages, all := e.linePages(queries.MoveLineFilter{MoveFilter: base, VariantID: &e.shirt}, 200)
	ids := map[string]bool{}
	for i, r := range all {
		ids[lineID(r)] = true
		if r.Line.VariantID != e.shirt {
			t.Fatalf("lẫn mã khác: %s", lineID(r))
		}
		if i > 0 && (r.At.After(all[i-1].At) || r.At.Equal(all[i-1].At) && lineID(r) >= lineID(all[i-1])) {
			t.Errorf("%s đứng sau %s: sai thứ tự", lineID(r), lineID(all[i-1]))
		}
	}
	if pages != 4 || len(all) != 200 || len(ids) != 200 {
		t.Fatalf("%d trang, %d dòng, %d id; muốn 4, 200, 200", pages, len(all), len(ids))
	}

	product, unknown := all[0].Line.ProductID, uuid.New()
	for name, c := range map[string]struct {
		f    queries.MoveLineFilter
		want int
	}{
		"theo mẫu":          {queries.MoveLineFilter{MoveFilter: base, ProductID: &product}, 200},
		"mẫu và biến thể":   {queries.MoveLineFilter{MoveFilter: base, ProductID: &product, VariantID: &e.shirt}, 200},
		"biến thể mẫu khác": {queries.MoveLineFilter{MoveFilter: base, ProductID: &product, VariantID: &e.dress}, 0},
		"mẫu không có":      {queries.MoveLineFilter{MoveFilter: base, ProductID: &unknown}, 0},
		"biến thể không có": {queries.MoveLineFilter{MoveFilter: base, VariantID: &unknown}, 0},
		"mã phiếu và mã":    {queries.MoveLineFilter{MoveFilter: queries.MoveFilter{Scope: allStock(), Code: e.stockIn1}, VariantID: &e.shirt}, 1},
	} {
		if rows, _, total := e.lineList(c.f); total != c.want || len(rows) != min(c.want, 50) {
			t.Errorf("%s: %d dòng, total %d; muốn %d", name, len(rows), total, c.want)
		}
	}
}

// storeOrder là một đơn đã giao ở kho 1, khách trả một cái đã nhập kho; store: đơn của quầy (kênh store).
func (e *moveEnv) storeOrder(store bool) moveOrder {
	e.t.Helper()
	o := e.order(e.w1, e.customerReturn(1, 90000), reportseed.Item{Variant: e.dress, Qty: 2, Price: 100000})
	if store {
		e.staff.ExecSQL(e.t, e.tenant, "UPDATE ord.orders SET channel = 'store' WHERE id = $1", o.id)
	}
	e.deliver(o)
	e.receiveOne(o)
	return o
}

// TestStockMoves_RetailKinds (PR Q-5): bán quầy là phiếu retail, trả quầy là retail_return; đơn online giữ delivery. Lọc
// theo từng kiểu không lẫn, tổng không đếm đôi.
func TestStockMoves_RetailKinds(t *testing.T) {
	t.Parallel()
	e := newMoveEnv(t)
	shop, web := e.storeOrder(true), e.storeOrder(false)
	sold := moveWant{e.outKey(shop), shop.code, "out", "retail", 1, 2, 200000, shop.code, false}
	back := moveWant{"ret:" + shop.ret.String(), shop.retCode, "in", "retail_return", 1, 1, 90000, shop.code, false}
	online := []moveWant{
		{"ret:" + web.ret.String(), web.retCode, "in", "delivery", 1, 1, 90000, web.code, false},
		{e.outKey(web), web.code, "out", "delivery", 1, 2, 200000, web.code, false},
	}
	for name, c := range map[string]struct {
		f    queries.MoveFilter
		want []moveWant
	}{
		"đơn quầy":                   {queries.MoveFilter{Code: shop.code}, []moveWant{back, sold}},
		"đơn online":                 {queries.MoveFilter{Code: web.code}, online},
		"mã phiếu trả của quầy":      {queries.MoveFilter{Code: shop.retCode}, []moveWant{back}},
		"lọc Bán lẻ":                 {queries.MoveFilter{Source: queries.MoveRetail}, []moveWant{sold}},
		"lọc Trả hàng":               {queries.MoveFilter{Source: queries.MoveRetailReturn}, []moveWant{back}},
		"lọc Giao hàng":              {queries.MoveFilter{Source: queries.MoveDelivery}, online},
		"Bán lẻ không có chiều nhập": {queries.MoveFilter{Source: queries.MoveRetail, Direction: queries.MoveIn}, []moveWant{}},
	} {
		c.f.Scope = allStock()
		rows, _, total := e.list(c.f)
		if got := wantOf(rows); !slices.Equal(got, c.want) || total != len(c.want) {
			t.Errorf("%s:\n có %+v (total %d)\n muốn %+v", name, got, total, c.want)
		}
	}
	for _, w := range []moveWant{sold, back} {
		if m, _, err := e.byKey(allStock(), w.key); err != nil || m.Source != w.source {
			t.Errorf("mở phiếu %s: kiểu %q, %v; muốn %q", w.key, m.Source, err, w.source)
		}
		lines, _, total := e.lineList(queries.MoveLineFilter{MoveFilter: queries.MoveFilter{Scope: allStock(), Source: w.source}})
		if total != 1 || len(lines) != 1 || lines[0].Key != w.key || lines[0].Source != w.source {
			t.Errorf("tab Sản phẩm, lọc %s: %+v (total %d)", w.source, lines, total)
		}
	}
	if rows, _, total := e.listAs(e.staff.Tenant(t, "B"), queries.MoveFilter{Scope: allStock(), Source: queries.MoveRetail}); len(rows) != 0 || total != 0 {
		t.Errorf("tenant B thấy %d phiếu, total %d", len(rows), total)
	}
}
