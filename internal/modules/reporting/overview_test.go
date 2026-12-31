package reporting

import (
	"fmt"
	"slices"
	"testing"
)

// Gom dòng (ngày, kênh) thành báo cáo, không cần database: dòng trước ngày đầu kỳ vào Previous, từ ngày đầu kỳ vào Now
// và Days; năm kênh luôn có dòng theo channelOrder; unknown chỉ có khi có đơn ở một trong hai kỳ; Days không nil.
func TestOverview_Fold(t *testing.T) {
	t.Parallel()
	p := mustPeriod(t, "2026-11-16", "2026-11-17")
	empty := foldOverview(p, nil)
	if want := (Overview{Channels: []OverviewChannel{{Channel: "facebook"}, {Channel: "zalo"}, {Channel: "web"}, {Channel: "manual"}, {Channel: "store"}}, Days: []OverviewDay{}}); fmt.Sprintf("%#v", empty) != fmt.Sprintf("%#v", want) {
		t.Errorf("rỗng: %+v", empty)
	}
	got := foldOverview(p, []overviewRow{
		{"2026-11-14", UnknownKey, OverviewTrio{70, 1, 1}, OverviewCost{}},
		{"2026-11-15", "manual", OverviewTrio{50, 1, 2}, OverviewCost{20, 1, 0}},
		{"2026-11-16", "facebook", OverviewTrio{100, 1, 1}, OverviewCost{60, 1, 0}},
		{"2026-11-17", "facebook", OverviewTrio{200, 2, 3}, OverviewCost{90, 2, 1}},
		{"2026-11-17", "manual", OverviewTrio{30, 1, 1}, OverviewCost{0, 0, 1}},
	})
	want := Overview{
		Total: OverviewChannel{
			Now: OverviewTrio{330, 4, 5}, Previous: OverviewTrio{120, 2, 3},
			NowCost: OverviewCost{150, 3, 2}, PreviousCost: OverviewCost{20, 1, 0},
		},
		Channels: []OverviewChannel{
			{Channel: "facebook", Now: OverviewTrio{300, 3, 4}, NowCost: OverviewCost{150, 3, 1}},
			{Channel: "zalo"},
			{Channel: "web"},
			{
				Channel: "manual", Now: OverviewTrio{30, 1, 1}, Previous: OverviewTrio{50, 1, 2},
				NowCost: OverviewCost{0, 0, 1}, PreviousCost: OverviewCost{20, 1, 0},
			},
			{Channel: "store"},
			{Channel: UnknownKey, Previous: OverviewTrio{70, 1, 1}},
		},
		Days: []OverviewDay{{"2026-11-16", "facebook", 100, 1}, {"2026-11-17", "facebook", 200, 2}, {"2026-11-17", "manual", 30, 1}},
	}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("got  %+v\nmong %+v", got, want)
	}
}

// Kênh Cửa hàng luôn có dòng, số 0 khi chưa có đơn.
func TestOverview_StoreChannelRow(t *testing.T) {
	t.Parallel()
	got := foldOverview(mustPeriod(t, "2026-11-16", "2026-11-17"), nil).Channels
	if !slices.Contains(got, OverviewChannel{Channel: "store"}) {
		t.Errorf("Channels = %+v, thiếu dòng store bằng 0", got)
	}
}

// Lợi nhuận = doanh thu trừ giá vốn đã biết: dòng thiếu giá vốn không bị trừ; có dòng hàng mà không dòng nào có giá vốn
// thì chưa biết (nil), khác giá vốn 0đ; không có đơn thì 0; bán dưới giá vốn thì âm.
func TestOverviewCost_Profit(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name    string
		cost    OverviewCost
		revenue int64
		want    any
	}{
		{"đủ giá vốn", OverviewCost{110_000, 1, 0}, 286_230, int64(176_230)},
		{"thiếu một dòng", OverviewCost{110_000, 1, 1}, 400_000, int64(290_000)},
		{"không dòng nào có", OverviewCost{0, 0, 2}, 400_000, nil},
		{"giá vốn 0đ", OverviewCost{0, 1, 0}, 400_000, int64(400_000)},
		{"không có đơn", OverviewCost{}, 0, int64(0)},
		{"lỗ", OverviewCost{500_000, 1, 0}, 400_000, int64(-100_000)},
	} {
		var got any
		if p := c.cost.Profit(c.revenue); p != nil {
			got = *p
		}
		if got != c.want {
			t.Errorf("%s: %v, mong %v", c.name, got, c.want)
		}
	}
}
