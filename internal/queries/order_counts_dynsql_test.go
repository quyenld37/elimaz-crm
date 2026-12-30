package queries_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/queries/orderview"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// countSeed: tenant A có đơn của người bán own ở mọi nhóm nhãn (nháp, mới, chờ duyệt giảm, xác nhận, đang gửi hãng,
// đang chuyển, hủy, thành công, hoàn) và một đơn của người bán khác; trả staff, tenant A, người bán own.
type countSeed struct {
	staff        *testkit.Staff
	tenant, own  uuid.UUID
	seed         *reportseed.Seed
	dress, shirt uuid.UUID // biến thể (mẫu "Đầm", "Áo")
	dress2       uuid.UUID // biến thể thứ hai của mẫu "Đầm"
	webOrder     uuid.UUID
	partnerOrder uuid.UUID
	at           time.Time
}

func newCountSeed(t *testing.T) *countSeed {
	t.Helper()
	s := testkit.OpenStaff(t)
	c := &countSeed{staff: s, tenant: s.Tenant(t, "A"), at: time.Date(2026, 11, 20, 3, 0, 0, 0, time.UTC)}
	c.seed = reportseed.New(t, s.Owner, c.tenant)
	c.own = c.seed.Own()
	c.dress, c.shirt = c.seed.Variant(c.own, "Đầm", "D-S"), c.seed.Variant(c.own, "Áo", "A-S")
	c.dress2 = c.seed.Variant(c.own, "Đầm", "D-M")
	step := func(to ...string) []reportseed.Step {
		h := make([]reportseed.Step, 0, len(to))
		for i, s := range to {
			h = append(h, reportseed.Step{To: s, At: c.at.Add(time.Duration(i) * time.Minute)})
		}
		return h
	}
	item := []reportseed.Item{{Variant: c.dress, Qty: 1, Price: 100000}}
	ship := func(st string) []reportseed.ShipmentSpec {
		return []reportseed.ShipmentSpec{{CarrierKey: "fake_a", Status: st, CreatedAt: c.at}}
	}
	for _, o := range []reportseed.OrderSpec{
		{Items: item, History: step("draft")},
		{Items: item, History: step("new")},
		{Items: item, History: step("new", "confirmed")},
		{Items: item, History: step("new", "confirmed"), Shipments: ship("creating")},
		{Items: item, History: step("new", "confirmed"), Shipments: ship("shipping")},
		{Items: item, History: step("new", "cancelled")},
		{Items: item, History: step("new", "confirmed", "delivered"), Shipments: ship("delivered")},
		{Items: item, History: step("new", "confirmed", "returned"), Shipments: ship("returned")},
	} {
		c.seed.Order(o)
	}
	disc := c.seed.Order(reportseed.OrderSpec{Items: item, History: step("new")})
	c.webOrder = c.seed.Order(reportseed.OrderSpec{Items: item, History: step("new"), Channel: "web"})
	s.Exec(t, c.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE ord.orders SET pending_reason = 'discount_approval' WHERE id = $1", disc)
		return err //nolint:wrapcheck // test
	})
	partner := c.seed.Seller("DOITAC", "partner")
	pv := c.seed.Variant(partner, "Đầm đối tác", "P-S")
	c.partnerOrder = c.seed.Order(reportseed.OrderSpec{
		Seller: partner, Items: []reportseed.Item{{Variant: pv, Qty: 1, Price: 100000}}, History: step("new"),
	})
	return c
}

func (c *countSeed) read(t *testing.T, tenant uuid.UUID, fn func(tx pgx.Tx) error) {
	t.Helper()
	if err := tenancy.WithTenant(t.Context(), c.staff.App, tenant, fn); err != nil {
		t.Fatal(err)
	}
}

