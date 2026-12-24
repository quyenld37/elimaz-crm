package queries_test

import (
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// purchaseSeed: tenant A, ba biến thể; mỗi ca tạo khách riêng rồi chuyển đơn dựng bằng reportseed sang khách đó.
type purchaseSeed struct {
	t                   *testing.T
	staff               *testkit.Staff
	tenant              uuid.UUID
	seed                *reportseed.Seed
	dress, shirt, skirt uuid.UUID
	at                  time.Time
}

func newPurchaseSeed(t *testing.T) *purchaseSeed {
	t.Helper()
	s := testkit.OpenStaff(t)
	p := &purchaseSeed{t: t, staff: s, tenant: s.Tenant(t, "A"), at: time.Date(2026, 11, 20, 3, 0, 0, 0, time.UTC)}
	p.seed = reportseed.New(t, s.Owner, p.tenant)
	own := p.seed.Own()
	p.dress, p.shirt = p.seed.Variant(own, "Đầm", "D-S"), p.seed.Variant(own, "Áo", "A-S")
	p.skirt = p.seed.Variant(own, "Chân váy", "V-S")
	return p
}

func (p *purchaseSeed) customer() uuid.UUID {
	p.t.Helper()
	var id uuid.UUID
	p.staff.Exec(p.t, p.tenant, func(tx pgx.Tx) error {
		var err error
		id, err = customer.Create(p.t.Context(), tx, "Khách thử")
		return err //nolint:wrapcheck // test
	})
	return id
}

func (p *purchaseSeed) exec(sql string, args ...any) {
	p.t.Helper()
	p.staff.Exec(p.t, p.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(p.t.Context(), sql, args...)
		return err //nolint:wrapcheck // test
	})
}

func (p *purchaseSeed) order(cust uuid.UUID, o reportseed.OrderSpec) uuid.UUID {
	p.t.Helper()
	id := p.seed.Order(o)
	p.exec("UPDATE ord.orders SET customer_id = $2 WHERE id = $1", id, cust)
	return id
}

// path là lịch sử: bước đầu lúc p.at, mỗi bước sau cách 1 giờ.
func (p *purchaseSeed) path(start time.Time, to ...string) []reportseed.Step {
	h := make([]reportseed.Step, 0, len(to))
	for i, s := range to {
		h = append(h, reportseed.Step{To: s, At: start.Add(time.Duration(i) * time.Hour)})
	}
	return h
}

func (p *purchaseSeed) delivered(start time.Time, items ...reportseed.Item) reportseed.OrderSpec {
	return reportseed.OrderSpec{Items: items, History: p.path(start, "new", "confirmed", "delivered")}
}

func (p *purchaseSeed) read(tenant, cust uuid.UUID, f queries.PurchaseFilter) ([]queries.PurchaseRow, *queries.PurchaseCursor, int) {
	p.t.Helper()
	var (
		rows  []queries.PurchaseRow
		next  *queries.PurchaseCursor
		total int
	)
	if err := tenancy.WithTenant(p.t.Context(), p.staff.App, tenant, func(tx pgx.Tx) error {
		var err error
		rows, next, total, err = queries.CustomerPurchases(p.t.Context(), tx, cust, f)
		return err //nolint:wrapcheck // test
	}); err != nil {
		p.t.Fatal(err)
	}
	return rows, next, total
}

// line là phần tiền, số lượng của một dòng để so.
type purchaseLine struct {
	typ                    string
	qty                    int
	price, discount, total int64
}

func linesOf(rows []queries.PurchaseRow) []purchaseLine {
	out := make([]purchaseLine, 0, len(rows))
	for _, r := range rows {
		out = append(out, purchaseLine{r.Type, r.Quantity, r.UnitPrice, r.Discount, r.Total})
	}
	return out
}

func (p *purchaseSeed) returnSpec(kind, status string, lines ...reportseed.ReturnLine) reportseed.ReturnSpec {
	at := p.at.Add(48 * time.Hour)
	r := reportseed.ReturnSpec{Kind: kind, Status: status, CreatedAt: p.at.Add(24 * time.Hour), Lines: lines}
	if status == "restocked" || status == "closed" {
		r.ReceivedAt = &at
	}
	return r
}

