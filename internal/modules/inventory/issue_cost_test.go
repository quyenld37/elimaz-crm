package inventory_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/testkit"
)

// Giá vốn lưu lúc giao xong (plan docs/plan/ky-thuat/bao-cao-may-chu.md, BC-1), đọc qua inventory.order_item_costs_v
// bằng crm_app.

// onTheWay giữ q cái của v cho một dòng đơn mới rồi cho đi giao; trả mã dòng đơn.
func (e *invEnv) onTheWay(v uuid.UUID, q int32) uuid.UUID {
	e.t.Helper()
	l := e.line(v, q)
	ids, err := e.reserve(sysActor(), l)
	if err != nil {
		e.t.Fatal(err)
	}
	if err := e.startTransit(ids, sysActor()); err != nil {
		e.t.Fatal(err)
	}
	return l.OrderItemID
}

// issued trả các dòng view của dòng đơn item, dạng "2 × 150000" ("trống" khi NULL), nối bằng "; ".
func (e *invEnv) issued(item uuid.UUID) string {
	e.t.Helper()
	var got string
	if err := e.app(func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT coalesce(string_agg(format('%s × %s', quantity,
			coalesce(unit_cost::text, 'trống')), '; ' ORDER BY quantity, unit_cost), '')
			FROM inventory.order_item_costs_v WHERE order_item_id = $1`, item).Scan(&got)
	}); err != nil {
		e.t.Fatal(err)
	}
	return got
}

func (e *invEnv) wantIssued(step string, item uuid.UUID, want string) {
	e.t.Helper()
	if got := e.issued(item); got != want {
		e.t.Fatalf("%s: view có %q, mong %q", step, got, want)
	}
}

// must dừng test khi bước chuẩn bị hay bước đang thử lỗi.
func (e *invEnv) must(step string, err error) {
	e.t.Helper()
	if err != nil {
		e.t.Fatalf("%s: %v", step, err)
	}
}

// costed tạo một biến thể nhập 10 cái giá 150.000đ.
func (e *invEnv) costed() uuid.UUID {
	e.t.Helper()
	v := e.variants(1)[0]
	e.move(inventory.KindImport, e.warehouse, priced(v, 10, 150_000))
	return v
}

// Giá vốn 150.000đ, giao 2 → 2 × 150.000đ ở cả ba đường giao đủ; đang giao thì chưa có dòng nào; tenant khác không đọc
// được.
func TestIssueCost_OnDeliver(t *testing.T) {
	t.Parallel()
	staff := testkit.OpenStaff(t)
	e, other := newInvEnvOn(t, staff, "A"), newInvEnvOn(t, staff, "B")
	v := e.costed()
	for _, c := range []struct {
		name    string
		deliver func(item uuid.UUID) error
	}{
		{"ConsumeByItems", func(item uuid.UUID) error { return e.consumeByItems(item) }},
		{"Consume", func(item uuid.UUID) error {
			var id uuid.UUID
			if err := e.app(func(tx pgx.Tx) error {
				return tx.QueryRow(t.Context(), "SELECT id FROM inventory.stock_reservations WHERE order_item_id = $1", item).Scan(&id)
			}); err != nil {
				return err
			}
			return e.consume([]uuid.UUID{id}, sysActor())
		}},
		{"ConsumePartial đủ số", func(item uuid.UUID) error {
			return e.consumePartial(inventory.PartialLine{OrderItemID: item, Qty: 2})
		}},
	} {
		item := e.onTheWay(v, 2)
		e.wantIssued(c.name+", đang giao", item, "")
		e.must(c.name, c.deliver(item))
		e.wantIssued(c.name+", giao xong", item, "2 × 150000")
		if got := other.issued(item); got != "" {
			t.Errorf("%s: tenant B đọc được %q", c.name, got)
		}
	}
}

// Nhập thêm giá khác sau khi giao: Giá vốn của mã đổi, dòng đã giao giữ số cũ.
func TestIssueCost_NotChangedLater(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.costed()
	item := e.onTheWay(v, 2)
	e.must("giao", e.consumeByItems(item))
	e.move(inventory.KindImport, e.warehouse, priced(v, 8, 250_000)) // còn 8 giá 150.000
	e.wantCost("sau khi nhập thêm", v, new(int64(200_000)))
	e.wantIssued("sau khi nhập thêm", item, "2 × 150000")
}

// Mã chưa có Giá vốn lúc giao → NULL, dù sản phẩm có Giá nhập; nhập kho có giá sau đó cũng không điền ngược.
func TestIssueCost_Missing(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.variants(1)[0]
	e.move(inventory.KindImport, e.warehouse, line(v, 10)) // nhập không giá
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE catalog.variants SET cost_price = 100000 WHERE id = $1", v)
		return err //nolint:wrapcheck // test
	})
	full, part := e.onTheWay(v, 2), e.onTheWay(v, 3)
	e.must("giao đủ", e.consumeByItems(full))
	e.must("giao một phần", e.consumePartial(inventory.PartialLine{OrderItemID: part, Qty: 1}))
	e.move(inventory.KindImport, e.warehouse, priced(v, 5, 200_000))
	e.wantIssued("giao đủ", full, "2 × trống")
	e.wantIssued("giao một phần", part, "1 × trống")
}

// Gửi 3, giao 2: chỉ 2 cái có Giá vốn, phần còn lại về kho không tính. Giao nốt phần còn lại sau khi Giá vốn đổi: mỗi
// phần giữ giá của lần giao mình, và đảo chỉ bỏ phần giao nốt (như số dư, TestReverseConsumption_AfterPartial).
func TestIssueCost_Partial(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.costed()
	back, rest := e.onTheWay(v, 3), e.onTheWay(v, 3)
	for _, item := range []uuid.UUID{back, rest} {
		e.must("giao 2 trên 3", e.consumePartial(inventory.PartialLine{OrderItemID: item, Qty: 2}))
		e.wantIssued("giao 2 trên 3", item, "2 × 150000")
	}
	e.move(inventory.KindImport, e.warehouse, priced(v, 6, 250_000)) // còn 6 giá 150.000 → 200.000
	e.must("phần còn lại về kho", e.byItems(func(ctx context.Context, tx pgx.Tx, w inventory.Writer, items []uuid.UUID) error {
		return w.ReleaseInTransitByItems(ctx, tx, items, sysActor())
	}, back))
	e.wantIssued("phần còn lại về kho", back, "2 × 150000")
	e.must("giao nốt", e.consumeByItems(rest))
	e.wantIssued("giao nốt", rest, "1 × 200000; 2 × 150000")
	e.must("đảo", e.reverse(uuid.New(), "carrier_corrected", rest))
	e.wantIssued("đảo phần giao nốt", rest, "2 × 150000")
}

// Giao xong rồi đảo: không còn dòng nào và cột về NULL. Giao lại sau khi Giá vốn đổi: một dòng với giá lúc giao lại, không
// cộng hai lần. Giao lại bằng ConsumePartial: sổ tồn chưa cho giao đủ lần hai cùng một giữ hàng (Q-T96-7).
func TestIssueCost_ReverseThenDeliver(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	v := e.costed()
	item := e.onTheWay(v, 3)
	e.must("giao", e.consumeByItems(item))
	e.wantIssued("giao", item, "3 × 150000")
	e.must("đảo", e.reverse(uuid.New(), "carrier_corrected", item))
	e.wantIssued("đảo", item, "")
	if n := e.count(`SELECT count(*) FROM inventory.stock_reservations WHERE order_item_id = $1 AND state = 'in_transit'
		AND unit_cost IS NULL AND partial_unit_cost IS NULL`, item); n != 1 {
		t.Fatalf("đảo xong Giá vốn đã lưu chưa về NULL (%d dòng)", n)
	}
	e.move(inventory.KindImport, e.warehouse, priced(v, 10, 250_000)) // tồn 10 giá 150.000 → 200.000
	e.must("giao lại", e.consumePartial(inventory.PartialLine{OrderItemID: item, Qty: 2}))
	e.wantIssued("giao lại", item, "2 × 200000")
}

// Đơn hai mã đi giao rồi giao xong trong một transaction (như order.OnShipmentEvent: khóa số dư từ bước đi giao), song
// song với phiếu nhập cùng hai mã: không deadlock, và giá lưu đúng thứ tự trong sổ (sổ nhập trước → giá sau nhập).
func TestIssueCost_ConcurrentReceipt(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	before := e.deadlocks()
	for round := range 20 {
		vs := e.variants(2)
		e.move(inventory.KindImport, e.warehouse, priced(vs[0], 10, 100_000), priced(vs[1], 10, 100_000))
		in := e.newDoc(inventory.DocumentInput{Kind: inventory.KindImport}, priced(vs[0], 10, 200_000), priced(vs[1], 10, 200_000))
		a, b := e.line(vs[1], 2), e.line(vs[0], 2)
		_, err := e.reserve(sysActor(), a, b)
		e.must("giữ hàng", err)
		items := []uuid.UUID{a.OrderItemID, b.OrderItemID}
		err = both(func() error {
			return e.rawTx(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
				if err := w.StartTransitByItems(ctx, tx, items, sysActor()); err != nil {
					return err //nolint:wrapcheck // test
				}
				return w.ConsumeByItems(ctx, tx, items, sysActor())
			})
		}, func() error {
			return e.rawTx(func(ctx context.Context, tx pgx.Tx, w inventory.Writer) error {
				_, err := w.PostDocument(ctx, tx, in.ID, in.Version, staffActor())
				return err //nolint:wrapcheck // test
			})
		})
		e.must("giao và nhập song song", err)
		if n := e.count(`SELECT count(*) FROM inventory.stock_reservations r
			JOIN inventory.stock_ledger o ON o.doc_id = r.id AND o.step = 'consume' AND o.bucket = 'on_hand'
			JOIN inventory.stock_ledger i ON i.doc_id = $2 AND i.variant_id = r.variant_id AND i.bucket = 'on_hand'
			WHERE r.order_item_id = ANY ($1) AND r.unit_cost = CASE WHEN i.id < o.id THEN 150000 ELSE 100000 END`,
			items, in.ID); n != 2 {
			t.Fatalf("lượt %d: %d/2 dòng có giá đúng thứ tự sổ (%s; %s)", round, n, e.issued(items[0]), e.issued(items[1]))
		}
	}
	e.noNewDeadlocks(before)
}
