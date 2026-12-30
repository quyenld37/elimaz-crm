package queries_test

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/queries/orderview"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// groupOrder là một kiểu đơn của TestStatusGroup_CountEqualsList: các bước lịch sử, trạng thái vận đơn ("" không có),
// các cột sửa sau khi chèn, nhóm mong đợi.
type groupOrder struct {
	steps                      []string
	shipment, pending, packing string
	cancelReason, cancelKind   string
	viaCarrier                 bool
	group                      orderview.StatusGroup
}

// groupOrders: 24 kiểu đơn phủ đủ 18 nhãn, 4 loại hủy, đơn đang yêu cầu hủy.
func groupOrders() []groupOrder {
	const (
		none, fresh = orderview.StatusGroup(""), orderview.StatusGroupNew
		packing     = orderview.StatusGroupPacking
		shipping    = orderview.StatusGroupShipping
		back        = orderview.StatusGroupCancelledReturned
	)
	confirmed := []string{"new", "confirmed"}
	requested := []string{"new", "confirmed", "cancel_requested"}
	cancelled := []string{"new", "cancelled"}
	return []groupOrder{
		{steps: []string{"draft"}, group: none},
		{steps: []string{"new"}, group: fresh},
		{steps: []string{"new"}, pending: "discount_approval", group: fresh},
		{steps: []string{"new"}, pending: "awaiting_payment", group: fresh},
		{steps: []string{"new"}, pending: "awaiting_customer", group: none},
		{steps: []string{"new"}, pending: "out_of_stock", group: none},
		{steps: confirmed, group: packing},
		{steps: confirmed, packing: "picking", group: packing},
		{steps: confirmed, packing: "packed", group: packing},
		{steps: confirmed, shipment: "creating", group: packing},
		{steps: confirmed, packing: "packed", shipment: "awaiting_pickup", group: shipping},
		{steps: confirmed, packing: "packed", shipment: "shipping", group: shipping},
		{steps: confirmed, packing: "packed", shipment: "delivery_failed", group: none},
		{steps: confirmed, packing: "packed", shipment: "returning", group: back},
		{steps: requested, group: packing},
		{steps: requested, packing: "packed", shipment: "cancel_requested", group: shipping},
		{steps: requested, packing: "packed", shipment: "returning", group: back},
		{steps: cancelled, cancelReason: "customer_changed_mind", group: back},
		{steps: cancelled, cancelReason: "out_of_stock", cancelKind: "out_of_stock", group: none},
		{steps: cancelled, cancelReason: "draft_expired", group: back},
		{steps: cancelled, cancelReason: "payment_timeout", group: back},
		{steps: cancelled, cancelReason: "out_of_stock", viaCarrier: true, group: back},
		{steps: []string{"new", "confirmed", "delivered"}, shipment: "delivered", group: none},
		{steps: []string{"new", "confirmed", "returned"}, shipment: "returned", group: back},
	}
}

// groupSeed dựng đơn cho một người bán: mỗi kiểu của groupOrders hai đơn lúc 10:00 ngày 20/11 giờ Việt Nam, cộng đơn
// gây nhiễu. Trả số đơn mong đợi của từng nhóm trong ngày 20/11 (orderType ship).
type groupSeed struct {
	staff       *testkit.Staff
	tenant, own uuid.UUID
	seed        *reportseed.Seed
	item        []reportseed.Item
	want        map[orderview.StatusGroup]int64
}