// TestCustomerPurchases (plan khách hàng máy chủ, PR KH-3): chỉ đơn Thành công và phiếu khách trả, đổi đã nhập kho
// thành dòng; giao một phần trừ phần khách không nhận cả số lượng lẫn tiền; tiền dòng mua cộng lại đúng net_amount của
// phần khách nhận (đơn giao đủ: grand_total trừ phí ship).
func TestCustomerPurchases(t *testing.T) {
	t.Parallel()
	p := newPurchaseSeed(t)
	dress := reportseed.Item{Variant: p.dress, Qty: 1, Price: 100000}
	three := []reportseed.Item{dress, {Variant: p.shirt, Qty: 2, Price: 150000}, {Variant: p.skirt, Qty: 1, Price: 200000}}
	full := []purchaseLine{{"sale", 1, 100000, 0, 100000}, {"sale", 2, 150000, 0, 300000}, {"sale", 1, 200000, 0, 200000}}

	for _, c := range []struct {
		name  string
		order func(cust uuid.UUID)
		want  []purchaseLine
	}{
		{"đơn đang chuyển", func(cust uuid.UUID) {
			p.order(cust, reportseed.OrderSpec{
				Items: []reportseed.Item{dress}, History: p.path(p.at, "new", "confirmed"),
				Shipments: []reportseed.ShipmentSpec{{CarrierKey: "fake_a", Status: "shipping", CreatedAt: p.at}},
			})
		}, nil},
		{"đơn đã hủy", func(cust uuid.UUID) {
			p.order(cust, reportseed.OrderSpec{Items: []reportseed.Item{dress}, History: p.path(p.at, "new", "cancelled")})
		}, nil},
		{"hoàn về qua hãng", func(cust uuid.UUID) {
			p.order(cust, reportseed.OrderSpec{
				Items: []reportseed.Item{dress}, History: p.path(p.at, "new", "confirmed", "returned"),
				Returns: []reportseed.ReturnSpec{p.returnSpec("carrier_return", "restocked",
					reportseed.ReturnLine{Qty: 1, Sellable: 1})},
			})
		}, nil},
		{"đơn đã xóa", func(cust uuid.UUID) {
			id := p.order(cust, reportseed.OrderSpec{Items: []reportseed.Item{dress}, History: p.path(p.at, "new", "cancelled")})
			p.exec("UPDATE ord.orders SET deleted_at = now() WHERE id = $1", id)
		}, nil},
		{"thành công ba món", func(cust uuid.UUID) { p.order(cust, p.delivered(p.at, three...)) }, full},
		{"trả một món: dòng mua giữ nguyên", func(cust uuid.UUID) {
			o := p.delivered(p.at, three...)
			o.Returns = []reportseed.ReturnSpec{p.returnSpec("customer_return", "restocked",
				reportseed.ReturnLine{Item: 1, Qty: 1, Sellable: 1, Refund: 150000})}
			p.order(cust, o)
		}, append([]purchaseLine{{"return", 1, 150000, 0, -150000}}, full...)},
		{"phiếu trả chưa nhận, phiếu đã hủy", func(cust uuid.UUID) {
			o := p.delivered(p.at, dress)
			o.Returns = []reportseed.ReturnSpec{
				p.returnSpec("customer_return", "requested", reportseed.ReturnLine{Qty: 1, Refund: 100000}),
				p.returnSpec("exchange", "cancelled", reportseed.ReturnLine{Qty: 1, Refund: 100000}),
			}
			p.order(cust, o)
		}, []purchaseLine{{"sale", 1, 100000, 0, 100000}}},
		{"phiếu đổi đã đóng, thiếu một món", func(cust uuid.UUID) {
			o := p.delivered(p.at, reportseed.Item{Variant: p.dress, Qty: 3, Price: 100000})
			o.Returns = []reportseed.ReturnSpec{p.returnSpec("exchange", "closed",
				reportseed.ReturnLine{Qty: 2, Sellable: 1, Missing: 1, Refund: 100000})}
			p.order(cust, o)
		}, []purchaseLine{{"return", 1, 100000, 0, -100000}, {"sale", 3, 100000, 0, 300000}}},
		{"giao một phần 1 trên 2", func(cust uuid.UUID) {
			o := p.delivered(p.at, reportseed.Item{Variant: p.dress, Qty: 2, Price: 100000})
			o.Returns = []reportseed.ReturnSpec{p.returnSpec("partial_delivery", "restocked",
				reportseed.ReturnLine{Qty: 1, Sellable: 1})}
			p.order(cust, o)
		}, []purchaseLine{{"sale", 1, 100000, 0, 100000}}},
		{"giao một phần có giảm giá, số lẻ, phí ship không vào dòng", func(cust uuid.UUID) {
			o := p.delivered(p.at, reportseed.Item{Variant: p.dress, Qty: 3, Price: 100000})
			o.Discount, o.ShippingFee = 1000, 30000 // net_amount 299.000; phần không nhận floor(299.000 / 3) = 99.666
			o.Returns = []reportseed.ReturnSpec{p.returnSpec("partial_delivery", "requested",
				reportseed.ReturnLine{Qty: 1})}
			p.order(cust, o)
		}, []purchaseLine{{"sale", 2, 100000, 666, 199334}}},
		{"giao một phần: dòng khách không nhận cái nào", func(cust uuid.UUID) {
			o := p.delivered(p.at, dress, reportseed.Item{Variant: p.shirt, Qty: 1, Price: 150000})
			o.Returns = []reportseed.ReturnSpec{p.returnSpec("partial_delivery", "requested",
				reportseed.ReturnLine{Item: 1, Qty: 1})}
			p.order(cust, o)
		}, []purchaseLine{{"sale", 1, 100000, 0, 100000}}},
	} {
		cust := p.customer()
		c.order(cust)
		rows, next, total := p.read(p.tenant, cust, queries.PurchaseFilter{})
		if got := linesOf(rows); !slices.Equal(got, c.want) || total != len(c.want) || next != nil {
			t.Errorf("%s: %v (total %d, next %v), muốn %v", c.name, got, total, next, c.want)
		}
	}
}