// labelCounts đếm nhãn đơn của người bán own theo f (thêm SellerID); lỗi làm test đỏ.
func (c *countSeed) labelCounts(t *testing.T, tx pgx.Tx, f queries.OrderFilter) map[orderview.LabelKey]int64 {
	t.Helper()
	f.SellerID = c.own
	got, err := queries.OrderLabelCounts(t.Context(), tx, f)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

// listLen là số dòng của OrderList của người bán own theo f (thêm SellerID, tối đa 100).
func (c *countSeed) listLen(t *testing.T, tx pgx.Tx, f queries.OrderFilter) int64 {
	t.Helper()
	f.SellerID = c.own
	rows, _, err := queries.OrderList(t.Context(), tx, f, queries.OrderCursor{}, 100)
	if err != nil {
		t.Fatal(err)
	}
	return int64(len(rows))
}

// Số đếm theo nhãn (Task 576): mỗi nhãn bằng đúng số dòng của OrderList lọc nhãn đó (cùng bộ lọc), đủ 18 nhãn, tổng
// bằng danh sách không lọc; bộ lọc khác (kênh) áp như danh sách; đơn của người bán khác, tenant khác không tính.
func TestOrderLabelCounts(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	want := map[orderview.LabelKey]int64{
		orderview.LabelDraft: 1, orderview.LabelNew: 2, orderview.LabelAwaitingDiscountApproval: 1,
		orderview.LabelConfirmed: 1, orderview.LabelSending: 1, orderview.LabelShipping: 1, orderview.LabelCancelled: 1,
		orderview.LabelDelivered: 1, orderview.LabelReturned: 1,
	}
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		got := c.labelCounts(t, tx, queries.OrderFilter{})
		if len(got) != len(orderview.Labels()) {
			t.Errorf("số nhãn %d, muốn %d", len(got), len(orderview.Labels()))
		}
		var total int64
		for _, l := range orderview.Labels() {
			total += got[l]
			if n := c.listLen(t, tx, queries.OrderFilter{Labels: []orderview.LabelKey{l}}); got[l] != want[l] || n != got[l] {
				t.Errorf("nhãn %s: đếm %d, danh sách %d dòng, muốn %d", l, got[l], n, want[l])
			}
		}
		if n := c.listLen(t, tx, queries.OrderFilter{}); total != n || total != 10 {
			t.Errorf("tổng %d, danh sách %d, muốn 10", total, n)
		}
		web := c.labelCounts(t, tx, queries.OrderFilter{Channels: []string{"web"}, Labels: []orderview.LabelKey{orderview.LabelDraft}})
		if web[orderview.LabelNew] != 1 || web[orderview.LabelDraft] != 0 {
			t.Errorf("lọc kênh web (nhãn của bộ lọc bỏ qua): %v", web)
		}
		if _, err := queries.OrderLabelCounts(t.Context(), tx, queries.OrderFilter{}); err == nil {
			t.Error("thiếu người bán phải lỗi")
		}
		return nil
	})
	c.checkOtherTenant(t)
}

// Đơn chờ khách chuyển khoản (TT-2) đếm ở nhãn riêng, không còn ở Mới; số đếm bằng danh sách lọc nhãn đó, tổng không đổi.
func TestCountOrders_AwaitingPayment(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	c.staff.ExecSQL(t, c.tenant, "UPDATE ord.orders SET pending_reason = 'awaiting_payment' WHERE id = $1", c.webOrder)
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		got := c.labelCounts(t, tx, queries.OrderFilter{})
		for l, want := range map[orderview.LabelKey]int64{orderview.LabelAwaitingPayment: 1, orderview.LabelNew: 1} {
			if n := c.listLen(t, tx, queries.OrderFilter{Labels: []orderview.LabelKey{l}}); got[l] != want || n != want {
				t.Errorf("nhãn %s: đếm %d, danh sách %d, muốn %d", l, got[l], n, want)
			}
		}
		var total int64
		for _, n := range got {
			total += n
		}
		if total != 10 {
			t.Errorf("tổng %d, muốn 10", total)
		}
		return nil
	})
}

