package invoice_test

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/invoice/fake"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Hóa đơn điều chỉnh trên PostgreSQL thật với hãng giả (plan hoa-don-dien-tu-may-chu, PR HD-5): đơn giao, lùi, hoàn, trả
// qua module order như ở máy chủ; sự kiện giao cho consumer của module invoice; lệnh phát hành chạy bằng worker. Đơn thử
// (draftEnv.place): 2 chiếc v1 còn 480.000đ sau giảm, 1 chiếc v2 180.000đ, hóa đơn bán 660.000đ.

// adjEnv là issueEnv kèm các bước lùi giao, hãng hoàn, khách trả.
type adjEnv struct{ *issueEnv }

func newAdjEnv(t *testing.T) *adjEnv {
	t.Helper()
	return &adjEnv{issueEnv: newIssueEnv(t)}
}

func (e *adjEnv) carrier() order.Actor {
	return order.Actor{TenantID: e.tenant, Type: inventory.ActorCarrier}
}

// later là giờ của các bước sau khi giao.
func later() time.Time { return draftAt().Add(3 * time.Hour) }

// feed giao sự kiện topic với payload cho consumer, trong tx riêng của crm_app.
func (e *adjEnv) feed(topic string, payload any) error {
	raw, err := json.Marshal(payload)
	if err != nil {
		return err //nolint:wrapcheck // test
	}
	return e.try(func(tx pgx.Tx) error {
		return e.consumer.Handle(e.t.Context(), events.StoredEvent{ID: uuid.New(), TenantID: e.tenant, Topic: topic, Payload: raw}, tx)
	})
}

func (e *adjEnv) mustFeed(topic string, payload any) {
	e.t.Helper()
	if err := e.feed(topic, payload); err != nil {
		e.t.Fatalf("consumer nhận %s: %v", topic, err)
	}
}

// step báo hãng đã lấy hoặc đã giao đơn o bằng vận đơn shipment.
func (e *adjEnv) step(o order.Order, shipment uuid.UUID, step order.ShipmentStep) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		_, err := e.ow().OnShipmentEvent(e.t.Context(), tx, e.shop.Seller, o.ID, shipment, step, e.carrier(), draftAt().Add(time.Hour))
		return err //nolint:wrapcheck // test
	})
}

// ship giao đơn o và đưa sự kiện order.delivered cho consumer; trả vận đơn.
func (e *adjEnv) ship(o order.Order) uuid.UUID {
	e.t.Helper()
	shipment := e.attach(o)
	e.step(o, shipment, order.StepDelivered)
	e.delivered(o)
	return shipment
}

// of trả các hóa đơn của đơn o theo mã tham chiếu: hóa đơn bán rồi các hóa đơn điều chỉnh -DC1, -DC2…
func (e *adjEnv) of(o order.Order) []invoice.Invoice {
	e.t.Helper()
	var out []invoice.Invoice
	e.app(func(tx pgx.Tx) (err error) {
		out, err = invoice.OrderInvoices(e.t.Context(), tx, o.ID)
		return err //nolint:wrapcheck // test
	})
	slices.SortFunc(out, func(a, b invoice.Invoice) int { return strings.Compare(a.Ref, b.Ref) })
	return out
}

// sale trả hóa đơn bán của đơn o; không có đúng một hóa đơn bán đứng đầu thì dừng test.
func (e *adjEnv) sale(o order.Order) invoice.Invoice {
	e.t.Helper()
	all := e.of(o)
	if len(all) == 0 || all[0].Kind != invoice.KindSale {
		e.t.Fatalf("đơn %s chưa có hóa đơn bán (%d hóa đơn)", o.Code, len(all))
	}
	return all[0]
}

// adjusts trả các hóa đơn điều chỉnh của đơn o, theo số DC.
func (e *adjEnv) adjusts(o order.Order) []invoice.Invoice {
	e.t.Helper()
	all := e.of(o)
	return slices.DeleteFunc(all, func(i invoice.Invoice) bool { return i.Kind != invoice.KindAdjust })
}

// issuedOrder: một đơn đã giao, hóa đơn bán đã phát hành qua lệnh (hãng giả ở ca đang đặt); trả đơn, vận đơn, hóa đơn.
func (e *adjEnv) issuedOrder() (order.Order, uuid.UUID, invoice.Invoice) {
	e.t.Helper()
	o := e.place()
	shipment := e.ship(o)
	return o, shipment, e.issueSale(o, 660_000)
}

// issueSale bấm Phát hành hóa đơn bán của đơn o rồi chạy hết lệnh: phải ra Đã phát hành với tổng total.
func (e *adjEnv) issueSale(o order.Order, total int64) invoice.Invoice {
	e.t.Helper()
	e.issue(1, e.sale(o).ID)
	e.drain()
	inv := e.sale(o)
	if inv.Status != invoice.StatusIssued || inv.Total != total {
		e.t.Fatalf("hóa đơn bán sau khi phát hành: %+v, muốn tổng %d", inv.AuditFields(), total)
	}
	return inv
}

// takeBack: khách trả qty chiếc của dòng thứ item của đơn o, kho nhận đủ, bán lại được (chưa đưa sự kiện cho consumer).
func (e *adjEnv) takeBack(o order.Order, item, qty int) order.Return {
	e.t.Helper()
	in := order.CreateReturnInput{
		Kind: order.ReturnCustomer, Reason: "không vừa",
		Lines: []order.ReturnLineInput{{OrderItemID: o.Items[item].ID, Quantity: qty}},
	}
	var out order.Return
	e.app(func(tx pgx.Tx) error {
		r, err := e.ow().CreateReturn(e.t.Context(), tx, e.shop.Seller, o.ID, in, e.actor, later())
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		out, err = e.receive(tx, r)
		return err
	})
	return out
}

