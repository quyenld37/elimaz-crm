package fulfillment

import (
	"testing"
	"time"
)

// Điều kiện bật gửi thật (QĐ-TG-6): đủ ngày, đủ đơn, khớp ≥ 98% (so bằng số nguyên), không đơn tự gửi nhầm.
func TestBuildShadowReportReadiness(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 11, 20, 3, 0, 0, 0, time.UTC) // 10:00 giờ Việt Nam
	build := func(days, perDay, wrongSends, overHolds int) ShadowReport {
		var rows []shadowRow
		for d := range days {
			at := base.AddDate(0, 0, d)
			ship := at.Add(time.Hour)
			for range perDay {
				rows = append(rows, shadowRow{state: AutoDispatchShadowSent, orderStatus: "confirmed", decidedAt: at, shipped: &ship})
			}
		}
		at := base
		for range wrongSends {
			rows = append(rows, shadowRow{state: AutoDispatchShadowSent, orderStatus: "cancelled", decidedAt: at})
		}
		ship := at.Add(time.Hour)
		for range overHolds {
			rows = append(rows, shadowRow{state: AutoDispatchReview, orderStatus: "confirmed", decidedAt: at, shipped: &ship, blocks: []string{"D1"}})
		}
		return buildShadowReport(rows, base.AddDate(0, 0, 30), ShadowDefaultGrace)
	}
	cases := []struct {
		name                          string
		days, perDay, wrong, over     int
		ready                         bool
		rateBP, wrongSend, overRuleD1 int
	}{
		{"7 ngày × 10 đơn khớp hết", 7, 10, 0, 0, true, 10000, 0, 0},
		{"6 ngày chưa đủ", 6, 10, 0, 0, false, 10000, 0, 0},
		{"21 đơn chưa đủ 30", 7, 3, 0, 0, false, 10000, 0, 0},
		{"1 đơn tự gửi nhầm chặn dù khớp 98,6%", 7, 10, 1, 0, false, 9859, 1, 0},
		{"70/71 = 98,59% đạt", 7, 10, 0, 1, true, 9859, 0, 1},
		{"70/72 = 97,22% trượt", 7, 10, 0, 2, false, 9722, 0, 2},
	}
	for _, c := range cases {
		r := build(c.days, c.perDay, c.wrong, c.over)
		if r.Ready != c.ready || r.Sum.MatchRateBP != c.rateBP || r.Sum.WrongSend != c.wrongSend {
			t.Errorf("%s: %+v", c.name, r)
		}
		if got := len(r.OverHoldRules); (got == 1) != (c.overRuleD1 > 0) || (got == 1 && r.OverHoldRules[0] != (ShadowRuleCount{Code: "D1", Count: c.overRuleD1})) {
			t.Errorf("%s: luật giữ nhầm %+v", c.name, r.OverHoldRules)
		}
	}
}

// Ngày nghỉ (không đơn) không làm hỏng điều kiện; ngày chỉ có đơn chưa rõ không được tính là một ngày.
func TestShadowReadinessCountsResolvedDays(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 11, 20, 3, 0, 0, 0, time.UTC)
	var rows []shadowRow
	for d := range 8 { // 8 ngày lịch, bỏ ngày thứ 4 (Chủ nhật nghỉ): 7 ngày có đơn
		if d == 3 {
			continue
		}
		at := base.AddDate(0, 0, d)
		ship := at.Add(time.Hour)
		for range 5 {
			rows = append(rows, shadowRow{state: AutoDispatchShadowSent, orderStatus: "confirmed", decidedAt: at, shipped: &ship})
		}
	}
	now := base.AddDate(0, 0, 30)
	if r := buildShadowReport(rows, now, ShadowDefaultGrace); !r.Ready || len(r.Days) != 7 {
		t.Fatalf("7 ngày có đơn trong 8 ngày lịch phải Ready: %+v", r)
	}
	// Một ngày chỉ có đơn chưa rõ (chưa tới hạn chờ) không tính.
	pending := shadowRow{state: AutoDispatchShadowSent, orderStatus: "confirmed", decidedAt: now.Add(-time.Hour)}
	fewer := append(append([]shadowRow{}, rows[5:]...), pending) // bỏ ngày đầu: còn 6 ngày rõ + 1 ngày pending
	if r := buildShadowReport(fewer, now, ShadowDefaultGrace); r.Ready || len(r.Days) != 7 {
		t.Fatalf("ngày pending không được tính: %+v", r)
	}
}