// checkOtherTenant: tenant B (không có đơn) đếm theo người bán own của A ra mọi nhãn 0.
func (c *countSeed) checkOtherTenant(t *testing.T) {
	t.Helper()
	c.read(t, c.staff.Tenant(t, "B"), func(tx pgx.Tx) error {
		for l, n := range c.labelCounts(t, tx, queries.OrderFilter{}) {
			if n != 0 {
				t.Errorf("tenant B thấy nhãn %s = %d", l, n)
			}
		}
		return nil
	})
}

// Dòng sản phẩm của danh sách (PR 4 của plan đơn hàng máy chủ): mỗi đơn tối đa perOrder dòng đầu theo position, đủ
// số lượng, đơn giá, tên, SKU đã chụp; LineCount là tổng số dòng dù đã cắt; ảnh cùng màu với biến thể trước ảnh đứng
// đầu, dòng của mẫu không ảnh thì Thumb nil (Task 576); đơn
// của người bán khác không có kết quả; danh sách đơn rỗng → rỗng.
func TestOrderLineRows(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	three := c.threeLineOrder()
	noImage := c.seed.Order(reportseed.OrderSpec{
		Items:   []reportseed.Item{{Variant: c.shirt, Qty: 1, Price: 50000}},
		History: []reportseed.Step{{To: "new", At: c.at}},
	})
	_, sameColor := c.productImages(t, c.dress)
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		got, err := queries.OrderLineRows(t.Context(), tx, c.own, []uuid.UUID{three, noImage, c.partnerOrder}, queries.MaxListLines)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		l := got[three]
		if _, ok := got[c.partnerOrder]; ok || len(got) != 2 || l.LineCount != 3 || len(l.Lines) != 3 {
			t.Fatalf("đơn 3 dòng: %+v (kết quả %d đơn)", l, len(got))
		}
		if l := got[noImage]; l.LineCount != 1 || len(l.Lines) != 1 || l.Lines[0].Thumb != nil {
			t.Errorf("đơn của mẫu không ảnh: %+v", l)
		}
		if a, b := l.Lines[0], l.Lines[1]; a.Quantity != 2 || a.UnitPrice != 100000 || a.LineDiscount != 0 || a.Name == "" ||
			a.SKU == "" || a.Thumb == nil || a.Thumb.ImageID != sameColor || b.Quantity != 1 || b.UnitPrice != 50000 ||
			b.Thumb != nil {
			t.Errorf("dòng 1, 2: %+v, %+v (ảnh cùng màu %s)", a, b, sameColor)
		}
		capped, err := queries.OrderLineRows(t.Context(), tx, c.own, []uuid.UUID{three}, 2)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if l := capped[three]; l.LineCount != 3 || len(l.Lines) != 2 || l.Lines[1].UnitPrice != 50000 {
			t.Errorf("cắt 2 dòng: %+v", l)
		}
		none, err := queries.OrderLineRows(t.Context(), tx, c.own, nil, queries.MaxListLines)
		if err != nil || len(none) != 0 {
			t.Errorf("không đơn: %v, %v", none, err)
		}
		return nil
	})
}

// Tiền hàng của đơn đã giao (Task 576, doanh số mang về của mã): chỉ đơn delivered, tiền hàng sau giảm; đơn chưa giao,
// đơn của người bán khác không có khóa.
func TestDeliveredGoods(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	mk := func(price, discount int64, steps ...string) uuid.UUID {
		h := []reportseed.Step{{To: "new", At: c.at}}
		for _, s := range steps {
			h = append(h, reportseed.Step{To: s, At: c.at})
		}
		return c.seed.Order(reportseed.OrderSpec{
			Items: []reportseed.Item{{Variant: c.dress, Qty: 1, Price: price}}, Discount: discount, History: h,
		})
	}
	done, open := mk(500000, 50000, "confirmed", "delivered"), mk(300000, 0, "confirmed")
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		got, err := queries.DeliveredGoods(t.Context(), tx, c.own, []uuid.UUID{done, open, c.partnerOrder})
		if err == nil && (len(got) != 1 || got[done] != 450000) {
			t.Errorf("tiền hàng đơn đã giao: %v", got)
		}
		return err //nolint:wrapcheck // test
	})
}