// receive là kho nhận đủ mọi dòng của phiếu r, hàng bán lại được.
func (e *adjEnv) receive(tx pgx.Tx, r order.Return) (order.Return, error) {
	var lines []order.ReceiveLine
	for _, it := range r.Items {
		lines = append(lines, order.ReceiveLine{OrderItemID: it.OrderItemID, Condition: order.ConditionSellable})
	}
	return e.ow().ReceiveReturn(e.t.Context(), tx, e.shop.Seller, r.ID, r.Version, lines, e.actor, later()) //nolint:wrapcheck // test
}

// returned là sự kiện kho nhận phiếu r của đơn o.
func (e *adjEnv) returned(o order.Order, r order.Return) error {
	topic := order.TopicOrderPartiallyReturned
	if r.Kind == order.ReturnCarrier {
		topic = order.TopicOrderReturned
	}
	return e.feed(topic, order.ReturnReceived{
		Changed: order.Changed{OrderID: o.ID, SellerID: e.shop.Seller}, ReturnID: r.ID, Kind: r.Kind, RefundAmount: r.RefundAmount,
	})
}

// giveBack là takeBack rồi đưa sự kiện cho consumer.
func (e *adjEnv) giveBack(o order.Order, item, qty int) order.Return {
	e.t.Helper()
	r := e.takeBack(o, item, qty)
	if err := e.returned(o, r); err != nil {
		e.t.Fatalf("consumer nhận phiếu trả: %v", err)
	}
	return r
}

// reverse: hãng sửa "đã giao" của đơn o (đơn về Đã xác nhận), đưa sự kiện cho consumer.
func (e *adjEnv) reverse(o order.Order, shipment uuid.UUID) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		applied, err := e.ow().ReverseDelivery(e.t.Context(), tx, e.shop.Seller, o.ID, shipment, uuid.New(), "carrier_corrected", e.carrier(), later())
		if err == nil && !applied {
			err = errors.New("đảo giao không áp dụng")
		}
		return err
	})
	e.mustFeed(order.TopicOrderDeliveryReversed, order.Changed{OrderID: o.ID, SellerID: e.shop.Seller, Status: order.StatusConfirmed})
}

// carrierBack: hãng hoàn cả đơn o (đang Đã xác nhận, vận đơn shipment), kho nhận kiện hoàn, đưa sự kiện cho consumer.
func (e *adjEnv) carrierBack(o order.Order, shipment uuid.UUID) order.Return {
	e.t.Helper()
	var out order.Return
	e.app(func(tx pgx.Tx) error {
		if _, err := e.ow().OnShipmentReturning(e.t.Context(), tx, e.shop.Seller, o.ID, shipment, e.carrier(), later()); err != nil {
			return err //nolint:wrapcheck // test
		}
		r, err := order.CarrierReturnFor(e.t.Context(), tx, e.shop.Seller, shipment)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		out, err = e.receive(tx, r)
		return err
	})
	if err := e.returned(o, out); err != nil {
		e.t.Fatalf("consumer nhận phiếu hoàn của hãng: %v", err)
	}
	return out
}

// partialSlip ghi phiếu phần khách không nhận (1 chiếc dòng đầu) của đơn o đã giao một phần bằng vận đơn shipment.
func (e *adjEnv) partialSlip(o order.Order, shipment uuid.UUID) order.Return {
	e.t.Helper()
	var out order.Return
	e.app(func(tx pgx.Tx) (err error) {
		missed := []order.ReturnLineInput{{OrderItemID: o.Items[0].ID, Quantity: 1}}
		out, err = e.ow().CreatePartialReturn(e.t.Context(), tx, e.shop.Seller, o.ID, shipment, missed, e.actor, draftAt().Add(time.Hour))
		return err //nolint:wrapcheck // test
	})
	return out
}

// slipOf đọc phiếu phần khách không nhận của đơn o giao một phần (draftEnv.deliverPartial đã ghi).
func (e *adjEnv) slipOf(o order.Order) order.Return {
	e.t.Helper()
	var out order.Return
	e.app(func(tx pgx.Tx) error {
		rs, _, err := order.ListReturns(e.t.Context(), tx, e.shop.Seller, order.ReturnFilter{OrderID: &o.ID})
		if err == nil && (len(rs) != 1 || rs[0].Kind != order.ReturnPartialDelivery) {
			err = errors.New("không thấy phiếu giao một phần")
		}
		if err == nil {
			out = rs[0]
		}
		return err
	})
	return out
}

// partialBack: kho nhận phần hoàn của phiếu giao một phần r, đưa sự kiện cho consumer.
func (e *adjEnv) partialBack(o order.Order, r order.Return) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) (err error) {
		r, err = e.receive(tx, r)
		return err
	})
	if err := e.returned(o, r); err != nil {
		e.t.Fatalf("consumer nhận phần hoàn của đơn giao một phần: %v", err)
	}
}

// markDeliveredPartial: hãng giao một phần đơn o (1 chiếc dòng đầu và cả dòng hai), chưa ghi phiếu phần không nhận.
func (e *adjEnv) markDeliveredPartial(o order.Order) uuid.UUID {
	e.t.Helper()
	shipment := e.attach(o)
	e.app(func(tx pgx.Tx) error {
		got := []order.DeliveredLine{{OrderItemID: o.Items[0].ID, Qty: 1}, {OrderItemID: o.Items[1].ID, Qty: 1}}
		_, err := e.ow().MarkDeliveredPartial(e.t.Context(), tx, e.shop.Seller, o.ID, shipment, got, e.actor, draftAt().Add(time.Hour))
		return err //nolint:wrapcheck // test
	})
	return shipment
}