func (g *groupSeed) add(t *testing.T, seller uuid.UUID, at time.Time, o groupOrder) uuid.UUID {
	t.Helper()
	spec := reportseed.OrderSpec{Seller: seller, Items: g.item}
	for i, to := range o.steps {
		spec.History = append(spec.History, reportseed.Step{To: to, At: at.Add(time.Duration(i) * time.Second)})
	}
	if o.shipment != "" {
		spec.Shipments = []reportseed.ShipmentSpec{{CarrierKey: "fake_a", Status: o.shipment, CreatedAt: at}}
	}
	id := g.seed.Order(spec)
	g.staff.Exec(t, g.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(),
			`UPDATE ord.orders SET pending_reason = $2, packing_status = COALESCE(NULLIF($3, ''), packing_status),
			   cancel_reason = NULLIF($4, ''), cancel_kind = NULLIF($5, ''), cancelled_via_carrier = $6 WHERE id = $1`,
			id, o.pending, o.packing, o.cancelReason, o.cancelKind, o.viaCarrier)
		return err //nolint:wrapcheck // test
	})
	return id
}

func newGroupSeed(t *testing.T) *groupSeed {
	t.Helper()
	s := testkit.OpenStaff(t)
	g := &groupSeed{staff: s, tenant: s.Tenant(t, "A"), want: map[orderview.StatusGroup]int64{}}
	g.seed = reportseed.New(t, s.Owner, g.tenant)
	g.own = g.seed.Own()
	g.item = []reportseed.Item{{Variant: g.seed.Variant(g.own, "Đầm", "D-S"), Qty: 1, Price: 100000}}
	day := time.Date(2026, 11, 20, 3, 0, 0, 0, time.UTC)
	for range 2 {
		for _, o := range groupOrders() {
			g.add(t, g.own, day, o)
			if o.group != "" {
				g.want[o.group]++
			}
		}
	}
	// Nhiễu: 23:30 ngày 19 giờ Việt Nam (ngoài kỳ), 00:10 ngày 20 (trong kỳ, còn là ngày 19 theo UTC), đơn đổi, đơn đã
	// xóa, đơn của người bán khác.
	fresh := groupOrder{steps: []string{"new"}}
	g.add(t, g.own, time.Date(2026, 11, 19, 16, 30, 0, 0, time.UTC), fresh)
	g.add(t, g.own, time.Date(2026, 11, 19, 17, 10, 0, 0, time.UTC), fresh)
	g.want[orderview.StatusGroupNew]++
	exchange := g.add(t, g.own, day, fresh)
	deleted := g.add(t, g.own, day, groupOrder{steps: []string{"new", "cancelled"}, cancelReason: "deleted"})
	g.staff.Exec(t, g.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), "UPDATE ord.orders SET order_type = 'exchange' WHERE id = $1", exchange); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), "UPDATE ord.orders SET deleted_at = now() WHERE id = $1", deleted)
		return err //nolint:wrapcheck // test
	})
	partner := g.seed.Seller("DOITAC", "partner")
	g.item = []reportseed.Item{{Variant: g.seed.Variant(partner, "Đầm đối tác", "P-S"), Qty: 1, Price: 100000}}
	g.add(t, partner, day, fresh)
	return g
}

// allPages đi hết các trang (5 đơn một trang) của OrderList theo f và trả mã đơn, không trùng.
func allPages(t *testing.T, tx pgx.Tx, f queries.OrderFilter) map[uuid.UUID]bool {
	t.Helper()
	out := map[uuid.UUID]bool{}
	var cursor queries.OrderCursor
	for {
		rows, next, err := queries.OrderList(t.Context(), tx, f, cursor, 5)
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range rows {
			if out[r.ID] {
				t.Fatalf("đơn %s lặp ở hai trang", r.Code)
			}
			out[r.ID] = true
		}
		if next == (queries.OrderCursor{}) {
			return out
		}
		cursor = next
	}
}

