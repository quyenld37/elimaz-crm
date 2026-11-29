package promotion_test

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/promotion"
)

// stateCoupon ghi bằng chủ bảng một mã có hạn [from, to), lượt (maxUses nil: không giới hạn), đã dùng used, trạng thái
// status; trả mã (code).
func (e *env) stateCoupon(from, to time.Time, maxUses *int32, used int32, status string) string {
	e.t.Helper()
	code := "ST" + strings.ToUpper(uuid.NewString()[:8])
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), `INSERT INTO promotion.coupons
			(tenant_id, code, name, discount_kind, value, min_subtotal, channels, max_uses, used_count, valid_from,
			 valid_to, status, created_by)
			VALUES (current_setting('app.tenant_id')::uuid, $1, 'Mã tình trạng', 'fixed', 10000, 0, '{}', $2, $3, $4, $5,
			        $6, $7)`, code, maxUses, used, from, to, status, e.user)
		return err //nolint:wrapcheck // test
	})
	return code
}

// Tình trạng tính lúc đọc (Task 576): ranh giới valid_from (đúng mốc là đang chạy), valid_to (đúng mốc là kết thúc),
// hết lượt, dưới 10% lượt; số đếm của từng tình trạng bằng đúng số dòng của ListCoupons cùng state; tenant khác 0.
func TestCouponStates(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	now := time.Date(2026, 11, 29, 3, 0, 0, 0, time.UTC)
	h := time.Hour
	want := map[string][]string{}
	add := func(code string, states ...string) {
		for _, s := range states {
			want[s] = append(want[s], code)
		}
	}
	add(e.stateCoupon(now, now.Add(h), nil, 0, promotion.StatusActive), promotion.CouponStateRunning)
	add(e.stateCoupon(now.Add(-h), now.Add(h), ptr(int32(100)), 90, promotion.StatusActive), promotion.CouponStateRunning) // còn 10%: chưa "sắp hết"
	add(e.stateCoupon(now.Add(-h), now.Add(h), ptr(int32(100)), 91, promotion.StatusActive), promotion.CouponStateRunning,
		promotion.CouponStateNearlyUsedUp)
	add(e.stateCoupon(now.Add(-h), now.Add(h), ptr(int32(1)), 0, promotion.StatusActive), promotion.CouponStateRunning) // 1 lượt, chưa dùng
	add(e.stateCoupon(now.Add(time.Second), now.Add(h), nil, 0, promotion.StatusActive), promotion.CouponStateUpcoming)
	add(e.stateCoupon(now.Add(-h), now, nil, 0, promotion.StatusActive), promotion.CouponStateEnded)
	add(e.stateCoupon(now.Add(-h), now.Add(h), ptr(int32(5)), 5, promotion.StatusActive), promotion.CouponStateEnded)
	add(e.stateCoupon(now.Add(-h), now.Add(h), nil, 0, promotion.StatusDisabled), promotion.CouponStateDisabled)
	add(e.stateCoupon(now.Add(h), now.Add(2*h), nil, 0, promotion.StatusDisabled), promotion.CouponStateDisabled)

	var c promotion.CouponCounts
	if err := e.app(func(tx pgx.Tx) (err error) {
		c, err = promotion.CountCoupons(t.Context(), tx, now)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	cells := map[string]int{
		promotion.CouponStateRunning: c.Running, promotion.CouponStateUpcoming: c.Upcoming,
		promotion.CouponStateNearlyUsedUp: c.NearlyUsedUp, promotion.CouponStateEnded: c.Ended,
		promotion.CouponStateDisabled: c.Disabled,
	}
	if c.Total != 9 || c.Running+c.Upcoming+c.Ended+c.Disabled != c.Total {
		t.Errorf("tổng %+v", c)
	}
	for _, s := range promotion.CouponStates() {
		if cells[s] != len(want[s]) {
			t.Errorf("số %s = %d, muốn %d", s, cells[s], len(want[s]))
		}
		got, _ := e.listCodes(promotion.CouponFilter{State: s, Now: now, Limit: 50})
		if strings.Join(sorted(got), ",") != strings.Join(sorted(want[s]), ",") {
			t.Errorf("ListCoupons(%s) = %v, muốn %v", s, got, want[s])
		}
	}
	if err := e.app(func(tx pgx.Tx) error {
		_, _, err := promotion.ListCoupons(t.Context(), tx, promotion.CouponFilter{State: "soon", Now: now, Limit: 10})
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, promotion.ErrInvalidInput) {
		t.Errorf("tình trạng lạ: %v", err)
	}
	other := e.staff.Tenant(t, "B")
	e.staff.Exec(t, other, func(tx pgx.Tx) error {
		oc, err := promotion.CountCoupons(t.Context(), tx, now)
		if err == nil && oc != (promotion.CouponCounts{}) {
			t.Errorf("tenant B: %+v", oc)
		}
		return err //nolint:wrapcheck // test
	})
}

func sorted(s []string) []string {
	out := slices.Clone(s)
	slices.Sort(out)
	return out
}

// Đơn của lượt dùng (Task 576, doanh số mang về): chỉ lượt còn hiệu lực; mã chưa có lượt không có khóa.
func TestRedemptionOrders(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	a, cust, o1 := e.redeemed(spec{})
	b := e.coupon(spec{})
	o2, o3 := e.order(cust), e.order(cust)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO promotion.coupon_redemptions
			(tenant_id, coupon_id, order_id, customer_id, discount, status, released_at, release_reason)
			VALUES (current_setting('app.tenant_id')::uuid, $1, $2, $4, 0, 'active', NULL, NULL),
			       (current_setting('app.tenant_id')::uuid, $1, $3, $4, 0, 'released', now(), 'hủy')`, a, o2, o3, cust)
		return err //nolint:wrapcheck // test
	})
	var got map[uuid.UUID][]uuid.UUID
	if err := e.app(func(tx pgx.Tx) (err error) {
		got, err = promotion.RedemptionOrders(t.Context(), tx, []uuid.UUID{a, b})
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	want := []uuid.UUID{o1, o2}
	slices.SortFunc(want, func(x, y uuid.UUID) int { return strings.Compare(x.String(), y.String()) })
	if len(got) != 1 || !slices.Equal(got[a], want) {
		t.Fatalf("đơn của lượt dùng: %v, muốn a=%v", got, want)
	}
}
