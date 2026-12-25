package reporting

import (
	"fmt"
	"testing"
)

// Gom dòng (ngày, kênh) thành báo cáo, không cần database: dòng trước ngày đầu kỳ vào Previous, từ ngày đầu kỳ vào Now
// và Days; ba kênh luôn có dòng theo channelOrder; unknown chỉ có khi có đơn ở một trong hai kỳ; Days không nil.
func TestOverview_Fold(t *testing.T) {
	t.Parallel()
	p := mustPeriod(t, "2026-11-16", "2026-11-17")
	empty := foldOverview(p, nil)
	if want := (Overview{Channels: []OverviewChannel{{Channel: "facebook"}, {Channel: "web"}, {Channel: "manual"}}, Days: []OverviewDay{}}); fmt.Sprintf("%#v", empty) != fmt.Sprintf("%#v", want) {
		t.Errorf("rỗng: %+v", empty)
	}
	got := foldOverview(p, []overviewRow{
		{"2026-11-14", UnknownKey, OverviewTrio{70, 1, 1}},
		{"2026-11-15", "manual", OverviewTrio{50, 1, 2}},
		{"2026-11-16", "facebook", OverviewTrio{100, 1, 1}},
		{"2026-11-17", "facebook", OverviewTrio{200, 2, 3}},
		{"2026-11-17", "manual", OverviewTrio{30, 1, 1}},
	})
	want := Overview{
		Total: OverviewChannel{Now: OverviewTrio{330, 4, 5}, Previous: OverviewTrio{120, 2, 3}},
		Channels: []OverviewChannel{
			{Channel: "facebook", Now: OverviewTrio{300, 3, 4}},
			{Channel: "web"},
			{Channel: "manual", Now: OverviewTrio{30, 1, 1}, Previous: OverviewTrio{50, 1, 2}},
			{Channel: UnknownKey, Previous: OverviewTrio{70, 1, 1}},
		},
		Days: []OverviewDay{{"2026-11-16", "facebook", 100, 1}, {"2026-11-17", "facebook", 200, 2}, {"2026-11-17", "manual", 30, 1}},
	}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("got  %+v\nmong %+v", got, want)
	}
}
