package reporting_test

import (
	"fmt"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// Báo cáo chiết khấu (Task 578, N5): số golden dựng bằng reportseed + các UPDATE của chủ bảng (mã giảm giá, chiến dịch
// web), vì reportseed chỉ biết giảm tay cả đơn.

const discDay = "2026-11-03"

type discountsEnv struct {
	carriersEnv
	skus *atomic.Int64
}

func newDiscountsEnv(t *testing.T) discountsEnv {
	return discountsEnv{newCarriersEnv(t), new(atomic.Int64)}
}

func (e discountsEnv) report(t *testing.T, u identity.AuthUser, from, to string) reporting.DiscountsReport {
	t.Helper()
	params := &reporting.DiscountsParams{PeriodParams: reporting.PeriodParams{From: from, To: to}}
	res, runErr := e.run.Run(t.Context(), u, reporting.KeyDiscounts, params)
	r, isReport := res.(reporting.DiscountsReport)
	if runErr != nil || !isReport {
		t.Fatalf("chiết khấu %s – %s: lỗi %v, kết quả kiểu %T", from, to, runErr, res)
	}
	if r.Status != "ready" {
		t.Errorf("trạng thái %q, mong ready", r.Status)
	}
	if got := [2]string{r.Period.FromDay, r.Period.ToDay}; got != [2]string{from, to} {
		t.Errorf("kỳ trả về %v, mong %s – %s", got, from, to)
	}
	return r
}

// coupon tạo mã (nếu chưa có) của tenant và trả mã.
func (e discountsEnv) coupon(t *testing.T, code, name string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `INSERT INTO promotion.coupons (tenant_id, code, name, discount_kind, value, valid_from, valid_to, created_by)
			VALUES ($1, $2, $3, 'fixed', 1000, now() - interval '1 year', now() + interval '1 year', $4)
			ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
			e.tenant, code, name, uuid.New()).Scan(&id)
	})
	return id
}

// campaign tạo chiến dịch web của người bán own.
func (e discountsEnv) campaign(t *testing.T, name string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `INSERT INTO promotion.web_campaigns (tenant_id, seller_id, name, percent, scope, starts_at, ends_at, created_by)
			VALUES ($1, $2, $3, 10, 'all', now() - interval '1 year', now() + interval '1 year', $4) RETURNING id`,
			e.tenant, e.seed.Own(), name, uuid.New()).Scan(&id)
	})
	return id
}

// applyCoupon ghi mã giảm giá d đồng lên đơn (đơn một dòng): lượt dùng active, coupon_discount, phân bổ vào dòng.
func (e discountsEnv) applyCoupon(t *testing.T, order, coupon uuid.UUID, d int64) {
	t.Helper()
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		ctx := t.Context()
		var cust uuid.UUID
		if err := tx.QueryRow(ctx, `SELECT customer_id FROM ord.orders WHERE id = $1`, order).Scan(&cust); err != nil {
			return err //nolint:wrapcheck // test
		}
		for _, q := range []string{
			`UPDATE ord.orders SET coupon_discount = $2, discount_total = discount_total + $2, grand_total = grand_total - $2, cod_amount = cod_amount - $2 WHERE id = $1`,
			`UPDATE ord.order_items SET allocated_order_discount = allocated_order_discount + $2, net_amount = net_amount - $2 WHERE order_id = $1 AND position = 1`,
		} {
			if _, err := tx.Exec(ctx, q, order, d); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		_, err := tx.Exec(ctx, `INSERT INTO promotion.coupon_redemptions (tenant_id, coupon_id, order_id, customer_id, discount, status)
			VALUES ($1, $2, $3, $4, $5, 'active')`, e.tenant, coupon, order, cust, d)
		return err //nolint:wrapcheck // test
	})
}

// applyCampaign ghi giảm d đồng của chiến dịch lên dòng position của đơn.
func (e discountsEnv) applyCampaign(t *testing.T, order, campaign uuid.UUID, position int, d int64) {
	t.Helper()
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		ctx := t.Context()
		if _, err := tx.Exec(ctx, `UPDATE ord.order_items SET line_discount = $2, net_amount = net_amount - $2, web_campaign_id = $4,
			web_campaign_revision = 1, web_campaign_percent = 10, web_campaign_discount = $2 WHERE order_id = $1 AND position = $3`,
			order, d, position, campaign); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(ctx, `UPDATE ord.orders SET line_discount_total = line_discount_total + $2, discount_total = discount_total + $2,
			grand_total = grand_total - $2, cod_amount = cod_amount - $2 WHERE id = $1`, order, d)
		return err //nolint:wrapcheck // test
	})
}

type discOrder struct {
	page  uuid.UUID
	items []int64 // giá từng dòng, số lượng 1
	manua int64   // giảm tay cả đơn
	to    string  // trạng thái cuối
	day   string
	owner uuid.UUID // người bán; rỗng → own
}

func (e discountsEnv) order(t *testing.T, o discOrder) uuid.UUID {
	t.Helper()
	day := o.day
	if day == "" {
		day = discDay
	}
	at, err := time.Parse("2006-01-02T15:04", day+"T05:00") // 12:00 giờ VN
	if err != nil {
		t.Fatal(err)
	}
	seller := o.owner
	if seller == uuid.Nil {
		seller = e.seed.Own()
	}
	spec := reportseed.OrderSpec{Seller: seller, Page: o.page, Discount: o.manua}
	for _, p := range o.items {
		n := e.skus.Add(1)
		v := e.seed.Variant(seller, fmt.Sprintf("Mẫu %d", n), fmt.Sprintf("DK%d", n))
		spec.Items = append(spec.Items, reportseed.Item{Variant: v, Qty: 1, Price: p})
	}
	to := o.to
	if to == "" {
		to = "confirmed"
	}
	spec.History = []reportseed.Step{{To: "new", At: at}, {To: to, At: at.Add(time.Minute)}}
	return e.seed.Order(spec)
}

// discScenario: năm đơn ngày 03/11 + các đơn phải bị loại (hủy, ngày khác, người bán khác).
func (e discountsEnv) discScenario(t *testing.T) (p1, p2 uuid.UUID) {
	t.Helper()
	p1, p2 = e.seed.Page("P1"), e.seed.Page("P2")
	tet := e.coupon(t, "TET10", "Tết 10%")
	a, b := e.campaign(t, "Cuối tuần"), e.campaign(t, "Xả kho")
	o1 := e.order(t, discOrder{page: p1, items: []int64{200_000}})
	e.applyCoupon(t, o1, tet, 20_000)
	o2 := e.order(t, discOrder{page: p1, items: []int64{300_000}, manua: 10_000})
	e.applyCoupon(t, o2, tet, 30_000)
	o3 := e.order(t, discOrder{page: p2, items: []int64{100_000}})
	e.applyCampaign(t, o3, a, 1, 20_000)
	o4 := e.order(t, discOrder{page: p2, items: []int64{200_000, 200_000}})
	e.applyCampaign(t, o4, a, 1, 20_000)
	e.applyCampaign(t, o4, b, 2, 30_000)
	e.order(t, discOrder{page: p2, items: []int64{100_000}}) // O5: không giảm
	// Bị loại: đơn hủy, đơn ngày khác, đơn của người bán khác (cùng mã giảm giá).
	o6 := e.order(t, discOrder{page: p1, items: []int64{500_000}, to: "cancelled"})
	e.applyCoupon(t, o6, tet, 50_000)
	o7 := e.order(t, discOrder{page: p1, items: []int64{500_000}, day: "2026-11-04"})
	e.applyCoupon(t, o7, tet, 60_000)
	partner := e.seed.Seller("PARTNER", "partner")
	o8 := e.order(t, discOrder{page: p1, items: []int64{500_000}, owner: partner})
	e.applyCoupon(t, o8, tet, 70_000)
	return p1, p2
}

func discRow(t *testing.T, r reporting.DiscountsReport, kind, name string) reporting.DiscountRow {
	t.Helper()
	for _, row := range r.Rows {
		if row.Kind == kind && row.Name == name {
			return row
		}
	}
	t.Fatalf("không có dòng %s %q trong %+v", kind, name, r.Rows)
	return reporting.DiscountRow{}
}

func expectDisc(t *testing.T, name string, got reporting.DiscountRow, orders, discount, goods int64, rate *int32, avg *int64) {
	t.Helper()
	same32 := (got.RateBp == nil) == (rate == nil) && (rate == nil || *got.RateBp == *rate)
	same64 := (got.AvgDiscount == nil) == (avg == nil) && (avg == nil || *got.AvgDiscount == *avg)
	if got.Orders != orders || got.Discount != discount || got.Goods != goods || !same32 || !same64 {
		t.Errorf("%s: được %+v, mong đơn %d giảm %d tiền hàng %d tỷ lệ %v TB %v", name, got, orders, discount, goods, rate, avg)
	}
}

// Kịch bản golden: mã Tết 10% 2 đơn 50.000; chiến dịch Cuối tuần 2 đơn 40.000, Xả kho 1 đơn 30.000; giảm tay 1 đơn
// 10.000. Tổng 130.000 / tiền hàng 1.100.000 (5 đơn, 4 đơn có giảm) = 11,81% làm tròn xuống (1181).
func TestDiscountsGolden(t *testing.T) {
	t.Parallel()
	e := newDiscountsEnv(t)
	e.discScenario(t)
	r := e.report(t, e.salesUser(), discDay, discDay)

	if len(r.Rows) != 4 {
		t.Fatalf("số dòng %d, mong 4: %+v", len(r.Rows), r.Rows)
	}
	// Thứ tự: mã giảm giá, chiến dịch (giảm nhiều trước), giảm tay.
	for i, k := range []string{"coupon", "campaign", "campaign", "manual"} {
		if r.Rows[i].Kind != k {
			t.Errorf("dòng %d loại %q, mong %q", i, r.Rows[i].Kind, k)
		}
	}
	if r.Rows[1].Name != "Cuối tuần" || r.Rows[2].Name != "Xả kho" {
		t.Errorf("thứ tự chiến dịch: %q, %q", r.Rows[1].Name, r.Rows[2].Name)
	}
	tet := discRow(t, r, "coupon", "Tết 10%")
	if tet.Key != "TET10" {
		t.Errorf("khóa mã %q, mong TET10", tet.Key)
	}
	expectDisc(t, "TET10", tet, 2, 50_000, 500_000, p32(1000), p64(25_000))
	expectDisc(t, "Cuối tuần", discRow(t, r, "campaign", "Cuối tuần"), 2, 40_000, 500_000, p32(800), p64(20_000))
	expectDisc(t, "Xả kho", discRow(t, r, "campaign", "Xả kho"), 1, 30_000, 400_000, p32(750), p64(30_000))
	expectDisc(t, "giảm tay", discRow(t, r, "manual", ""), 1, 10_000, 300_000, p32(333), p64(10_000))

	var sum int64
	for _, row := range r.Rows {
		sum += row.Discount
	}
	tot := r.Totals
	if tot.Orders != 5 || tot.DiscountedOrders != 4 || tot.Goods != 1_100_000 || tot.Discount != 130_000 || sum != tot.Discount {
		t.Errorf("tổng %+v (tổng các dòng %d), mong 5 đơn, 4 đơn có giảm, tiền hàng 1.100.000, giảm 130.000", tot, sum)
	}
	if tot.RateBp == nil || *tot.RateBp != 1181 {
		t.Errorf("tỷ lệ tổng %v, mong 1181 (làm tròn xuống)", tot.RateBp)
	}
}

// Người chỉ có Page P1 chỉ thấy đơn của P1 (O1, O2); không phạm vi nào → rỗng.
func TestDiscountsPageScope(t *testing.T) {
	t.Parallel()
	e := newDiscountsEnv(t)
	p1, p2 := e.discScenario(t)
	r := e.report(t, e.salesUser(p1), discDay, discDay)
	if len(r.Rows) != 2 {
		t.Fatalf("P1: số dòng %d, mong 2 (mã, giảm tay): %+v", len(r.Rows), r.Rows)
	}
	expectDisc(t, "P1 TET10", discRow(t, r, "coupon", "Tết 10%"), 2, 50_000, 500_000, p32(1000), p64(25_000))
	expectDisc(t, "P1 giảm tay", discRow(t, r, "manual", ""), 1, 10_000, 300_000, p32(333), p64(10_000))
	if r.Totals.Orders != 2 || r.Totals.Discount != 60_000 || r.Totals.Goods != 500_000 {
		t.Errorf("P1 tổng %+v", r.Totals)
	}
	r2 := e.report(t, e.salesUser(p2), discDay, discDay)
	if len(r2.Rows) != 2 || r2.Totals.Orders != 3 || r2.Totals.Discount != 70_000 {
		t.Errorf("P2: %+v", r2)
	}
	none := e.report(t, identity.AuthUser{TenantID: e.tenant}, discDay, discDay)
	if len(none.Rows) != 0 || none.Totals.Orders != 0 || none.Totals.RateBp != nil {
		t.Errorf("không phạm vi: %+v", none)
	}
}

// Tenant khác không thấy dữ liệu; kỳ không có đơn → không dòng, tỷ lệ nil.
func TestDiscountsTenantAndEmpty(t *testing.T) {
	t.Parallel()
	e := newDiscountsEnv(t)
	e.discScenario(t)
	other := e.staff.Tenant(t, "b")
	seedB := reportseed.New(t, e.staff.Owner, other)
	seedB.Own()
	u := identity.AuthUser{TenantID: other, UserID: uuid.New(), Grants: []identity.Grant{{Permission: "report.sales.read", Scope: identity.Scope{Type: identity.ScopeAll}}}}
	if r := e.report(t, u, discDay, discDay); len(r.Rows) != 0 || r.Totals.Orders != 0 {
		t.Errorf("tenant khác thấy dữ liệu: %+v", r)
	}
	r := e.report(t, e.salesUser(), "2026-10-01", "2026-10-01")
	if len(r.Rows) != 0 || r.Totals.Orders != 0 || r.Totals.Goods != 0 || r.Totals.Discount != 0 || r.Totals.RateBp != nil {
		t.Errorf("kỳ rỗng: %+v", r)
	}
}

// Chiến dịch đã xóa vẫn có dòng (tên rỗng, khóa là mã chiến dịch); lượt dùng mã đã trả không tính.
func TestDiscountsDeletedCampaignAndReleasedCoupon(t *testing.T) {
	t.Parallel()
	e := newDiscountsEnv(t)
	e.discScenario(t)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), `UPDATE promotion.web_campaigns SET deleted_at = now() WHERE name = 'Xả kho'`); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), `UPDATE promotion.coupon_redemptions SET status = 'released', released_at = now(), release_reason = 'order_cancelled'
			WHERE discount = 30000`)
		return err //nolint:wrapcheck // test
	})
	r := e.report(t, e.salesUser(), discDay, discDay)
	del := discRow(t, r, "campaign", "")
	if del.Key == "" || del.Orders != 1 || del.Discount != 30_000 {
		t.Errorf("chiến dịch đã xóa: %+v", del)
	}
	// Lượt 30.000 (đơn O2) đã trả: dòng mã chỉ còn đơn O1 (20.000).
	expectDisc(t, "TET10 sau trả", discRow(t, r, "coupon", "Tết 10%"), 1, 20_000, 200_000, p32(1000), p64(20_000))
}

func TestDiscountsParams(t *testing.T) {
	t.Parallel()
	e := newDiscountsEnv(t)
	if _, err := e.run.Run(t.Context(), e.salesUser(), reporting.KeyDiscounts, &reporting.DiscountsParams{}); err == nil {
		t.Error("thiếu kỳ mà không lỗi")
	}
}