// Mã, sản phẩm, thời điểm của dòng; ngày mua là lần cuối sang delivered (không có thì created_at của đơn); lọc from
// (tính cả), to (không tính), type; tenant khác không thấy.
func TestCustomerPurchases_FieldsAndFilters(t *testing.T) {
	t.Parallel()
	p := newPurchaseSeed(t)
	cust := p.customer()
	dress := reportseed.Item{Variant: p.dress, Qty: 1, Price: 100000}
	o := p.delivered(p.at, dress)
	o.Returns = []reportseed.ReturnSpec{p.returnSpec("customer_return", "restocked",
		reportseed.ReturnLine{Qty: 1, Sellable: 1, Refund: 100000})}
	first := p.order(cust, o)
	// Đơn không có dòng lịch sử delivered (dữ liệu nhập): ngày mua là created_at.
	old := p.at.Add(-720 * time.Hour)
	legacy := p.order(cust, reportseed.OrderSpec{Items: []reportseed.Item{dress}, History: p.path(old, "new", "confirmed")})
	p.exec("UPDATE ord.orders SET status = 'delivered' WHERE id = $1", legacy)

	rows, _, total := p.read(p.tenant, cust, queries.PurchaseFilter{})
	if total != 3 || len(rows) != 3 {
		t.Fatalf("total %d, %d dòng: %+v", total, len(rows), rows)
	}
	ret, sale, imported := rows[0], rows[1], rows[2]
	var code, retCode string
	p.staff.Exec(t, p.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT o.code, r.code FROM ord.orders o JOIN ord.returns r ON r.order_id = o.id
			WHERE o.id = $1`, first).Scan(&code, &retCode)
	})
	bought := p.at.Add(2 * time.Hour)
	if sale.Type != queries.PurchaseSale || !sale.At.Equal(bought) || sale.Code != code || sale.OrderCode != code ||
		sale.OrderID != first || sale.VariantID != p.dress || sale.SKU != "D-S" || sale.ProductName != "Đầm" ||
		sale.Color != "Mặc định" || sale.Size != "D-S" {
		t.Errorf("dòng mua: %+v", sale)
	}
	if ret.Type != queries.PurchaseReturn || !ret.At.Equal(p.at.Add(48*time.Hour)) || ret.Code != retCode ||
		ret.OrderCode != code || ret.OrderID != first || ret.VariantID != p.dress {
		t.Errorf("dòng trả: %+v", ret)
	}
	if imported.OrderID != legacy || !imported.At.Equal(old) {
		t.Errorf("đơn không có lịch sử delivered: %+v", imported)
	}
	later := bought.Add(time.Microsecond)
	for _, c := range []struct {
		name string
		f    queries.PurchaseFilter
		want int
	}{
		{"from đúng lúc mua", queries.PurchaseFilter{From: &bought}, 2},
		{"from sau lúc mua", queries.PurchaseFilter{From: &later}, 1},
		{"to đúng lúc mua", queries.PurchaseFilter{To: &bought}, 1},
		{"chỉ mua", queries.PurchaseFilter{Type: queries.PurchaseSale}, 2},
		{"chỉ trả", queries.PurchaseFilter{Type: queries.PurchaseReturn}, 1},
		{"mua trong khoảng", queries.PurchaseFilter{Type: queries.PurchaseSale, From: &bought, To: &later}, 1},
	} {
		rows, _, total := p.read(p.tenant, cust, c.f)
		if len(rows) != c.want || total != c.want {
			t.Errorf("%s: %d dòng, total %d, muốn %d", c.name, len(rows), total, c.want)
		}
	}
	if rows, _, total := p.read(p.staff.Tenant(t, "B"), cust, queries.PurchaseFilter{}); len(rows) != 0 || total != 0 {
		t.Errorf("tenant B thấy %d dòng, total %d", len(rows), total)
	}
}

// Trang 50 trên 200 đơn, mỗi đơn ba món cùng ngày mua, nhiều đơn cùng thời điểm: đi hết trang không lặp, không mất.
func TestCustomerPurchases_Paging(t *testing.T) {
	t.Parallel()
	p := newPurchaseSeed(t)
	cust := p.customer()
	items := []reportseed.Item{
		{Variant: p.dress, Qty: 1, Price: 100000},
		{Variant: p.shirt, Qty: 1, Price: 150000},
		{Variant: p.skirt, Qty: 1, Price: 200000},
	}
	for i := range 200 {
		p.order(cust, p.delivered(p.at.Add(time.Duration(i/20)*time.Minute), items...))
	}
	all, _, _ := p.read(p.tenant, cust, queries.PurchaseFilter{Limit: 100})
	if len(all) != 100 {
		t.Fatalf("trang 100: %d dòng", len(all))
	}
	type key struct{ order, variant uuid.UUID }
	seen := map[key]bool{}
	var (
		f     queries.PurchaseFilter
		last  time.Time
		pages int
	)
	for {
		rows, next, total := p.read(p.tenant, cust, f) // Limit 0: mặc định 50
		pages++
		if total != 600 {
			t.Fatalf("trang %d: total %d", pages, total)
		}
		for _, r := range rows {
			if pages > 1 && r.At.After(last) {
				t.Fatalf("trang %d: không mới nhất trước", pages)
			}
			seen[key{r.OrderID, r.VariantID}], last = true, r.At
		}
		if next == nil {
			break
		}
		parsed, ok := queries.ParsePurchaseCursor(next.String())
		if !ok || !parsed.At.Equal(next.At) || parsed.ID != next.ID {
			t.Fatalf("con trỏ đổi khi mã hóa: %+v → %+v", next, parsed)
		}
		f.Cursor = &parsed
	}
	if pages != 12 || len(seen) != 600 {
		t.Errorf("%d trang, %d dòng khác nhau", pages, len(seen))
	}
	if _, ok := queries.ParsePurchaseCursor("khong-phai"); ok {
		t.Error("con trỏ hỏng được nhận")
	}
}

// Khách đã gộp: hỏi bằng hồ sơ con hay gốc đều ra đơn của cả nhóm; số đơn khác nhau loại sale bằng delivered_count.
func TestCustomerPurchases_MergedGroup(t *testing.T) {
	t.Parallel()
	p := newPurchaseSeed(t)
	root, child := p.customer(), p.customer()
	dress := reportseed.Item{Variant: p.dress, Qty: 1, Price: 100000}
	p.order(root, p.delivered(p.at, dress))
	p.order(child, p.delivered(p.at.Add(time.Hour), dress, reportseed.Item{Variant: p.shirt, Qty: 1, Price: 150000}))
	p.order(child, reportseed.OrderSpec{Items: []reportseed.Item{dress}, History: p.path(p.at, "new")})
	p.exec("UPDATE customer.customers SET root_id = $2 WHERE id = $1", child, root)
	fromRoot, _, _ := p.read(p.tenant, root, queries.PurchaseFilter{})
	fromChild, _, _ := p.read(p.tenant, child, queries.PurchaseFilter{})
	if len(fromRoot) != 3 || !slices.Equal(fromRoot, fromChild) {
		t.Errorf("gốc %+v\ncon %+v", fromRoot, fromChild)
	}
}

// TestCustomerPurchases_CountMatchesStats: số đơn khác nhau loại sale bằng delivered_count do customer tính.
func TestCustomerPurchases_CountMatchesStats(t *testing.T) {
	t.Parallel()
	p := newPurchaseSeed(t)
	cust := p.customer()
	dress := reportseed.Item{Variant: p.dress, Qty: 2, Price: 100000}
	p.order(cust, p.delivered(p.at, dress, reportseed.Item{Variant: p.shirt, Qty: 1, Price: 150000}))
	o := p.delivered(p.at.Add(time.Hour), dress)
	o.Returns = []reportseed.ReturnSpec{p.returnSpec("partial_delivery", "requested", reportseed.ReturnLine{Qty: 1})}
	p.order(cust, o)
	p.order(cust, reportseed.OrderSpec{Items: []reportseed.Item{dress}, History: p.path(p.at, "new", "cancelled")})

	w := customer.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
	var delivered int
	if err := tenancy.WithTenant(t.Context(), p.staff.App, p.tenant, func(tx pgx.Tx) error {
		if err := w.RecomputeStats(t.Context(), tx, cust, p.at); err != nil {
			return err //nolint:wrapcheck // test
		}
		s, err := customer.StatsFor(t.Context(), tx, cust)
		delivered = s.DeliveredCount
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	rows, _, _ := p.read(p.tenant, cust, queries.PurchaseFilter{Type: queries.PurchaseSale})
	orders := map[uuid.UUID]bool{}
	for _, r := range rows {
		orders[r.OrderID] = true
	}
	if delivered != 2 || len(orders) != delivered {
		t.Errorf("%d đơn mua trong lịch sử, delivered_count %d", len(orders), delivered)
	}
}
