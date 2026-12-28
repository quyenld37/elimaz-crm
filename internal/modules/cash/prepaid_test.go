package cash_test

import (
	"errors"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

func (e *payEnv) setPrepaid(id uuid.UUID, deposit, bank int64) (cash.PrepaidChange, error) {
	var c cash.PrepaidChange
	err := e.app(func(tx pgx.Tx) (err error) {
		c, err = e.svc.SetPrepaid(e.t.Context(), tx, e.tenant, id, cash.Prepaid{Deposit: deposit, BankTransfer: bank}, e.actor())
		return err //nolint:wrapcheck // test
	})
	return c, err
}

func (e *payEnv) mustSetPrepaid(id uuid.UUID, deposit, bank int64) {
	e.t.Helper()
	if _, err := e.setPrepaid(id, deposit, bank); err != nil {
		e.t.Fatalf("đặt cọc %d, chuyển khoản %d: %v", deposit, bank, err)
	}
}

func (e *payEnv) prepaid(id uuid.UUID) cash.Prepaid {
	e.t.Helper()
	var p cash.Prepaid
	if err := e.app(func(tx pgx.Tx) (err error) {
		p, err = e.svc.GetPrepaid(e.t.Context(), tx, id)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return p
}

func (e *payEnv) shipD2(id uuid.UUID) (cod int64, err error) {
	err = e.app(func(tx pgx.Tx) error {
		s, err := e.shop.Shipment(e.t.Context(), tx, e.seller, id, e.user)
		cod = s.CODAmount
		return err //nolint:wrapcheck // test
	})
	return cod, err
}

// Mỗi lần đặt là tổng mong muốn: sổ chỉ thêm phiếu chênh lệch, đơn theo đúng tổng; đặt lại đúng số đang có thì không ghi gì.
// payment.received chỉ phát cho phiếu dương.
func TestSetPrepaid(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o := e.orderD2()
	for _, c := range []struct {
		name          string
		deposit, bank int64
		rows, events  int64
	}{
		{"0 → chuyển khoản 200.000", 0, 200000, 1, 1},
		{"giảm còn 150.000", 0, 150000, 2, 1},
		{"không đổi", 0, 150000, 2, 1},
		{"chuyển sang cọc", 150000, 0, 4, 2},
		{"thêm chuyển khoản", 150000, 80000, 5, 3},
		{"về 0", 0, 0, 7, 3},
	} {
		before := e.money(o.ID)
		ch, err := e.setPrepaid(o.ID, c.deposit, c.bank)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		want, sum := cash.Prepaid{Deposit: c.deposit, BankTransfer: c.bank}, c.deposit+c.bank
		m := e.money(o.ID)
		if got := e.prepaid(o.ID); got != want || ch.After != want || m.prepaid != sum || m.cod != 630000-sum || e.paymentsTotal(o.ID) != sum {
			t.Errorf("%s: đang có %+v, đổi %+v, đơn %+v", c.name, got, ch, m)
		}
		if !ch.Changed() && m != before {
			t.Errorf("%s: không đổi tiền mà đơn đổi %+v → %+v", c.name, before, m)
		}
		if n := e.count("SELECT count(*) FROM cash.payments WHERE order_id = $1", o.ID); n != c.rows {
			t.Errorf("%s: %d phiếu, muốn %d", c.name, n, c.rows)
		}
		if n := e.count("SELECT count(*) FROM platform.domain_events WHERE topic = $1", cash.TopicPaymentReceived); n != c.events {
			t.Errorf("%s: %d sự kiện, muốn %d", c.name, n, c.events)
		}
	}
	if m := e.money(o.ID); m.paymentStatus != order.PaymentUnpaid {
		t.Errorf("về 0 mà đơn %s", m.paymentStatus)
	}
}

// Vượt tổng đơn (cộng cả tiền mặt đã ghi), số âm, đơn lạ, đơn đã hủy → từ chối, không thêm phiếu.
func TestSetPrepaid_Exceeds(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, cancelled := e.orderD2(), e.orderD2()
	e.mustRecord(o.ID, cash.MethodCash, 30000)
	e.cancel(cancelled.ID)
	for _, c := range []struct {
		name          string
		id            uuid.UUID
		deposit, bank int64
		want          error
	}{
		{"vượt một đồng", o.ID, 300000, 300001, cash.ErrPrepaidExceedsTotal},
		{"số âm", o.ID, -1, 0, cash.ErrInvalidInput},
		{"cộng lại tràn số", o.ID, 9007199254740991, 9007199254740991, cash.ErrInvalidInput},
		{"đơn lạ", uuid.New(), 1, 0, cash.ErrOrderNotFound},
		{"đơn đã hủy", cancelled.ID, 1, 0, cash.ErrPaymentNotAllowed},
	} {
		if _, err := e.setPrepaid(c.id, c.deposit, c.bank); !errors.Is(err, c.want) {
			t.Errorf("%s: %v; muốn %v", c.name, err, c.want)
		}
	}
	if n := e.paymentsTotal(o.ID); n != 30000 {
		t.Errorf("tổng phiếu %d sau các lần từ chối", n)
	}
}

// Trả đủ → thu hộ 0đ, vận đơn không thu tiền.
func TestSetPrepaid_FullyPaid(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o := e.orderD2()
	e.mustSetPrepaid(o.ID, 230000, 400000)
	if m := e.money(o.ID); m.cod != 0 || m.paymentStatus != order.PaymentPaid {
		t.Errorf("trả đủ: %+v", m)
	}
	if cod, err := e.shipD2(o.ID); err != nil || cod != 0 {
		t.Errorf("vận đơn thu %d, lỗi %v", cod, err)
	}
}

// Đơn đã gửi hãng: gửi lại đúng số cũ thì qua, đổi số thì ErrCODLockedByShipment.
func TestSetPrepaid_ShippedUnchangedOK(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o := e.orderD2()
	e.mustSetPrepaid(o.ID, 0, 200000)
	if _, err := e.shipD2(o.ID); err != nil {
		t.Fatal(err)
	}
	before := e.money(o.ID)
	if c, err := e.setPrepaid(o.ID, 0, 200000); err != nil || c.Changed() {
		t.Errorf("số cũ: %+v %v", c, err)
	}
	for _, bank := range []int64{0, 150000, 300000} {
		if _, err := e.setPrepaid(o.ID, 0, bank); !errors.Is(err, cash.ErrCODLockedByShipment) {
			t.Errorf("đổi thành %d: %v; muốn ErrCODLockedByShipment", bank, err)
		}
	}
	if m := e.money(o.ID); m != before {
		t.Errorf("đơn đổi %+v → %+v", before, m)
	}
}

// Sửa tiền chạy song song với gửi hãng: thu hộ của vận đơn luôn đúng bằng tổng đơn trừ tiền đã ghi.
func TestSetPrepaid_RaceWithShip(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	for i := range 8 {
		o := e.orderD2()
		e.mustSetPrepaid(o.ID, 0, 200000)
		var wg sync.WaitGroup
		var cod int64
		var shipErr, setErr error
		wg.Go(func() { cod, shipErr = e.shipD2(o.ID) })
		wg.Go(func() { _, setErr = e.setPrepaid(o.ID, 0, 150000) })
		wg.Wait()
		if shipErr != nil || setErr != nil && !errors.Is(setErr, cash.ErrCODLockedByShipment) {
			t.Fatalf("lần %d: gửi hãng %v, sửa tiền %v", i, shipErr, setErr)
		}
		if m, sum := e.money(o.ID), e.paymentsTotal(o.ID); cod != 630000-sum || m.cod != cod || m.prepaid != sum {
			t.Errorf("lần %d: vận đơn thu %d, phiếu %d, đơn %+v", i, cod, sum, m)
		}
	}
}

// Hủy đơn sau khi giảm chuyển khoản 200.000 → 150.000: khoản hoàn đúng 150.000.
func TestCancel_AfterPrepaidLowered(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o := e.orderD2()
	e.mustSetPrepaid(o.ID, 0, 200000)
	e.mustSetPrepaid(o.ID, 0, 150000)
	e.cancel(o.ID)
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	if obs := e.obligations(o.ID); len(obs) != 1 || obs[0].Amount != 150000 {
		t.Errorf("khoản hoàn: %+v", obs)
	}
}

// Tiền đã chi hoàn khi hủy đơn không còn là tiền trả trước của đơn.
func TestGetPrepaid_AfterRefund(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, ob := e.cancelledD2()
	if _, err := e.pay(ob.ID, 150000); err != nil {
		t.Fatal(err)
	}
	if p := e.prepaid(o.ID); p != (cash.Prepaid{Deposit: 50000}) {
		t.Errorf("hoàn 150.000 của 200.000 cọc, còn %+v", p)
	}
}

// Tenant khác không đọc, không ghi được tiền của đơn.
func TestSetPrepaid_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o := e.orderD2()
	b := e.staff.Tenant(t, "B")
	err := tenancy.WithTenant(t.Context(), e.staff.App, b, func(tx pgx.Tx) error {
		_, err := e.svc.SetPrepaid(t.Context(), tx, b, o.ID, cash.Prepaid{Deposit: 1000}, e.actor())
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, cash.ErrOrderNotFound) || e.paymentsTotal(o.ID) != 0 {
		t.Errorf("tenant B: %v, phiếu %d", err, e.paymentsTotal(o.ID))
	}
}

// Đơn hủy, đã hoàn hết, mở lại: tiền trả trước về 0, đặt lại 100.000 thì đơn ghi đúng 100.000.
func TestSetPrepaid_AfterReopen(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, ob := e.cancelledD2()
	if _, err := e.pay(ob.ID, 200000); err != nil {
		t.Fatal(err)
	}
	e.reopen(o.ID)
	if p := e.prepaid(o.ID); p != (cash.Prepaid{}) {
		t.Fatalf("mở lại đơn đã hoàn hết, còn %+v", p)
	}
	e.mustSetPrepaid(o.ID, 100000, 0)
	if m, p := e.money(o.ID), e.prepaid(o.ID); m.prepaid != 100000 || m.cod != 530000 || p.Deposit != 100000 {
		t.Errorf("đặt lại: đơn %+v, trả trước %+v", m, p)
	}
}

// Sau một lần chi hoàn, số vừa đặt đọc lại phải đúng y số đó, đặt lại lần hai không thêm phiếu.
func TestSetPrepaid_AfterRefund(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name   string
		method string
		want   cash.Prepaid
	}{
		{"hoàn tiền mặt, đặt chuyển khoản", cash.MethodCash, cash.Prepaid{BankTransfer: 100000}},
		{"hoàn cọc, đặt chuyển khoản", cash.MethodDeposit, cash.Prepaid{BankTransfer: 100000}},
		{"hoàn cọc, đặt cả hai", cash.MethodDeposit, cash.Prepaid{Deposit: 250000, BankTransfer: 50000}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			e := newPayEnv(t)
			o := e.orderD2()
			e.mustRecord(o.ID, c.method, 200000)
			e.cancel(o.ID)
			e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
			if _, err := e.pay(e.obligations(o.ID)[0].ID, 200000); err != nil {
				t.Fatal(err)
			}
			e.reopen(o.ID)
			for i := range 2 {
				ch, err := e.setPrepaid(o.ID, c.want.Deposit, c.want.BankTransfer)
				if err != nil {
					t.Fatal(err)
				}
				if ch.Changed() != (i == 0) || e.prepaid(o.ID) != c.want {
					t.Errorf("lần %d: đổi %+v, đọc lại %+v", i, ch, e.prepaid(o.ID))
				}
				if sum := c.want.Deposit + c.want.BankTransfer; e.money(o.ID).cod != 630000-sum {
					t.Errorf("lần %d: thu hộ %d", i, e.money(o.ID).cod)
				}
			}
		})
	}
}
