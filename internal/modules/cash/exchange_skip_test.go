package cash_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Task 614: nhân viên chọn "Gửi không cấn trừ" khi consumer cash_refunds chỉ chậm → dấu bỏ qua gắn vận đơn; consumer
// tới sau thấy vận đơn hiện hành có dấu thì xong êm (không dead, không cảnh báo); vận đơn không dấu vẫn báo động
// (TestExchangeCredit_ShippedBeforeConsumer).

// shipSkipping gửi hãng đơn id như createShipment với skipExchangeCredit: Ship (khóa đơn) rồi ghi dấu bỏ qua trong
// cùng transaction; trả dấu có ghi hay không và mã vận đơn.
func (e *payEnv) shipSkipping(id uuid.UUID) (bool, uuid.UUID, error) {
	var (
		rec  bool
		ship uuid.UUID
	)
	err := e.app(func(tx pgx.Tx) error {
		rec, ship = false, uuid.Nil // tx có thể chạy lại
		s, err := e.shop.Shipment(e.t.Context(), tx, e.seller, id, e.user)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		ship = s.ID
		rec, err = cash.RecordExchangeCreditSkip(e.t.Context(), tx, id, s.ID, e.user)
		return err //nolint:wrapcheck // test
	})
	return rec, ship, err
}

// skipsOf đếm dấu bỏ qua cấn trừ của đơn id.
func (e *payEnv) skipsOf(id uuid.UUID) int64 {
	e.t.Helper()
	return e.count("SELECT count(*) FROM cash.exchange_credit_skips WHERE order_id = $1", id)
}

// Consumer chậm: nhân viên gửi đơn đổi có cờ bỏ qua trước khi order.created được giao → một dấu (đúng vận đơn, phiếu
// đổi, người gửi); consumer tới sau không lỗi, không phiếu cấn trừ, COD giữ đủ 180.000; kho nhận phiếu đổi → nghĩa vụ
// exchange đủ tiền hoàn 177.049 (tiền khách không mất). Giao lại order.created vẫn êm, không thêm dấu.
func TestExchangeCreditSkip_SlowConsumer(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	c := e.exchanged(180000)
	rec, ship, err := e.shipSkipping(c.replacement)
	if err != nil || !rec {
		t.Fatalf("gửi bỏ qua cấn trừ: ghi dấu %v, lỗi %v; muốn có dấu", rec, err)
	}
	if n := e.count(`SELECT count(*) FROM cash.exchange_credit_skips WHERE order_id = $1 AND shipment_id = $2
		AND return_id = $3 AND actor_id = $4`, c.replacement, ship, c.ret.ID, e.user); n != 1 {
		t.Fatalf("dấu bỏ qua đúng vận đơn, phiếu, người = %d, muốn 1", n)
	}
	ev := e.orderEvent(c.replacement, order.TopicOrderCreated)
	if err := e.deliver(ev); err != nil {
		t.Fatalf("consumer tới sau khi gửi có chủ ý: %v; muốn xong êm (không báo động)", err)
	}
	e.mustDeliver(ev)
	if n := e.paymentsTotal(c.replacement); n != 0 {
		t.Errorf("tổng phiếu %d, muốn 0", n)
	}
	if m := e.money(c.replacement); m.cod != 180000 || m.prepaid != 0 {
		t.Errorf("đơn thay thế: %+v; muốn COD đủ 180.000", m)
	}
	if n := e.skipsOf(c.replacement); n != 1 {
		t.Errorf("dấu sau khi giao lại = %d, muốn 1", n)
	}
	e.mustReceiveExchange(c)
	e.wantExchangeObligation(c, 177049)
}

// Không còn phải cấn trừ lúc gửi (consumer đã chạy; đơn thường) → không ghi dấu dù nhân viên tích ô. Ghi lại dấu cho
// cùng vận đơn (tx chạy lại) → vẫn một dấu.
func TestExchangeCreditSkip_OnlyWhenPending(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	c, _ := e.credited(180000)
	if rec, _, err := e.shipSkipping(c.replacement); err != nil || rec {
		t.Fatalf("đã cấn trừ: ghi dấu %v, lỗi %v; muốn không dấu", rec, err)
	}
	if n := e.skipsOf(c.replacement); n != 0 {
		t.Errorf("dấu của đơn đã cấn trừ = %d, muốn 0", n)
	}
	plain := e.orderD2().ID
	if rec, _, err := e.shipSkipping(plain); err != nil || rec {
		t.Fatalf("đơn thường: ghi dấu %v, lỗi %v; muốn không dấu", rec, err)
	}
	d := e.exchanged(180000)
	_, ship, err := e.shipSkipping(d.replacement)
	if err != nil {
		t.Fatal(err)
	}
	if err := e.app(func(tx pgx.Tx) error {
		_, err := cash.RecordExchangeCreditSkip(t.Context(), tx, d.replacement, ship, e.user)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatalf("ghi lại dấu: %v", err)
	}
	if n := e.skipsOf(d.replacement); n != 1 {
		t.Errorf("dấu sau khi ghi lại = %d, muốn 1", n)
	}
}

// Đua lúc CRM chậm: 4 lần gửi có cờ bỏ qua và 4 lần giao order.created song song → consumer không lỗi lần nào (không
// báo động nhầm); đúng một vận đơn; kết cục là một trong hai: đã cấn trừ trước (một phiếu, COD vận đơn 2.951, không
// dấu) hoặc gửi trước (không phiếu, COD vận đơn 180.000, đúng một dấu).
func TestExchangeCreditSkip_ConcurrentShipAndCredit(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	c := e.exchanged(180000)
	shipped, count, cod := e.raceShipAndCredit(c, func(id uuid.UUID) error {
		_, _, err := e.shipSkipping(id)
		return err
	})
	if count != 1 || shipped != 1 {
		t.Fatalf("%d vận đơn, %d lần gửi qua; muốn 1", count, shipped)
	}
	credits, skips := e.creditsOf(c.replacement, cash.MethodExchangeCredit), e.skipsOf(c.replacement)
	switch {
	case credits == 1 && skips == 0 && cod == 2951:
	case credits == 0 && skips == 1 && cod == 180000:
	default:
		t.Errorf("phiếu cấn trừ %d, dấu %d, COD vận đơn %d; muốn (1, 0, 2.951) hoặc (0, 1, 180.000)", credits, skips, cod)
	}
}