// wantAdjust kiểm hóa đơn điều chỉnh inv: mã tham chiếu, trạng thái, tổng tiền, tổng dòng bằng tổng, dẫn hóa đơn gốc.
func wantAdjust(t *testing.T, name string, inv, origin invoice.Invoice, ref, status string, total int64) {
	t.Helper()
	if inv.Ref != ref || inv.Status != status || inv.Total != total || lineTotal(inv) != total || inv.Action != "adjust" ||
		inv.OriginRef != origin.Ref || inv.OriginNumber != origin.Number || inv.Buyer != origin.Buyer {
		t.Errorf("%s: hóa đơn điều chỉnh %+v, gốc %q số %q, tổng dòng %d; muốn %s %s %d", name, inv.AuditFields(), inv.OriginRef,
			inv.OriginNumber, lineTotal(inv), ref, status, total)
	}
}

// same: hóa đơn đã phát hành không bị đổi gì.
func same(t *testing.T, name string, before, after invoice.Invoice) {
	t.Helper()
	if after.Status != before.Status || after.Total != before.Total || after.Version != before.Version || after.Number != before.Number ||
		len(after.Lines) != len(before.Lines) || after.Buyer != before.Buyer {
		t.Errorf("%s: hóa đơn gốc bị đổi: %+v", name, after.AuditFields())
	}
}

// Bảng 12 ô của việc 10, cột "Hóa đơn gốc đã phát hành": hãng hoàn cả đơn → điều chỉnh giảm toàn bộ; giao một phần, kho
// nhận phần hoàn → giảm phần hoàn; khách trả → giảm phần trả; đơn lùi Thành công → điều chỉnh ở Cần xử lý. Hóa đơn gốc
// không đổi ở ô nào.
func TestAdjust_Matrix(t *testing.T) {
	t.Parallel()
	t.Run("gốc đã phát hành", func(t *testing.T) {
		t.Parallel()
		e := newAdjEnv(t)
		e.issuedCarrierReturn()
		e.issuedPartialDelivery()
		e.issuedCustomerReturn()
	})
	t.Run("gốc còn nháp", func(t *testing.T) {
		t.Parallel()
		e := newAdjEnv(t)
		e.draftCells()
	})
	t.Run("chưa có hóa đơn", func(t *testing.T) {
		t.Parallel()
		e := newAdjEnv(t)
		e.settings(func(s *invoice.Settings) { s.Apply = invoice.ApplyManual })
		e.noInvoiceCells()
	})
}

// Ô lùi Thành công và ô hãng hoàn cả đơn: lúc lùi có hóa đơn điều chỉnh giảm toàn bộ ở Cần xử lý; kiện hoàn về kho thì
// chính hóa đơn đó sang nháp (không lập thêm).
func (e *adjEnv) issuedCarrierReturn() {
	t := e.t
	t.Helper()
	o, shipment, origin := e.issuedOrder()
	e.reverse(o, shipment)
	adj := e.adjusts(o)
	if len(adj) != 1 {
		t.Fatalf("đơn lùi Thành công: %d hóa đơn điều chỉnh, muốn 1", len(adj))
	}
	wantAdjust(t, "lùi Thành công", adj[0], origin, o.Code+"-DC1", invoice.StatusTodo, -660_000)
	if !strings.Contains(adj[0].ErrorText, "Đơn đã lùi trạng thái sau khi phát hành") {
		t.Errorf("câu lỗi lúc lùi: %q", adj[0].ErrorText)
	}
	r := e.carrierBack(o, shipment)
	if err := e.returned(o, r); err != nil { // sự kiện tới lần hai
		t.Fatal(err)
	}
	after := e.adjusts(o)
	if len(after) != 1 || after[0].ID != adj[0].ID {
		t.Fatalf("hãng hoàn cả đơn: %d hóa đơn điều chỉnh, muốn dùng lại hóa đơn lúc lùi", len(after))
	}
	wantAdjust(t, "hãng hoàn cả đơn", after[0], origin, o.Code+"-DC1", invoice.StatusDraft, -660_000)
	if len(after[0].Lines) != 2 || after[0].Lines[0].Qty != 2 || after[0].Lines[0].Amount != -480_000 || after[0].ErrorText != "" {
		t.Errorf("dòng điều chỉnh toàn bộ: %+v, lỗi %q", after[0].Lines, after[0].ErrorText)
	}
	same(t, "hãng hoàn cả đơn", origin, e.sale(o))
}

// Ô giao một phần mà hóa đơn đã phát hành đủ cả đơn (phiếu phần không nhận ghi sau khi phát hành): kho nhận phần hoàn →
// giảm đúng 1 chiếc dòng đầu, 240.000đ.
func (e *adjEnv) issuedPartialDelivery() {
	t := e.t
	t.Helper()
	o := e.place()
	shipment := e.markDeliveredPartial(o)
	e.delivered(o)
	origin := e.issueSale(o, 660_000) // hóa đơn đủ cả đơn
	e.partialBack(o, e.partialSlip(o, shipment))
	adj := e.adjusts(o)
	if len(adj) != 1 {
		t.Fatalf("giao một phần: %d hóa đơn điều chỉnh, muốn 1", len(adj))
	}
	wantAdjust(t, "giao một phần", adj[0], origin, o.Code+"-DC1", invoice.StatusDraft, -240_000)
	same(t, "giao một phần", origin, e.sale(o))
}

