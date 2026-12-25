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
	blind := DataScope{SellerID: uuid.New(), AllPages: true}
	november := mustPeriod(t, "2026-11-01", "2026-11-30")
	bad := func(name string, s DataScope, p SellersParams, want error) {
		t.Helper()
		if _, err := TopSellers(t.Context(), nil, s, p); !errors.Is(err, want) {
			t.Errorf("%s: lỗi %v, mong %v", name, err, want)
		}
	}
	bad("thiếu người bán", DataScope{AllPages: true}, SellersParams{Period: november}, ErrBadParams)
	bad("thiếu kỳ", blind, SellersParams{}, ErrBadParams)
	for name, p := range map[string]SellersParams{
		"mức lạ":          {Level: "color"},
		"cột lạ":          {Sort: "onHand"},
		"chiều lạ":        {Dir: "up"},
		"quá nhiều dòng":  {Limit: MaxSellersLimit + 1},
		"offset âm":       {Offset: -1},
		"chữ tìm quá dài": {Q: strings.Repeat("a", maxStockSearch+1)},
	} {
		p.Period = november
		bad(name, blind, p, ErrBadParams)
	}
	bad("xếp theo lợi nhuận", blind, SellersParams{Period: november, Sort: SellerSortProfit}, ErrForbidden)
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
