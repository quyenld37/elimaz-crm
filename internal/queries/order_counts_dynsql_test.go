package queries_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/files/filestest"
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

// Số đếm theo nhãn (Task 576): mỗi nhãn bằng đúng số dòng của OrderList lọc nhãn đó (cùng bộ lọc), đủ 17 nhãn, tổng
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

// Ảnh món (Task 576): tối đa 2 dòng đầu theo position; ảnh cùng màu với biến thể trước ảnh đứng đầu; dòng của mẫu
// không ảnh thì bỏ; LineCount là số dòng; đơn của người bán khác không có kết quả.
func TestOrderLineThumbs(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	three := c.seed.Order(reportseed.OrderSpec{Items: []reportseed.Item{
		{Variant: c.dress, Qty: 2, Price: 100000}, {Variant: c.shirt, Qty: 1, Price: 50000}, {Variant: c.dress2, Qty: 1, Price: 100000},
	}, History: []reportseed.Step{{To: "new", At: c.at}}})
	noImage := c.seed.Order(reportseed.OrderSpec{
		Items:   []reportseed.Item{{Variant: c.shirt, Qty: 1, Price: 50000}},
		History: []reportseed.Step{{To: "new", At: c.at}},
	})
	var black, sameColor uuid.UUID
	c.staff.Exec(t, c.tenant, func(tx pgx.Tx) error {
		var product uuid.UUID
		if err := tx.QueryRow(t.Context(), "SELECT product_id FROM catalog.variants WHERE id = $1", c.dress).Scan(&product); err != nil {
			return err //nolint:wrapcheck // test
		}
		for _, img := range []struct {
			dst   *uuid.UUID
			color string
			pos   int
		}{{&black, "Đen", 1}, {&sameColor, "Mặc định", 2}} {
			f := filestest.Image(t, tx, c.tenant, "product_image")
			if err := tx.QueryRow(t.Context(), `INSERT INTO catalog.product_images (tenant_id, product_id, file_id, position, color)
				VALUES ($1, $2, $3, $4, $5) RETURNING id`, c.tenant, product, f, img.pos, img.color).Scan(img.dst); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		got, err := queries.OrderLineThumbs(t.Context(), tx, c.own, []uuid.UUID{three, noImage, c.partnerOrder})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if l := got[three]; l.LineCount != 3 || len(l.Thumbs) != 1 || l.Thumbs[0].ImageID != sameColor {
			t.Errorf("đơn 3 dòng: %+v (ảnh cùng màu %s, ảnh đầu %s)", l, sameColor, black)
		}
		if l := got[noImage]; l.LineCount != 1 || len(l.Thumbs) != 0 {
			t.Errorf("đơn không ảnh: %+v", l)
		}
		if _, ok := got[c.partnerOrder]; ok || len(got) != 2 {
			t.Errorf("đơn của người bán khác có trong kết quả: %v", got)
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