// Ô khách trả hàng: giảm đúng tiền hàng của phiếu, dòng mang số lượng trả và số dòng của hóa đơn gốc.
func (e *adjEnv) issuedCustomerReturn() {
	t := e.t
	t.Helper()
	o, _, origin := e.issuedOrder()
	r := e.giveBack(o, 0, 1)
	adj := e.adjusts(o)
	if len(adj) != 1 || len(r.Items) != 1 {
		t.Fatalf("khách trả: %d hóa đơn điều chỉnh, muốn 1", len(adj))
	}
	wantAdjust(t, "khách trả", adj[0], origin, o.Code+"-DC1", invoice.StatusDraft, -r.Items[0].RefundAmount)
	l := adj[0].Lines
	if len(l) != 1 || l[0].LineNo != 1 || l[0].Qty != 1 || l[0].Amount != -240_000 || l[0].Name != origin.Lines[0].Name ||
		l[0].VariantID == nil || *l[0].VariantID != e.v1 {
		t.Errorf("dòng điều chỉnh của phiếu trả: %+v", l)
	}
	same(t, "khách trả", origin, e.sale(o))
}

// Cột "Hóa đơn gốc còn nháp": đơn lùi Thành công và hãng hoàn → xóa nháp; khách trả, giao một phần → dựng lại nháp theo
// phần khách còn giữ; không ô nào lập hóa đơn điều chỉnh.
func (e *adjEnv) draftCells() {
	t := e.t
	t.Helper()
	o := e.place()
	shipment := e.ship(o)
	e.reverse(o, shipment)
	if all := e.of(o); len(all) != 0 {
		t.Errorf("đơn lùi Thành công: nháp chưa bị xóa, còn %d hóa đơn", len(all))
	}
	e.carrierBack(o, shipment)
	if all := e.of(o); len(all) != 0 {
		t.Errorf("hãng hoàn cả đơn: còn %d hóa đơn", len(all))
	}

	o = e.place()
	e.ship(o)
	e.giveBack(o, 0, 1)
	if all := e.of(o); len(all) != 1 || all[0].Status != invoice.StatusDraft || all[0].Total != 420_000 || lineTotal(all[0]) != 420_000 ||
		all[0].Lines[0].Qty != 1 || !hasEvent(e.get(all[0].ID), invoice.EventRebuilt) {
		t.Errorf("khách trả 1 chiếc khi còn nháp: %d hóa đơn, %+v", len(all), all[0].AuditFields())
	}

	o = e.place()
	e.deliverPartial(o)
	e.delivered(o)
	e.partialBack(o, e.slipOf(o))
	if all := e.of(o); len(all) != 1 || all[0].Status != invoice.StatusDraft || all[0].Total != 420_000 {
		t.Errorf("giao một phần khi còn nháp: %d hóa đơn, %+v", len(all), all[0].AuditFields())
	}
}

// Cột "Chưa có hóa đơn": không sự kiện nào lập hóa đơn.
func (e *adjEnv) noInvoiceCells() {
	t := e.t
	t.Helper()
	o := e.place()
	shipment := e.ship(o)
	e.giveBack(o, 0, 1)
	e.reverse(o, shipment)
	e.carrierBack(o, shipment)
	o2 := e.place()
	e.deliverPartial(o2)
	e.delivered(o2)
	if n := len(e.list(invoice.Filter{})); n != 0 {
		t.Errorf("shop không có hóa đơn nào mà sự kiện hoàn, trả lập ra %d hóa đơn", n)
	}
}

// Trả hai lần trên một đơn ra -DC1, -DC2; trả nốt phần còn lại ra -DC3 và tổng ba hóa đơn điều chỉnh bằng đúng hóa đơn
// gốc; sự kiện của cả ba phiếu tới lại không lập thêm. Hóa đơn điều chỉnh phát hành qua đúng lệnh của hóa đơn bán: hãng
// nhận chứng từ loại adjust dẫn mã tham chiếu gốc, mỗi lần đều hỏi trước khi gửi.
func TestAdjust_TwoReturnsDC1DC2(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	o, _, origin := e.issuedOrder()
	r1 := e.giveBack(o, 0, 1)
	r2 := e.giveBack(o, 1, 1)
	adj := e.adjusts(o)
	if len(adj) != 2 {
		t.Fatalf("%d hóa đơn điều chỉnh, muốn 2", len(adj))
	}
	wantAdjust(t, "phiếu một", adj[0], origin, o.Code+"-DC1", invoice.StatusDraft, -240_000)
	wantAdjust(t, "phiếu hai", adj[1], origin, o.Code+"-DC2", invoice.StatusDraft, -180_000)
	r3 := e.giveBack(o, 0, 1)
	for _, r := range []order.Return{r1, r2, r3, r1} {
		if err := e.returned(o, r); err != nil {
			t.Fatal(err)
		}
	}
	adj = e.adjusts(o)
	if len(adj) != 3 || adj[0].Total+adj[1].Total+adj[2].Total != -origin.Total {
		t.Fatalf("sau ba phiếu: %d hóa đơn điều chỉnh, tổng phải bằng hóa đơn gốc %d", len(adj), origin.Total)
	}
	wantAdjust(t, "phiếu ba", adj[2], origin, o.Code+"-DC3", invoice.StatusDraft, -240_000)

	asked := e.hook.asked()
	e.issue(1, adj[0].ID)
	e.drain()
	got := e.get(adj[0].ID)
	docs := e.hook.docs()
	if got.Status != invoice.StatusIssued || got.Number == "" || got.Action != "adjust" || e.hook.asked() <= asked {
		t.Fatalf("phát hành hóa đơn điều chỉnh: %+v, số %q, hỏi hãng %d lần", got.AuditFields(), got.Number, e.hook.asked()-asked)
	}
	if d := docs[len(docs)-1]; d.Kind != invoice.KindAdjust || d.Ref != o.Code+"-DC1" || d.OriginRef != o.Code || d.Total != -240_000 ||
		len(d.Lines) != 1 || d.Lines[0].Amount != -240_000 || d.Lines[0].Qty != 1 {
		t.Errorf("chứng từ điều chỉnh gửi hãng: %+v", d.LogValue())
	}
	e.noBuyerInJobs()
	same(t, "sau khi phát hành điều chỉnh", origin, e.sale(o))
}

