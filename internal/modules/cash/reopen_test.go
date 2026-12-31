package cash_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Phần tiền của mở lại đơn đã hủy (ADR-51). D2: tổng 630.000, cọc 200.000.

// fullAddress bổ sung tỉnh, xã cho đơn mẫu: shop.Order tạo đơn thiếu hai mã này, mở lại đơn thì phải có.
func (e *payEnv) fullAddress(id uuid.UUID) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.tenant, `UPDATE ord.orders SET ship_address = ship_address || '{"provinceCode":"79","wardCode":"26734"}',
		address_complete = true WHERE id = $1`, id)
}

// reopen bổ sung địa chỉ (fullAddress) rồi mở lại đơn id.
func (e *payEnv) reopen(id uuid.UUID) order.Order {
	e.t.Helper()
	e.fullAddress(id)
	var o order.Order
	if err := e.app(func(tx pgx.Tx) (err error) {
		cur, err := order.Get(e.t.Context(), tx, e.seller, id)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		o, err = e.svc.ReopenOrder(e.t.Context(), tx, e.seller, id, order.ReopenInput{Version: cur.Version}, e.orderActor())
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("mở lại đơn: %v", err)
	}
	return o
}

// recancel hủy đơn id và giao order.cancelled; trả nghĩa vụ duy nhất của đơn.
func (e *payEnv) recancel(id uuid.UUID) cash.RefundObligation {
	e.t.Helper()
	e.cancel(id)
	e.mustDeliver(e.orderEvent(id, "order.cancelled"))
	return e.oneObligation(id)
}

func (e *payEnv) oneObligation(id uuid.UUID) cash.RefundObligation {
	e.t.Helper()
	obs := e.obligations(id)
	if len(obs) != 1 {
		e.t.Fatalf("%d nghĩa vụ, muốn 1", len(obs))
	}
	return obs[0]
}

func (e *payEnv) wantMoney(label string, id uuid.UUID, status string, prepaid, cod int64) {
	e.t.Helper()
	if m := e.money(id); m.paymentStatus != status || m.prepaid != prepaid || m.cod != cod {
		e.t.Errorf("%s: %s đã thu %d COD %d, mong %s %d %d", label, m.paymentStatus, m.prepaid, m.cod, status, prepaid, cod)
	}
}

func (e *payEnv) wantObligation(label string, ob cash.RefundObligation, status string, amount, paid int64) {
	e.t.Helper()
	if ob.Status != status || ob.Amount != amount || ob.PaidAmount != paid {
		e.t.Errorf("%s: nghĩa vụ %s %d đã chi %d, mong %s %d %d", label, ob.Status, ob.Amount, ob.PaidAmount, status, amount, paid)
	}
}

// Chưa chi hoàn: mở lại thì khoản hoàn đóng, cọc 200.000 tính lại vào đơn. Sự kiện hủy cũ giao lại không mở khoản nào.
// Hủy lần nữa: đúng một khoản 200.000 mở lại; giao lại vẫn vậy.
func TestReopen_RefundOpen(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, _ := e.cancelledD2()
	old := e.orderEvent(o.ID, "order.cancelled")
	e.reopen(o.ID)
	e.wantMoney("mở lại", o.ID, order.PaymentPartial, 200000, 430000)
	ob := e.oneObligation(o.ID)
	e.wantObligation("mở lại", ob, cash.RefundWaived, 200000, 0)
	if ob.WaiveReason != "order_reopened" {
		t.Errorf("lý do đóng %q", ob.WaiveReason)
	}
	e.mustDeliver(old)
	e.wantObligation("sự kiện cũ giao lại", e.oneObligation(o.ID), cash.RefundWaived, 200000, 0)
	e.wantObligation("hủy lần hai", e.recancel(o.ID), cash.RefundOpen, 200000, 0)
	e.mustDeliver(old)
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	ob = e.oneObligation(o.ID)
	e.wantObligation("giao lại", ob, cash.RefundOpen, 200000, 0)
	if _, err := e.pay(ob.ID, 200000); err != nil {
		t.Fatal(err)
	}
	e.wantMoney("chi hết", o.ID, order.PaymentRefunded, 0, 630000)
}

// Đã chi hoàn đủ: mở lại thì đơn coi như chưa thu, COD về tổng đơn. Thu thêm 100.000 rồi hủy: phải hoàn đúng 100.000 mới.
func TestReopen_RefundPaid(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, ob := e.cancelledD2()
	if _, err := e.pay(ob.ID, 200000); err != nil {
		t.Fatal(err)
	}
	e.reopen(o.ID)
	e.wantMoney("mở lại", o.ID, order.PaymentUnpaid, 0, 630000)
	e.wantObligation("mở lại", e.oneObligation(o.ID), cash.RefundPaid, 200000, 200000)
	e.mustRecord(o.ID, cash.MethodDeposit, 100000)
	ob = e.recancel(o.ID)
	e.wantObligation("hủy lần hai", ob, cash.RefundOpen, 300000, 200000)
	if _, err := e.pay(ob.ID, 100000); err != nil {
		t.Fatal(err)
	}
	e.wantMoney("chi hết", o.ID, order.PaymentRefunded, 0, 630000)
	if n := e.paymentsTotal(o.ID); n != 0 {
		t.Errorf("tổng phiếu %d, mong 0", n)
	}
}

// Chi hoàn dở 150.000 trên 200.000: mở lại còn 50.000 là tiền đã thu; hủy lần nữa chỉ còn phải hoàn 50.000.
func TestReopen_RefundPartlyPaid(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, ob := e.cancelledD2()
	if _, err := e.pay(ob.ID, 150000); err != nil {
		t.Fatal(err)
	}
	e.reopen(o.ID)
	e.wantMoney("mở lại", o.ID, order.PaymentPartial, 50000, 580000)
	if p := e.prepaid(o.ID); p != (cash.Prepaid{Deposit: 50000}) {
		t.Errorf("tiền trả trước còn %+v, mong cọc 50.000", p)
	}
	e.wantObligation("hủy lần hai", e.recancel(o.ID), cash.RefundOpen, 200000, 150000)
}

// Shop đã chọn không hoàn (miễn): tiền vẫn là tiền của đơn khi mở lại; miễn sau lần hủy thứ hai không bị giao lại mở ra.
func TestReopen_RefundWaived(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, ob := e.cancelledD2()
	if _, err := e.waive(ob.ID, "khách cho shop"); err != nil {
		t.Fatal(err)
	}
	e.reopen(o.ID)
	e.wantMoney("mở lại", o.ID, order.PaymentPartial, 200000, 430000)
	ob = e.recancel(o.ID)
	e.wantObligation("hủy lần hai", ob, cash.RefundOpen, 200000, 0)
	if _, err := e.waive(ob.ID, "khách cho shop"); err != nil {
		t.Fatal(err)
	}
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	e.wantObligation("giao lại sau khi miễn", e.oneObligation(o.ID), cash.RefundWaived, 200000, 0)
}

// Sự kiện hủy tới sau khi đơn đã mở lại: không mở khoản hoàn nào.
func TestReopen_LateCancelEvent(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o := e.orderD2()
	e.mustRecord(o.ID, cash.MethodDeposit, 200000)
	e.cancel(o.ID)
	late := e.orderEvent(o.ID, "order.cancelled")
	e.reopen(o.ID)
	e.mustDeliver(late)
	if n := len(e.obligations(o.ID)); n != 0 {
		t.Errorf("%d nghĩa vụ, mong 0", n)
	}
	e.wantMoney("mở lại", o.ID, order.PaymentPartial, 200000, 430000)
}
