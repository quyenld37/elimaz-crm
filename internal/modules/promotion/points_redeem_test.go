package promotion_test

import (
	"errors"
	"slices"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/modules/promotion/internal/store"
)

// Luật tiêu điểm (TD-5): 1 điểm = 100 đồng, ít nhất 100 điểm, tối đa 20% tiền hàng.
func TestRedeemDiscount_Rules(t *testing.T) {
	t.Parallel()
	on := promotion.LoyaltySettings{Enabled: true, EarnUnit: 10000, RedeemValue: 100, MinRedeem: 100, MaxRedeemPct: 20}
	off, dearer, cheaper := on, on, on
	off.Enabled, dearer.RedeemValue, cheaper.RedeemValue = false, 1000, 50
	for name, c := range map[string]struct {
		s     promotion.LoyaltySettings
		in    promotion.RedeemInput
		want  int64
		err   error
		limit int
	}{
		"đúng 20%":                      {on, promotion.RedeemInput{Points: 500, GoodsAfterDiscounts: 250000}, 50000, nil, 0},
		"hơn 1 điểm":                    {on, promotion.RedeemInput{Points: 501, GoodsAfterDiscounts: 250000}, 0, promotion.ErrPointsOverLimit, 500},
		"trần làm tròn xuống":           {on, promotion.RedeemInput{Points: 500, GoodsAfterDiscounts: 249999}, 0, promotion.ErrPointsOverLimit, 499},
		"dưới mức":                      {on, promotion.RedeemInput{Points: 99, GoodsAfterDiscounts: 250000}, 0, promotion.ErrPointsBelowMin, 0},
		"đang tắt":                      {off, promotion.RedeemInput{Points: 100, GoodsAfterDiscounts: 250000}, 0, promotion.ErrPointsDisabled, 0},
		"giữ tiền đã chốt dù tắt":       {off, promotion.RedeemInput{Points: 100, GoodsAfterDiscounts: 250000, KeepDiscount: 10000}, 10000, nil, 0},
		"giữ tiền đã chốt dù đổi giá":   {dearer, promotion.RedeemInput{Points: 100, GoodsAfterDiscounts: 250000, KeepDiscount: 10000}, 10000, nil, 0},
		"giữ tiền đã chốt mà quá trần":  {on, promotion.RedeemInput{Points: 500, GoodsAfterDiscounts: 100000, KeepDiscount: 50000}, 0, promotion.ErrPointsOverLimit, 200},
		"giữ tiền, tối đa theo giá mới": {dearer, promotion.RedeemInput{Points: 1000, GoodsAfterDiscounts: 499000, KeepDiscount: 100000}, 0, promotion.ErrPointsOverLimit, 0},
		"giữ tiền, giá mới rẻ hơn":      {cheaper, promotion.RedeemInput{Points: 500, GoodsAfterDiscounts: 200000, KeepDiscount: 50000}, 0, promotion.ErrPointsOverLimit, 499},
		"giữ tiền, quá trần khi đã tắt": {off, promotion.RedeemInput{Points: 500, GoodsAfterDiscounts: 100000, KeepDiscount: 50000}, 0, promotion.ErrPointsOverLimit, 0},
		"trần dưới mức tối thiểu":       {on, promotion.RedeemInput{Points: 100, GoodsAfterDiscounts: 20000}, 0, promotion.ErrPointsOverLimit, 0},
		"trần đúng mức tối thiểu":       {on, promotion.RedeemInput{Points: 101, GoodsAfterDiscounts: 50000}, 0, promotion.ErrPointsOverLimit, 100},
		"tiền hàng lớn nhất không tràn": {on, promotion.RedeemInput{Points: 100, GoodsAfterDiscounts: 9007199254740991}, 10000, nil, 0},
	} {
		got, err := promotion.RedeemDiscount(c.s, c.in)
		if got != c.want || !errors.Is(err, c.err) {
			t.Errorf("%s: %d %v, mong %d %v", name, got, err, c.want, c.err)
		}
		if over, ok := errors.AsType[*promotion.PointsOverLimitError](err); ok && over.MaxPoints != c.limit {
			t.Errorf("%s: tối đa %d, mong %d", name, over.MaxPoints, c.limit)
		}
	}
}

// Trả bớt điểm: hồ sơ bị trừ sau cùng nhận trước, không quá phần còn giữ của từng hồ sơ; phần đã trả không trả lại nữa.
func TestRedeemTake_LastDebitedFirst(t *testing.T) {
	t.Parallel()
	a, b, o := uuid.New(), uuid.New(), uuid.New()
	row := func(cust uuid.UUID, kind string, points int32) store.OrderRedeemEntriesRow {
		return store.OrderRedeemEntriesRow{CustomerID: cust, OrderID: o, Kind: kind, Points: points}
	}
	book := []store.OrderRedeemEntriesRow{
		row(a, promotion.PointsRedeem, -100), row(b, promotion.PointsRedeem, -80), row(b, promotion.PointsRedeemRelease, 30),
	}
	for n, want := range map[int][]int{40: {40}, 60: {50, 10}, 150: {50, 100}, 0: nil} {
		cust, points := promotion.RedeemTake(book, n)
		if !slices.Equal(points, want) || (len(cust) > 0 && cust[0] != b) {
			t.Errorf("trả %d: %v %v, mong %v, hồ sơ trừ sau trước", n, cust, points, want)
		}
	}
	again := append(slices.Clone(book), row(a, promotion.PointsRedeem, -10))
	if cust, points := promotion.RedeemTake(again, 200); !slices.Equal(points, []int{110, 50}) || cust[0] != a {
		t.Errorf("A bị trừ thêm sau cùng: %v %v", cust, points)
	}
}