// Số theo nhóm trạng thái (plan TQ-2): số đếm của mỗi nhóm bằng số dòng đi hết các trang của danh sách lọc nhóm đó,
// cùng kỳ (ngày Việt Nam) và orderType; countOrders lọc theo nhóm cũng khớp; nhóm, loại đơn lạ → lỗi; tenant khác ra 0.
func TestStatusGroup_CountEqualsList(t *testing.T) {
	t.Parallel()
	g := newGroupSeed(t)
	vn := time.FixedZone("ICT", 7*3600)
	from, to := time.Date(2026, 11, 20, 0, 0, 0, 0, vn), time.Date(2026, 11, 21, 0, 0, 0, 0, vn)
	f := queries.OrderFilter{SellerID: g.own, CreatedFrom: &from, CreatedTo: &to, OrderType: "ship"}
	g.read(t, g.tenant, func(tx pgx.Tx) {
		g.checkGroups(t, tx, f)
		checkTypeFilters(t, tx, f)
	})
	g.read(t, g.staff.Tenant(t, "B"), func(tx pgx.Tx) {
		for group, n := range orderCounts(t, tx, f).StatusGroups {
			if n != 0 {
				t.Errorf("tenant B thấy nhóm %s = %d", group, n)
			}
		}
	})
}

func (g *groupSeed) read(t *testing.T, tenant uuid.UUID, fn func(tx pgx.Tx)) {
	t.Helper()
	if err := tenancy.WithTenant(t.Context(), g.staff.App, tenant, func(tx pgx.Tx) error {
		fn(tx)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}

func orderCounts(t *testing.T, tx pgx.Tx, f queries.OrderFilter) queries.OrderCountsResult {
	t.Helper()
	got, err := queries.OrderCounts(t.Context(), tx, f)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

// checkGroups: từng nhóm, số đếm = số dòng đi hết các trang = số mong đợi, cả khi đếm có lọc nhóm.
func (g *groupSeed) checkGroups(t *testing.T, tx pgx.Tx, f queries.OrderFilter) {
	t.Helper()
	counts := orderCounts(t, tx, f)
	if len(counts.StatusGroups) != len(orderview.StatusGroups()) {
		t.Errorf("số nhóm %d, muốn 4", len(counts.StatusGroups))
	}
	for _, group := range orderview.StatusGroups() {
		one := f
		one.StatusGroup = group
		rows := int64(len(allPages(t, tx, one)))
		if counts.StatusGroups[group] != g.want[group] || rows != g.want[group] {
			t.Errorf("nhóm %s: đếm %d, danh sách %d, muốn %d", group, counts.StatusGroups[group], rows, g.want[group])
		}
		filtered := orderCounts(t, tx, one)
		var total int64
		for _, n := range filtered.Labels {
			total += n
		}
		if total != rows || filtered.StatusGroups[group] != rows {
			t.Errorf("đếm lọc nhóm %s: tổng nhãn %d, nhóm %d, muốn %d", group, total, filtered.StatusGroups[group], rows)
		}
	}
}

// checkTypeFilters: orderType exchange chỉ ra đơn đổi; nhóm, loại đơn lạ → ErrInvalidOrderFilter.
func checkTypeFilters(t *testing.T, tx pgx.Tx, f queries.OrderFilter) {
	t.Helper()
	exchange := f
	exchange.OrderType = "exchange"
	if n := len(allPages(t, tx, exchange)); n != 1 {
		t.Errorf("đơn đổi: %d dòng, muốn 1", n)
	}
	for _, bad := range []queries.OrderFilter{
		{SellerID: f.SellerID, StatusGroup: "la"}, {SellerID: f.SellerID, OrderType: "la"},
	} {
		if _, err := queries.OrderCounts(t.Context(), tx, bad); !errors.Is(err, queries.ErrInvalidOrderFilter) {
			t.Errorf("bộ lọc lạ %+v: %v", bad, err)
		}
	}
}

// orderColumns là một tổ hợp cột của đơn và vận đơn hiện hành.
type orderColumns struct {
	axes         orderview.Axes
	reason, kind string
	via          bool
}

func drawOrderColumns(rt *rapid.T) orderColumns {
	draw := func(name string, values ...string) string { return rapid.SampledFrom(values).Draw(rt, name) }
	c := orderColumns{
		axes: orderview.Axes{
			Status:        draw("status", "draft", "new", "confirmed", "cancel_requested", "cancelled", "delivered", "returned"),
			PendingReason: draw("pending", "", "awaiting_customer", "out_of_stock", "discount_approval", "awaiting_payment"),
			PackingStatus: draw("packing", "none", "picking", "packed"),
			ShipmentStatus: draw("shipment", "", "creating", "awaiting_pickup", "shipping", "delivery_failed", "returning",
				"returned", "delivered", "cancel_requested", "cancelled"),
		},
		reason: draw("reason", "", "customer_changed_mind", "out_of_stock", "duplicate", "deleted", "draft_expired", "payment_timeout", "other"),
		kind:   draw("kind", "", "customer", "out_of_stock"),
		via:    rapid.Bool().Draw(rt, "via"),
	}
	c.axes.OrderType = draw("type", "ship", "exchange", "customer_return")
	if c.axes.Status == "cancel_requested" { // đơn trả không có vận đơn nên không có bước yêu cầu hủy
		c.axes.OrderType = "ship"
	}
	return c
}

func (c orderColumns) group() orderview.StatusGroup {
	cancelKind := ""
	if c.axes.Status == "cancelled" {
		cancelKind = string(orderview.CancelKindOf(c.kind, c.reason, c.via))
	}
	return orderview.StatusGroupOf(c.axes, cancelKind)
}

// condsOf trả điều kiện của từng khóa trong keys dưới dạng cột boolean không NULL.
func condsOf[K any](t *testing.T, keys []K, condOf func(K) (string, error)) []string {
	t.Helper()
	conds := make([]string, 0, len(keys))
	for _, k := range keys {
		cond, err := condOf(k)
		if err != nil {
			t.Fatal(err)
		}
		conds = append(conds, "COALESCE("+cond+", false)")
	}
	return conds
}

// selectOnColumns tính các biểu thức exprs trên một tổ hợp cột của đơn (o) và vận đơn (s) đưa vào bằng VALUES.
func selectOnColumns(exprs []string) string {
	return "SELECT " + strings.Join(exprs, ", ") + `
FROM (VALUES ($1::text, $2::text, $3::text, NULLIF($4::text, ''), NULLIF($5::text, ''), $6::boolean, $8::text))
  AS o (status, pending_reason, packing_status, cancel_reason, cancel_kind, cancelled_via_carrier, order_type),
  (VALUES (NULLIF($7::text, ''))) AS s (status)`
}

// Điều kiện SQL của nhóm trạng thái và orderview.StatusGroupOf cho cùng kết quả trên mọi tổ hợp cột của đơn và vận đơn
// (tính trên VALUES bằng PostgreSQL thật, không cần chèn đơn).
func TestStatusGroup_SQLMatchesGo(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	tenant, sql := s.Tenant(t, "A"), selectOnColumns(condsOf(t, orderview.StatusGroups(), queries.StatusGroupCond))
	rapid.Check(t, func(rt *rapid.T) {
		c := drawOrderColumns(rt)
		got := make([]bool, len(orderview.StatusGroups()))
		dest := make([]any, len(got))
		for i := range got {
			dest[i] = &got[i]
		}
		if err := tenancy.WithTenant(t.Context(), s.App, tenant, func(tx pgx.Tx) error {
			return tx.QueryRow(t.Context(), sql, c.axes.Status, c.axes.PendingReason, c.axes.PackingStatus, c.reason, c.kind,
				c.via, c.axes.ShipmentStatus, c.axes.OrderType).Scan(dest...)
		}); err != nil {
			rt.Fatal(err)
		}
		for i, group := range orderview.StatusGroups() {
			if got[i] != (group == c.group()) {
				rt.Fatalf("nhóm %s: SQL %v, StatusGroupOf %q (%+v)", group, got[i], c.group(), c)
			}
		}
	})
}
