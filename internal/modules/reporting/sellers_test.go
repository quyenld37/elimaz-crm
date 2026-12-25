package reporting

import (
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"
)

// Tham số lạ → ErrBadParams, sắp theo lợi nhuận khi không được xem giá vốn → ErrForbidden, đều trước khi có câu nào.
func TestSellers_BadParams(t *testing.T) {
	t.Parallel()
	s := DataScope{TenantID: uuid.New(), SellerID: uuid.New(), AllPages: true}
	period := mustPeriod(t, "2026-11-17", "2026-11-17")
	for name, c := range map[string]struct {
		s    DataScope
		p    SellersParams
		want error
	}{
		"thiếu người bán":    {DataScope{AllPages: true}, SellersParams{Period: period}, ErrBadParams},
		"thiếu kỳ":           {s, SellersParams{}, ErrBadParams},
		"mức lạ":             {s, SellersParams{Period: period, Level: "color"}, ErrBadParams},
		"cột lạ":             {s, SellersParams{Period: period, Sort: "onHand"}, ErrBadParams},
		"chiều lạ":           {s, SellersParams{Period: period, Dir: "up"}, ErrBadParams},
		"quá nhiều dòng":     {s, SellersParams{Period: period, Limit: MaxSellersLimit + 1}, ErrBadParams},
		"offset âm":          {s, SellersParams{Period: period, Offset: -1}, ErrBadParams},
		"chữ tìm quá dài":    {s, SellersParams{Period: period, Q: strings.Repeat("a", maxStockSearch+1)}, ErrBadParams},
		"xếp theo lợi nhuận": {s, SellersParams{Period: period, Sort: SellerSortProfit}, ErrForbidden},
	} {
		if _, err := TopSellers(t.Context(), nil, c.s, c.p); !errors.Is(err, c.want) {
			t.Errorf("%s: lỗi %v, mong %v", name, err, c.want)
		}
	}
}

// Tồn chỉ hiện khi được xem mọi kho đang lọc; không lọc thì cần ít nhất một kho.
func TestSellers_SeesStock(t *testing.T) {
	t.Parallel()
	a, b := uuid.New(), uuid.New()
	some := DataScope{WarehouseIDs: []uuid.UUID{a}}
	for name, c := range map[string]struct {
		s     DataScope
		house []uuid.UUID
		want  bool
	}{
		"mọi kho":                {DataScope{AllWarehouses: true}, []uuid.UUID{b}, true},
		"không kho nào":          {DataScope{}, nil, false},
		"một kho, không lọc":     {some, nil, true},
		"lọc đúng kho":           {some, []uuid.UUID{a}, true},
		"lọc cả kho không quyền": {some, []uuid.UUID{a, b}, false},
	} {
		if got := c.s.seesStock(c.house); got != c.want {
			t.Errorf("%s: %v, mong %v", name, got, c.want)
		}
	}
}
