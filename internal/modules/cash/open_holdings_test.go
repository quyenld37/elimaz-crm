package cash_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
)

// Số dư "hãng đang giữ" theo vận đơn (cash.cod_open_holdings, Task M3-48: danh sách lệch, quá hạn đọc theo index thay
// vì cộng cả sổ) luôn bằng ngăn carrier_holding của cash.shipment_cod_v, chỉ có dòng khi khác 0: dự kiến (không có
// dòng) → đã thu 280.000 → trả một phần 200.000 → đảo lần trả (về 280.000) → trả đủ (không còn dòng). Bảng
// cash.cod_open_remainders (Task 627: vận đơn đã có lần trả) theo đúng số dư từ lần trả đầu: chưa trả → không dòng; trả
// một phần → 80.000; đảo → 280.000; trả đủ → không dòng. Vận đơn khác không bị chạm. crm_app không sửa, xóa tay được hai
// bảng (chỉ trigger ghi).
func TestOpenHoldings_FollowLedger(t *testing.T) {
	t.Parallel()
	e := newCODEnv(t)
	ship, other := e.shipment(280000), e.shipment(150000)
	sys := cash.Actor{Type: cash.ActorSystem}
	post := poster(t, e, sys)
	holding := func(id uuid.UUID) (table int64, rows int64, view int64) {
		t.Helper()
		table = e.count(`SELECT coalesce(sum(carrier_holding), 0)::bigint FROM cash.cod_open_holdings WHERE shipment_id = $1`, id)
		rows = e.count(`SELECT count(*) FROM cash.cod_open_holdings WHERE shipment_id = $1`, id)
		view = e.count(`SELECT coalesce(sum(carrier_holding), 0)::bigint FROM cash.shipment_cod_v WHERE shipment_id = $1`, id)
		return table, rows, view
	}
	expect := func(step string, want, wantRemainder int64) {
		t.Helper()
		table, rows, view := holding(ship)
		wantRows := int64(1)
		if want == 0 {
			wantRows = 0
		}
		if table != want || view != want || rows != wantRows {
			t.Fatalf("%s: bảng %d (%d dòng), view %d; muốn %d", step, table, rows, view, want)
		}
		expectRemainder(t, e, step, ship, wantRemainder)
	}
	post(ship, cash.KindExpected, "exp", cash.Entry{Account: cash.AccountToCollect, Amount: 280000},
		cash.Entry{Account: cash.AccountSalesClearing, Amount: -280000})
	expect("dự kiến", 0, 0)
	post(ship, cash.KindCollected, "col", cash.Entry{Account: cash.AccountCarrierHolding, Amount: 280000},
		cash.Entry{Account: cash.AccountToCollect, Amount: -280000})
	expect("đã thu", 280000, 0)
	part := post(ship, cash.KindRemitted, "rem1", cash.Entry{Account: cash.AccountCarrierHolding, Amount: -200000},
		cash.Entry{Account: cash.AccountShopReceived, Amount: 180000}, cash.Entry{Account: cash.AccountCarrierFee, Amount: 20000})
	expect("trả một phần", 80000, 80000)
	if err := e.app(func(tx pgx.Tx) error {
		_, err := cash.Reverse(t.Context(), tx, part, "Nhập nhầm bảng kê", sys)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	expect("đảo lần trả", 280000, 280000)
	post(ship, cash.KindRemitted, "rem2", cash.Entry{Account: cash.AccountCarrierHolding, Amount: -280000},
		cash.Entry{Account: cash.AccountShopReceived, Amount: 260000}, cash.Entry{Account: cash.AccountCarrierFee, Amount: 20000})
	expect("trả đủ", 0, 0)
	if table, rows, view := holding(other); table != 0 || rows != 0 || view != 0 {
		t.Fatalf("vận đơn khác: bảng %d (%d dòng), view %d", table, rows, view)
	}
	expectRemainder(t, e, "vận đơn khác", other, 0)
	post(other, cash.KindCollected, "col-o", cash.Entry{Account: cash.AccountCarrierHolding, Amount: 150000},
		cash.Entry{Account: cash.AccountToCollect, Amount: -150000})
	for _, q := range []string{
		"UPDATE cash.cod_open_holdings SET carrier_holding = 1",
		"DELETE FROM cash.cod_open_holdings",
		"INSERT INTO cash.cod_open_holdings (tenant_id, shipment_id, carrier_holding) SELECT tenant_id, shipment_id, 1 FROM cash.cod_open_holdings",
		"UPDATE cash.cod_open_remainders SET carrier_holding = 1",
		"DELETE FROM cash.cod_open_remainders",
		"INSERT INTO cash.cod_open_remainders (tenant_id, shipment_id, carrier_holding) SELECT tenant_id, shipment_id, 1 FROM cash.cod_open_holdings",
	} {
		if err := e.execApp(q); err == nil {
			t.Errorf("crm_app chạy được %q", q)
		}
	}
	if table, rows, _ := holding(other); table != 150000 || rows != 1 {
		t.Fatalf("vận đơn khác sau khi thử sửa tay: %d (%d dòng)", table, rows)
	}
}

// Task 613: cờ has_remitted của cash.cod_open_holdings (index một phần cho nhánh "phần còn mở" của Lệch đối soát) luôn
// bằng "vận đơn đã có bút toán remitted" (kể cả đã bị đảo; câu danh sách vẫn kiểm lần trả chưa đảo) ở mọi dòng còn số
// dư: trả một phần → có; đảo lần trả → vẫn có; trả không có vế carrier_holding (COD 0) khi dòng đã có → có (trigger của
// cod_transfers); trả trước khi thu (số dư âm) → dòng mới có cờ; trả đủ (dòng bị xóa) rồi đảo → dòng dựng lại có cờ;
// chỉ thu → không. Task 627: cash.cod_open_remainders luôn đúng bằng các dòng có cờ, cùng số dư.
func TestOpenHoldings_HasRemitted(t *testing.T) {
	t.Parallel()
	e := newCODEnv(t)
	sys := cash.Actor{Type: cash.ActorSystem}
	post := poster(t, e, sys)
	reverse := func(id uuid.UUID) {
		t.Helper()
		if err := e.app(func(tx pgx.Tx) error {
			_, err := cash.Reverse(t.Context(), tx, id, "Nhập nhầm bảng kê", sys)
			return err //nolint:wrapcheck // test
		}); err != nil {
			t.Fatal(err)
		}
	}
	collect := func(id uuid.UUID, key string, amount int64) {
		t.Helper()
		post(id, cash.KindCollected, key, cash.Entry{Account: cash.AccountCarrierHolding, Amount: amount},
			cash.Entry{Account: cash.AccountToCollect, Amount: -amount})
	}
	remit := func(id uuid.UUID, key string, amount int64) uuid.UUID {
		t.Helper()
		return post(id, cash.KindRemitted, key, cash.Entry{Account: cash.AccountCarrierHolding, Amount: -amount},
			cash.Entry{Account: cash.AccountShopReceived, Amount: amount})
	}
	expect := func(step string, id uuid.UUID, wantRows, wantFlag int64) {
		t.Helper()
		rows := e.count(`SELECT count(*) FROM cash.cod_open_holdings WHERE shipment_id = $1`, id)
		flag := e.count(`SELECT count(*) FROM cash.cod_open_holdings WHERE shipment_id = $1 AND has_remitted`, id)
		if rows != wantRows || flag != wantFlag {
			t.Fatalf("%s: %d dòng, %d dòng có cờ; muốn %d, %d", step, rows, flag, wantRows, wantFlag)
		}
		// Task 627: cod_open_remainders đúng bằng các dòng có cờ, cùng số dư.
		same := e.count(`SELECT count(*) FROM cash.cod_open_holdings h
			JOIN cash.cod_open_remainders r ON r.shipment_id = h.shipment_id AND r.carrier_holding = h.carrier_holding
			WHERE h.shipment_id = $1 AND h.has_remitted`, id)
		mirror := e.count(`SELECT count(*) FROM cash.cod_open_remainders WHERE shipment_id = $1`, id)
		if same != wantFlag || mirror != wantFlag {
			t.Fatalf("%s: cod_open_remainders %d dòng (%d khớp số dư); muốn %d", step, mirror, same, wantFlag)
		}
	}
	a, b, c, d := e.shipment(280000), e.shipment(100000), e.shipment(50000), e.shipment(90000)

	collect(a, "col-a", 280000)
	expect("A đã thu", a, 1, 0)
	part := remit(a, "rem-a", 200000)
	expect("A trả một phần", a, 1, 1)
	reverse(part)
	expect("A đảo lần trả", a, 1, 1)

	collect(b, "col-b", 100000)
	post(b, cash.KindRemitted, "rem-b", cash.Entry{Account: cash.AccountShopReceived, Amount: -20000},
		cash.Entry{Account: cash.AccountCarrierFee, Amount: 20000})
	expect("B trả không có vế hãng giữ", b, 1, 1)

	remit(c, "rem-c", 50000)
	expect("C trả trước khi thu", c, 1, 1)

	collect(d, "col-d", 90000)
	full := remit(d, "rem-d", 90000)
	expect("D trả đủ", d, 0, 0)
	reverse(full)
	expect("D đảo lần trả đủ", d, 1, 1)
}

// expectRemainder đòi cash.cod_open_remainders (Task 627) của vận đơn id có đúng một dòng số dư want, hoặc không dòng
// nào khi want = 0.
func expectRemainder(t *testing.T, e *codEnv, step string, id uuid.UUID, want int64) {
	t.Helper()
	sum := e.count(`SELECT coalesce(sum(carrier_holding), 0)::bigint FROM cash.cod_open_remainders WHERE shipment_id = $1`, id)
	rows := e.count(`SELECT count(*) FROM cash.cod_open_remainders WHERE shipment_id = $1`, id)
	wantRows := int64(1)
	if want == 0 {
		wantRows = 0
	}
	if sum != want || rows != wantRows {
		t.Fatalf("%s: cod_open_remainders %d (%d dòng); muốn %d", step, sum, rows, want)
	}
}

// poster trả hàm ghi một bút toán (cash.PostWithID bằng crm_app trong tenant của e) và trả mã bút toán; lỗi làm test đỏ.
func poster(t *testing.T, e *codEnv, actor cash.Actor) func(id uuid.UUID, kind, key string, entries ...cash.Entry) uuid.UUID {
	t.Helper()
	return func(id uuid.UUID, kind, key string, entries ...cash.Entry) uuid.UUID {
		t.Helper()
		var tid uuid.UUID
		if err := e.app(func(tx pgx.Tx) error {
			var err error
			tid, _, err = cash.PostWithID(t.Context(), tx, cash.Transfer{
				ShipmentID: id, Kind: kind, IdempotencyKey: key, Actor: actor, Entries: entries,
			})
			return err //nolint:wrapcheck // test
		}); err != nil {
			t.Fatal(err)
		}
		return tid
	}
}