// Hai phiếu trả về cùng lúc, mỗi sự kiện tới hai lần song song: đúng hai hóa đơn điều chỉnh, số DC không trùng, không
// lỗi khóa trùng, tổng không vượt hóa đơn gốc.
func TestAdjust_ParallelReturns(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	o, _, origin := e.issuedOrder()
	rs := []order.Return{e.takeBack(o, 0, 2), e.takeBack(o, 1, 1)}
	var wg sync.WaitGroup
	errs := make([]error, 6)
	for i := range errs {
		wg.Go(func() { errs[i] = e.returned(o, rs[i%2]) })
	}
	wg.Wait()
	if err := errors.Join(errs...); err != nil {
		t.Fatalf("sự kiện song song: %v", err)
	}
	adj := e.adjusts(o)
	if len(adj) != 2 || adj[0].Ref == adj[1].Ref || adj[0].Total+adj[1].Total != -origin.Total {
		t.Fatalf("%d hóa đơn điều chỉnh; tổng phải đúng bằng hóa đơn gốc %d", len(adj), origin.Total)
	}
	refs := []string{adj[0].Ref, adj[1].Ref}
	if !slices.Equal(refs, []string{o.Code + "-DC1", o.Code + "-DC2"}) {
		t.Errorf("mã tham chiếu: %v", refs)
	}
	same(t, "hai phiếu cùng lúc", origin, e.sale(o))
}

// Hóa đơn gốc đã phát hành nhưng chưa có mã cơ quan thuế: hóa đơn điều chỉnh ở Cần xử lý, lý do noTaxCode, chưa phát hành
// được, Tạo lại vẫn giữ lý do. Hãng cấp mã cho hóa đơn gốc thì hóa đơn điều chỉnh sang nháp.
func TestAdjust_NoTaxCodeGoesTodo(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	e.mode(fake.ModeNoTaxCode)
	o, _, origin := e.issuedOrder()
	if origin.TaxAuthCode != "" {
		t.Fatalf("hóa đơn gốc đã có mã cơ quan thuế: %q", origin.TaxAuthCode)
	}
	e.giveBack(o, 0, 1)
	adj := e.adjusts(o)
	if len(adj) != 1 || adj[0].Status != invoice.StatusTodo || adj[0].Reason != invoice.ReasonNoTaxCode || adj[0].Total != -240_000 {
		t.Fatalf("điều chỉnh khi gốc chưa có mã: %d hóa đơn", len(adj))
	}
	blocked := []invoice.BulkSkip{{Ref: adj[0].Ref, Code: invoice.SkipBlocked}}
	if res := e.issue(0, adj[0].ID); !slices.Equal(res.Skipped, blocked) {
		t.Errorf("phát hành hóa đơn điều chỉnh chờ mã: %+v", res)
	}
	if res := e.rebuild(adj[0].ID); res.Done != 1 {
		t.Fatalf("tạo lại khi gốc chưa có mã: %+v", res)
	}
	if got := e.get(adj[0].ID); got.Status != invoice.StatusTodo || got.Reason != invoice.ReasonNoTaxCode || got.Total != -240_000 {
		t.Errorf("sau Tạo lại khi gốc chưa có mã: %+v", got.AuditFields())
	}
	e.mode(fake.ModeOK)
	e.refresh(origin.ID)
	e.drain()
	if e.sale(o).TaxAuthCode == "" {
		t.Fatal("hóa đơn gốc chưa nhận mã cơ quan thuế sau Cập nhật thông tin")
	}
	if got := e.get(adj[0].ID); got.Status != invoice.StatusDraft || got.Reason != "" || got.ErrorText != "" || got.Total != -240_000 {
		t.Errorf("gốc có mã rồi: %+v, lỗi %q", got.AuditFields(), got.ErrorText)
	}
	if res := e.rebuild(adj[0].ID); res.Done != 1 || e.get(adj[0].ID).Status != invoice.StatusDraft {
		t.Errorf("tạo lại khi gốc đã có mã: %+v", res)
	}
}

// Đơn chưa từng Thành công bị hãng hoàn (carrier_return): không có hóa đơn gốc nên không lập hóa đơn điều chỉnh nào, kể
// cả khi sự kiện tới nhiều lần.
func TestOnReturned_NoOriginal(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	o := e.place()
	shipment := e.attach(o)
	e.step(o, shipment, order.StepPickedUp)
	r := e.carrierBack(o, shipment)
	if err := e.returned(o, r); err != nil {
		t.Fatal(err)
	}
	if n := len(e.list(invoice.Filter{})); n != 0 {
		t.Fatalf("đơn chưa từng Thành công bị hoàn mà có %d hóa đơn", n)
	}
	if n := e.jobs(invoice.IssueKindName, ""); n != 0 {
		t.Errorf("có %d lệnh phát hành", n)
	}
}

