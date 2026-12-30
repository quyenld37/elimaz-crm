package reporting

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/google/uuid"
)

// Gom dòng, không cần database: Doanh thu = Đơn thành công − Chiết khấu − Tiêu điểm, Lợi nhuận = doanh thu của các dòng có giá vốn −
// Giá vốn + Phí trả hàng, Tổng cộng mọi dòng; không có dòng nào thì Rows là mảng rỗng, không nil.
func TestRevenue_Fold(t *testing.T) {
	t.Parallel()
	r := foldRevenue([]revenueSums{
		{Key: "2026-11-18", Placed: -300, Delivered: -300, Discount: -30, Cost: -150, Priced: -270, ReturnFee: 20},
		{Key: "2026-11-17", Placed: 900, Delivered: 900, Discount: 60, Points: 40, Cost: 380, Priced: 700, Missing: 1},
	})
	want := RevenueReport{
		Rows: []RevenueRow{
			{Key: "2026-11-18", Placed: -300, Delivered: -300, Discount: -30, Revenue: -270, Cost: -150, Profit: -100, ReturnFee: 20},
			{Key: "2026-11-17", Placed: 900, Delivered: 900, Discount: 60, Points: 40, Revenue: 800, Cost: 380, Profit: 320, MissingCost: 1},
		},
		Total: RevenueRow{Key: TotalKey, Placed: 600, Delivered: 600, Discount: 30, Points: 40, Revenue: 530, Cost: 230, Profit: 220, MissingCost: 1, ReturnFee: 20},
	}
	if len(r.Rows) != 2 || r.Rows[0] != want.Rows[0] || r.Rows[1] != want.Rows[1] || r.Total != want.Total {
		t.Errorf("gom dòng: %+v, mong %+v", r, want)
	}
	if empty := foldRevenue(nil); empty.Rows == nil || len(empty.Rows) != 0 || empty.Total != (RevenueRow{Key: TotalKey}) {
		t.Errorf("rỗng: %+v", empty)
	}
}

// Thiếu người bán, thiếu kỳ, cách chia dòng lạ → ErrBadParams, trước khi có câu nào; tham số JSON của lần chạy nền cũng
// kiểm cách chia dòng và ngày.
func TestRevenue_BadParams(t *testing.T) {
	t.Parallel()
	s := DataScope{TenantID: uuid.New(), SellerID: uuid.New(), AllPages: true}
	period := mustPeriod(t, "2026-11-17", "2026-11-17")
	for name, c := range map[string]struct {
		s DataScope
		p RevenueParams
	}{
		"thiếu người bán": {DataScope{AllPages: true}, RevenueParams{Period: period, GroupBy: RowByDay}},
		"thiếu kỳ":        {s, RevenueParams{GroupBy: RowByDay}},
		"chia theo kho":   {s, RevenueParams{Period: period, GroupBy: RowByWarehouse}},
		"thiếu cách chia": {s, RevenueParams{Period: period}},
	} {
		if _, err := SalesRevenue(t.Context(), nil, c.s, c.p); !errors.Is(err, ErrBadParams) {
			t.Errorf("%s: lỗi %v, mong ErrBadParams", name, err)
		}
	}
	for raw, want := range map[string]error{
		`{"from":"2026-11-01","to":"2026-11-30","groupBy":"month","warehouseIds":["` + uuid.NewString() + `"]}`: nil,
		`{"from":"2026-11-01","to":"2026-11-30"}`:                   ErrBadParams,
		`{"from":"2026-11-01","to":"2026-11-30","groupBy":"staff"}`: ErrBadParams,
		`{"from":"2026-11-31","to":"2026-11-30","groupBy":"day"}`:   ErrBadDate,
	} {
		if _, err := DecodeParams(KeyRevenue, json.RawMessage(raw)); !errors.Is(err, want) {
			t.Errorf("%s: lỗi %v, mong %v", raw, err, want)
		}
	}
}

// Kết quả đã lưu của lần chạy nền, bỏ phần giá: mọi dòng và dòng Tổng mất ba khóa, các khóa khác giữ nguyên.
func TestRevenue_WithoutCost(t *testing.T) {
	t.Parallel()
	got, err := withoutRevenueCost(json.RawMessage(`{"status":"ready","rows":[{"key":"a","revenue":1,"cost":2,"profit":3,"missingCost":0}],` +
		`"total":{"key":"total","revenue":1,"cost":2,"profit":3,"missingCost":0}}`))
	if want := `{"rows":[{"key":"a","revenue":1}],"status":"ready","total":{"key":"total","revenue":1}}`; err != nil || string(got) != want {
		t.Errorf("bỏ phần giá: %s (lỗi %v), mong %s", got, err, want)
	}
}
