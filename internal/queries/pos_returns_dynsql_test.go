package queries_test

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// Ba hóa đơn hai dòng: chưa trả, trả một phần (hai phiếu cùng giờ), trả hết. Hóa đơn mang đúng trạng thái trả, số đã trả từng dòng,
// phiếu trả; danh sách phiếu trả lật trang không sót khi trùng giờ, tìm theo hàng chỉ ra phiếu có trả hàng đó.
func TestPosReturns_List(t *testing.T) {
	t.Parallel()
	s, tenant, seed, at := posSeed(t)
	items := []reportseed.Item{
		{Variant: seed.Variant(seed.Own(), "Đầm", "D-S"), Qty: 1, Price: 100_000},
		{Variant: seed.Variant(seed.Own(), "Áo", "A-S"), Qty: 1, Price: 100_000},
	}
	order := func(lines ...int) uuid.UUID {
		var returns []reportseed.ReturnSpec
		for _, i := range lines {
			returns = append(returns, reportseed.ReturnSpec{
				Kind: "customer_return", Status: "restocked", CreatedAt: at, ReceivedAt: &at, Fee: 10_000,
				Lines: []reportseed.ReturnLine{{Item: i, Qty: 1, Sellable: 1, Refund: 100_000}},
			})
		}
		return seed.Order(reportseed.OrderSpec{
			Items: items, History: []reportseed.Step{{To: "new", At: at}, {To: "confirmed", At: at}}, Returns: returns,
		})
	}
	none, partial, full := order(), order(0), order(0, 1)
	seedPosSales(t, s, tenant, at, []uuid.UUID{none, partial, full})
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO pos.returns (return_id, tenant_id, shift_id, cashier_id, returned_at, method, refund_amount)
			SELECT r.id, r.tenant_id, s.shift_id, s.cashier_id, r.created_at, 'cash', 90000 FROM ord.returns AS r JOIN pos.sales AS s ON s.order_id = r.order_id`)
		return err //nolint:wrapcheck // test
	})
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		checkReturnState(t, tx, seed.Own(), none, "none", 0)
		checkReturnState(t, tx, seed.Own(), partial, "partial", 1)
		checkReturnState(t, tx, seed.Own(), full, "full", 2)
		list := func(seller uuid.UUID, f queries.PosSaleFilter) ([]uuid.UUID, *queries.PosSaleCursor) {
			return listPosReturns(t, tx, seller, f)
		}
		all, _ := list(seed.Own(), queries.PosSaleFilter{Limit: 10})
		if len(all) != 3 || !slices.IsSortedFunc(all, func(a, b uuid.UUID) int { return strings.Compare(b.String(), a.String()) }) {
			t.Fatalf("mọi phiếu: %v", all)
		}
		pageThrough(t, all, func(after *queries.PosSaleCursor) ([]uuid.UUID, *queries.PosSaleCursor) {
			return list(seed.Own(), queries.PosSaleFilter{Limit: 1, After: after})
		})
		for product, want := range map[string]int{"dam": 2, "A-S": 1, "quan": 0} {
			if got, _ := list(seed.Own(), queries.PosSaleFilter{Limit: 10, Product: product}); len(got) != want {
				t.Errorf("tìm hàng %q: %d phiếu, muốn %d", product, len(got), want)
			}
		}
		if got, _ := list(seed.Seller("khac", "partner"), queries.PosSaleFilter{Limit: 10}); len(got) != 0 {
			t.Errorf("người bán khác thấy %v", got)
		}
		if _, err := queries.PosReturnByID(t.Context(), tx, seed.Own(), uuid.New()); !errors.Is(err, pgx.ErrNoRows) {
			t.Errorf("phiếu không có: %v", err)
		}
		return nil
	})
}

// checkReturnState: hóa đơn id ở trạng thái trả state với returns phiếu, mỗi phiếu một cái 100.000.
func checkReturnState(t *testing.T, tx pgx.Tx, seller, id uuid.UUID, state string, returns int) {
	t.Helper()
	b, err := queries.PosSaleByID(t.Context(), tx, seller, id)
	if err != nil {
		t.Fatal(err)
	}
	if b.ReturnState() != state || len(b.Returns) != returns || b.CreditFrom != nil || len(b.Lines) != 2 {
		t.Errorf("hóa đơn %s: %+v", state, b)
	}
	var qty, refunded int64
	for _, l := range b.Lines {
		qty, refunded = qty+l.ReturnedQty, refunded+l.Refunded
	}
	if qty != int64(returns) || refunded != int64(returns)*100_000 {
		t.Errorf("hóa đơn %s: đã trả %d cái, %d đồng", state, qty, refunded)
	}
}

func listPosReturns(t *testing.T, tx pgx.Tx, seller uuid.UUID, f queries.PosSaleFilter) (ids []uuid.UUID, next *queries.PosSaleCursor) {
	t.Helper()
	rows, next, err := queries.PosReturns(t.Context(), tx, seller, f)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range rows {
		if len(r.Lines) != 1 || r.Goods != 100_000 || r.Fee != 10_000 || r.RefundAmount != 90_000 || r.CreditUsedBy != nil {
			t.Errorf("phiếu trả: %+v", r)
		}
		ids = append(ids, r.ID)
	}
	return ids, next
}