// Đơn Thành công bị lùi về Đã xác nhận sau khi hóa đơn đã phát hành: hóa đơn gốc giữ nguyên, có một hóa đơn điều chỉnh ở
// Cần xử lý kèm câu "Đơn đã lùi trạng thái sau khi phát hành", sự kiện tới lần hai không lập thêm, chưa phát hành được.
// Đơn giao lại thì hóa đơn điều chỉnh đó bị xóa.
func TestOnReversed_IssuedGoesTodo(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	o, shipment, origin := e.issuedOrder()
	e.reverse(o, shipment)
	e.mustFeed(order.TopicOrderDeliveryReversed, order.Changed{OrderID: o.ID, SellerID: e.shop.Seller})
	adj := e.adjusts(o)
	if len(adj) != 1 {
		t.Fatalf("%d hóa đơn điều chỉnh, muốn 1", len(adj))
	}
	wantAdjust(t, "lùi Thành công", adj[0], origin, o.Code+"-DC1", invoice.StatusTodo, -origin.Total)
	if adj[0].Reason != "" || !strings.Contains(adj[0].ErrorText, "Đơn đã lùi trạng thái sau khi phát hành") {
		t.Errorf("lý do %q, lỗi %q", adj[0].Reason, adj[0].ErrorText)
	}
	same(t, "lùi Thành công", origin, e.sale(o))
	if res := e.issue(0, adj[0].ID); len(res.Skipped) != 1 || res.Skipped[0].Code != invoice.SkipBlocked {
		t.Errorf("phát hành hóa đơn điều chỉnh của đơn lùi: %+v", res)
	}
	if res := e.rebuild(adj[0].ID); res.Done != 1 || e.get(adj[0].ID).Status != invoice.StatusTodo {
		t.Errorf("tạo lại khi đơn còn lùi: %+v", res)
	}
	// Đường ghi thật chưa giao lại được đơn đã đảo (sổ tồn chặn): đặt thẳng trạng thái rồi giao sự kiện.
	e.staff.ExecSQL(t, e.tenant, `UPDATE ord.orders SET status = 'delivered' WHERE id = $1`, o.ID)
	e.delivered(o)
	if all := e.of(o); len(all) != 1 || all[0].ID != origin.ID {
		t.Errorf("đơn giao lại: còn %d hóa đơn, muốn chỉ hóa đơn gốc", len(all))
	}
	same(t, "đơn giao lại", origin, e.sale(o))
}

// Phiếu trả về lúc hóa đơn gốc còn Đang phát hành (hãng chưa trả lời): hóa đơn điều chỉnh vẫn được lập, nằm ở Cần xử lý
// chờ kết quả. Tra lại thấy hãng đã phát hành → hóa đơn điều chỉnh tự sang nháp.
func TestAdjust_OriginIssuingThenIssued(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	o := e.place()
	e.ship(o)
	e.mode(fake.ModeTimeoutAfterSend)
	origin := e.sale(o)
	e.issue(1, origin.ID)
	e.drain()
	if got := e.sale(o); got.Status != invoice.StatusIssuing {
		t.Fatalf("hóa đơn gốc: %+v, muốn còn Đang phát hành", got.AuditFields())
	}
	e.giveBack(o, 0, 1)
	adj := e.adjusts(o)
	if len(adj) != 1 || adj[0].Status != invoice.StatusTodo || adj[0].Reason != "" || adj[0].Total != -240_000 || adj[0].ErrorText == "" {
		t.Fatalf("phiếu trả lúc gốc đang phát hành: %d hóa đơn điều chỉnh", len(adj))
	}
	if got := e.sale(o); got.Status != invoice.StatusIssuing || got.Total != 660_000 {
		t.Errorf("hóa đơn gốc đang phát hành bị đổi: %+v", got.AuditFields())
	}
	e.mode(fake.ModeOK)
	e.resolve()
	if got := e.sale(o); got.Status != invoice.StatusIssued {
		t.Fatalf("hóa đơn gốc sau tra lại: %+v", got.AuditFields())
	}
	if got := e.get(adj[0].ID); got.Status != invoice.StatusDraft || got.ErrorText != "" || got.Total != -240_000 {
		t.Errorf("hóa đơn điều chỉnh sau khi gốc phát hành: %+v, lỗi %q", got.AuditFields(), got.ErrorText)
	}
}

// Phiếu trả về lúc hóa đơn gốc còn Đang phát hành, rồi hãng xác nhận chưa nhận: hóa đơn gốc không về nháp mà về Cần xử
// lý (không phát hành lại được nội dung cũ); Tạo lại dựng theo phần khách còn giữ và xóa hóa đơn điều chỉnh chờ.
func TestAdjust_OriginIssuingThenBack(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	o := e.place()
	e.ship(o)
	e.hook.setLose(true)
	origin := e.sale(o)
	e.issue(1, origin.ID)
	e.drain()
	e.giveBack(o, 0, 1)
	if n := len(e.adjusts(o)); n != 1 {
		t.Fatalf("%d hóa đơn điều chỉnh chờ, muốn 1", n)
	}
	e.resolve() // hãng trả lời chưa có: lệnh dead, hóa đơn gốc lẽ ra về nháp
	got := e.sale(o)
	if got.Status != invoice.StatusTodo || got.ErrorText == "" || got.Total != 660_000 {
		t.Fatalf("hóa đơn gốc sau khi hãng báo chưa có: %+v, lỗi %q", got.AuditFields(), got.ErrorText)
	}
	if res := e.issue(0, got.ID); len(res.Skipped) != 1 || res.Skipped[0].Code != invoice.SkipBlocked {
		t.Errorf("phát hành lại nội dung cũ: %+v", res)
	}
	if res := e.rebuild(got.ID); res.Done != 1 {
		t.Fatalf("tạo lại hóa đơn gốc: %+v", res)
	}
	all := e.of(o)
	if len(all) != 1 || all[0].Status != invoice.StatusDraft || all[0].Total != 420_000 || lineTotal(all[0]) != 420_000 {
		t.Errorf("sau Tạo lại: %d hóa đơn, %+v", len(all), all[0].AuditFields())
	}
}

// Shop bật tự phát hành: hóa đơn điều chỉnh vừa lập là nháp thì được xếp lệnh phát hành ngay, đi qua lệnh như hóa đơn bán.
func TestAdjust_AutoIssue(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	e.settings(func(s *invoice.Settings) { s.Apply = invoice.ApplyIssue })
	o := e.place()
	e.ship(o)
	e.drain()
	origin := e.sale(o)
	if origin.Status != invoice.StatusIssued {
		t.Fatalf("hóa đơn bán tự phát hành: %+v", origin.AuditFields())
	}
	e.giveBack(o, 1, 1)
	adj := e.adjusts(o)
	if len(adj) != 1 || adj[0].Status != invoice.StatusIssuing {
		t.Fatalf("hóa đơn điều chỉnh vừa lập: %d hóa đơn", len(adj))
	}
	e.drain()
	if got := e.get(adj[0].ID); got.Status != invoice.StatusIssued || got.Total != -180_000 || got.Number == origin.Number {
		t.Errorf("hóa đơn điều chỉnh sau lệnh: %+v, số %q", got.AuditFields(), got.Number)
	}
}

// Đơn giao một phần (hóa đơn bán 420.000đ đã phát hành) rồi khách trả tiếp chiếc v1 đã nhận: điều chỉnh đúng tiền hoàn
// của phiếu, dòng đầu của hóa đơn gốc hết tiền; trả nốt dòng hai thì tổng điều chỉnh bằng đúng hóa đơn gốc.
func TestAdjust_PartialThenReturn(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	o := e.place()
	e.deliverPartial(o)
	e.delivered(o)
	origin := e.issueSale(o, 420_000)
	e.partialBack(o, e.slipOf(o)) // phần không nhận đã trừ lúc dựng hóa đơn: kho nhận lại không sinh điều chỉnh
	if n := len(e.adjusts(o)); n != 0 {
		t.Fatalf("kho nhận phần không giao của hóa đơn đã trừ phần đó: %d hóa đơn điều chỉnh", n)
	}
	r := e.giveBack(o, 0, 1)
	adj := e.adjusts(o)
	if len(adj) != 1 || r.Items[0].RefundAmount != 240_000 {
		t.Fatalf("%d hóa đơn điều chỉnh, tiền hoàn dòng %d", len(adj), r.Items[0].RefundAmount)
	}
	wantAdjust(t, "trả chiếc đã nhận", adj[0], origin, o.Code+"-DC1", invoice.StatusDraft, -240_000)
	e.giveBack(o, 1, 1)
	adj = e.adjusts(o)
	if len(adj) != 2 || adj[0].Total+adj[1].Total != -origin.Total {
		t.Fatalf("trả hết phần đã nhận: %d hóa đơn điều chỉnh, tổng phải bằng %d", len(adj), origin.Total)
	}
}

// Tạo tay hóa đơn cho đơn đã nhận hàng khách trả: hóa đơn chỉ gồm phần khách còn giữ; sự kiện của phiếu đó tới muộn
// (sau khi hóa đơn đã phát hành) không lập hóa đơn điều chỉnh vì phiếu đã được tính.
func TestCreate_AfterReturnExcludesReturned(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	e.settings(func(s *invoice.Settings) { s.Apply = invoice.ApplyManual })
	o := e.place()
	e.ship(o)
	r := e.takeBack(o, 0, 1)
	id, created, err := e.create(o.ID)
	if err != nil || !created {
		t.Fatalf("tạo tay: created %v, err %v", created, err)
	}
	if got := e.get(id); got.Status != invoice.StatusDraft || got.Total != 420_000 || lineTotal(got) != 420_000 || got.Lines[0].Qty != 1 {
		t.Fatalf("hóa đơn tạo sau khi khách trả: %+v", got.AuditFields())
	}
	e.issue(1, id)
	e.drain()
	if err := e.returned(o, r); err != nil {
		t.Fatal(err)
	}
	if n := len(e.adjusts(o)); n != 0 {
		t.Errorf("phiếu đã tính vào hóa đơn mà vẫn lập %d hóa đơn điều chỉnh", n)
	}
}

// Hóa đơn điều chỉnh không xóa riêng được (không đường nào lập lại nó): Xóa bỏ qua, hóa đơn còn nguyên. Tạo lại dựng
// lại đúng nội dung; hóa đơn gốc đã gửi hãng trong cùng lô thì bỏ qua.
func TestAdjust_DeleteAndRebuild(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	o, _, origin := e.issuedOrder()
	e.giveBack(o, 0, 1)
	first := e.adjusts(o)[0]
	if res := e.rebuild(first.ID, origin.ID); res.Done != 1 || len(res.Skipped) != 1 || res.Skipped[0].Code != invoice.SkipIssuedLocked {
		t.Fatalf("tạo lại điều chỉnh cùng hóa đơn gốc: %+v", res)
	}
	kept := []invoice.BulkSkip{{Ref: first.Ref, Code: invoice.SkipNotDraft}}
	if res := e.remove(first.ID); res.Done != 0 || !slices.Equal(res.Skipped, kept) {
		t.Fatalf("xóa riêng hóa đơn điều chỉnh nháp: %+v", res)
	}
	after := e.adjusts(o)
	if len(after) != 1 || after[0].ID != first.ID {
		t.Fatalf("sau khi bấm Xóa: %d hóa đơn điều chỉnh, muốn còn nguyên", len(after))
	}
	wantAdjust(t, "sau Tạo lại và Xóa", after[0], origin, o.Code+"-DC1", invoice.StatusDraft, -240_000)
	same(t, "sau Tạo lại và Xóa", origin, e.sale(o))
}

// blockedSale: hóa đơn gốc còn Đang phát hành thì đơn bị lùi Thành công, kiện hoàn về kho, rồi hãng báo chưa nhận hóa
// đơn. Hóa đơn bán về Cần xử lý kèm câu "Bấm Tạo lại", còn một hóa đơn điều chỉnh chờ; trả đơn và hai hóa đơn đó.
func (e *adjEnv) blockedSale() (o order.Order, sale, adj invoice.Invoice) {
	t := e.t
	t.Helper()
	o = e.place()
	shipment := e.ship(o)
	e.hook.setLose(true)
	e.issue(1, e.sale(o).ID)
	e.drain()
	e.reverse(o, shipment)
	e.carrierBack(o, shipment)
	pending := e.adjusts(o)
	if len(pending) != 1 || pending[0].Status != invoice.StatusTodo || pending[0].Total != -660_000 {
		t.Fatalf("kiện hoàn về lúc gốc đang phát hành: %d hóa đơn điều chỉnh", len(pending))
	}
	e.resolve() // hãng trả lời chưa có
	sale = e.sale(o)
	if sale.Status != invoice.StatusTodo || !strings.Contains(sale.ErrorText, "Tạo lại") {
		t.Fatalf("hóa đơn bán sau khi hãng báo chưa có: %+v, lỗi %q", sale.AuditFields(), sale.ErrorText)
	}
	return o, sale, pending[0]
}

// Tạo lại hóa đơn bán Cần xử lý của đơn đã hoàn (không còn gì để xuất). Người không có quyền xóa hóa đơn nháp: giữ
// nguyên cả hóa đơn bán và điều chỉnh chờ, bỏ qua với invoice_order_not_delivered. Người có quyền xóa: xóa hóa đơn bán
// cùng điều chỉnh chờ, kết quả ghi Deleted để lớp HTTP ghi audit xóa.
func TestRebuild_ReturnedOrderDropsBlockedSale(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	o, sale, _ := e.blockedSale()
	kept := []invoice.BulkSkip{{Ref: sale.Ref, Code: invoice.SkipOrderNotDelivered}}
	if res := e.rebuild(sale.ID); res.Done != 0 || res.Deleted != 0 || !slices.Equal(res.Skipped, kept) {
		t.Fatalf("tạo lại không có quyền xóa: %+v", res)
	}
	if all := e.of(o); len(all) != 2 || all[0].Version != sale.Version || all[0].Status != invoice.StatusTodo {
		t.Fatalf("không có quyền xóa mà hóa đơn bị đổi: còn %d hóa đơn", len(all))
	}
	var res invoice.BulkResult
	e.app(func(tx pgx.Tx) (err error) {
		res, err = invoice.Rebuild(t.Context(), tx, e.tenant, e.shop.Seller, []uuid.UUID{sale.ID}, e.actor.UserID, true)
		return err //nolint:wrapcheck // test
	})
	if res.Done != 1 || res.Deleted != 1 || len(res.Skipped) != 0 {
		t.Fatalf("tạo lại có quyền xóa: %+v", res)
	}
	if all := e.of(o); len(all) != 0 {
		t.Errorf("đơn đã hoàn còn %d hóa đơn sau Tạo lại", len(all))
	}
}

// Xóa hóa đơn bán Cần xử lý cùng hóa đơn điều chỉnh chờ của nó trong một lô: cả hai bị xóa, tính là đã làm, hóa đơn điều
// chỉnh không nằm ở danh sách bỏ qua.
func TestDelete_SaleWithAdjustInLot(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	o, sale, adj := e.blockedSale()
	if res := e.remove(adj.ID, sale.ID); res.Done != 2 || len(res.Skipped) != 0 {
		t.Fatalf("xóa hóa đơn bán cùng điều chỉnh chờ: %+v", res)
	}
	if all := e.of(o); len(all) != 0 {
		t.Errorf("sau khi xóa còn %d hóa đơn", len(all))
	}
}

// Shop khác không đọc, không dựng lại, không xóa được hóa đơn điều chỉnh; sự kiện phiếu trả của shop A giao nhầm sang
// shop B không lập gì.
func TestAdjust_TenantIsolation(t *testing.T) {
	t.Parallel()
	e := newAdjEnv(t)
	o, _, _ := e.issuedOrder()
	r := e.giveBack(o, 0, 1)
	adj := e.adjusts(o)[0]
	err := tenancy.WithTenant(t.Context(), e.staff.App, e.b, func(tx pgx.Tx) error {
		if err := otherShopReads(t, tx, e.draftEnv, adj.ID, o.ID); err != nil {
			return err
		}
		missing := []invoice.BulkSkip{{Code: invoice.SkipNotFound}}
		if res, err := invoice.Rebuild(t.Context(), tx, e.b, e.shop.Seller, []uuid.UUID{adj.ID}, e.actor.UserID, true); err != nil || !slices.Equal(res.Skipped, missing) {
			t.Errorf("shop khác tạo lại hóa đơn điều chỉnh: %+v (%v)", res, err)
		}
		if res, err := invoice.Delete(t.Context(), tx, []uuid.UUID{adj.ID}); err != nil || !slices.Equal(res.Skipped, missing) {
			t.Errorf("shop khác xóa hóa đơn điều chỉnh: %+v (%v)", res, err)
		}
		raw, err := json.Marshal(order.ReturnReceived{
			Changed: order.Changed{OrderID: o.ID, SellerID: e.shop.Seller}, ReturnID: r.ID, Kind: r.Kind,
		})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		ev := events.StoredEvent{ID: uuid.New(), TenantID: e.b, Topic: order.TopicOrderPartiallyReturned, Payload: raw}
		return e.consumer.Handle(t.Context(), ev, tx)
	})
	if err != nil {
		t.Fatal(err)
	}
	if n := e.staff.CountIn(t, e.b, `SELECT count(*) FROM invoice.invoices`); n != 0 {
		t.Errorf("shop khác có %d hóa đơn", n)
	}
	if got := e.adjusts(o); len(got) != 1 || got[0].Version != adj.Version || got[0].Total != adj.Total {
		t.Errorf("hóa đơn điều chỉnh của shop bị đổi: %d hóa đơn", len(got))
	}
}
