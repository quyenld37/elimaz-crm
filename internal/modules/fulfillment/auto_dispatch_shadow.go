package fulfillment

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
)

// Báo cáo chạy thử bóng tự gửi hãng (đề xuất tự gửi 29/11/2026 mục 7; QĐ-TG-6; Task 585 = Task F). Ở chế độ bóng việc
// nền chấm đơn và chỉ ghi kết luận: shadow_sent ("lẽ ra đã tự gửi") hay review ("lẽ ra giữ lại Cần duyệt"). Báo cáo đối
// chiếu từng kết luận với việc nhân viên thật sự làm với đơn đó (có tạo vận đơn không) và gom theo ngày giờ Việt Nam
// của kết luận. Tính từ sổ quyết định chỉ ghi thêm nên báo cáo của một ngày luôn dựng lại được; không có bảng riêng.

// Ô so khớp của một đơn trong báo cáo bóng.
const (
	ShadowMatchSend = "match_send" // bóng "gửi", nhân viên gửi: khớp
	ShadowMatchHold = "match_hold" // bóng "giữ", nhân viên không gửi (hủy hay để đó): khớp
	ShadowWrongSend = "wrong_send" // bóng "gửi" mà nhân viên không gửi (hủy hay giữ): tự gửi nhầm, rủi ro
	ShadowOverHold  = "over_hold"  // bóng "giữ" mà nhân viên gửi: giữ lại nhầm
	ShadowPending   = "pending"    // nhân viên chưa làm gì và chưa hết thời gian chờ: chưa tính
)

// Ngưỡng bật gửi thật (QĐ-TG-6): khớp ≥ 98% trên ít nhất ShadowMinDays ngày có đơn và ShadowMinResolved đơn đã rõ,
// không có đơn tự gửi nhầm. Hằng số có tên để test và màn hình dùng chung một nguồn.
const (
	ShadowMatchRateBP    = 9800 // 98,00% tính bằng điểm cơ bản
	ShadowMinDays        = 7
	ShadowMinResolved    = 30
	ShadowDefaultGrace   = 24 * time.Hour
	ShadowMaxDays        = 31
	ShadowDefaultDays    = 14 // cửa sổ xem mặc định: đủ chứa 7 ngày có đơn dù nghỉ Chủ nhật
	shadowRowLimit       = 5000
	shadowSendVerdict    = AutoDispatchShadowSent
	shadowHoldVerdict    = AutoDispatchReview
	shadowCancelledOrder = "cancelled"
)

// ClassifyShadow xếp một đơn vào ô so khớp. state là kết luận bóng (shadow_sent | review), shipped là lúc nhân viên gửi
// vận đơn đầu tiên (nil: chưa gửi), orderStatus là trạng thái đơn. Chưa gửi mà đơn đã hủy → nhân viên giữ lại; chưa gửi
// và đã quá grace kể từ lúc có kết luận → nhân viên giữ lại; còn lại pending (đơn chưa rõ, không tính vào tỷ lệ).
func ClassifyShadow(state, orderStatus string, shipped *time.Time, decidedAt, now time.Time, grace time.Duration) string {
	staffSent := shipped != nil
	if !staffSent && orderStatus != shadowCancelledOrder && now.Sub(decidedAt) < grace {
		return ShadowPending
	}
	switch {
	case state == shadowSendVerdict && staffSent:
		return ShadowMatchSend
	case state == shadowSendVerdict:
		return ShadowWrongSend
	case state == shadowHoldVerdict && staffSent:
		return ShadowOverHold
	default:
		return ShadowMatchHold
	}
}

// ShadowDay là số đếm một ngày (giờ Việt Nam) của báo cáo bóng.
type ShadowDay struct {
	Date                                               string // yyyy-mm-dd, giờ Việt Nam
	MatchSend, MatchHold, WrongSend, OverHold, Pending int
	// MatchRateBP: khớp / (khớp + lệch) tính bằng điểm cơ bản (9800 = 98%); Rated = false khi chưa có đơn nào rõ.
	MatchRateBP int
	Rated       bool
}

// Resolved là số đơn đã rõ (không tính pending).
func (d ShadowDay) Resolved() int { return d.MatchSend + d.MatchHold + d.WrongSend + d.OverHold }

// ShadowRuleCount là số đơn bị luật code giữ lại mà nhân viên vẫn gửi (over_hold): chỉ ra ngưỡng nào đang quá chặt.
type ShadowRuleCount struct {
	Code  string
	Count int
}

// ShadowHour là số đơn nhân viên gửi trong một giờ (giờ Việt Nam) của ngày: để chốt giờ chốt (đề xuất mục 1.2).
type ShadowHour struct {
	Hour  int
	Count int
}

// ShadowReport là báo cáo khớp/lệch của một khoảng ngày.
type ShadowReport struct {
	Days []ShadowDay // cũ nhất trước, chỉ ngày có kết luận
	Sum  ShadowDay   // cộng cả khoảng (Date rỗng)
	// OverHoldRules: số đơn giữ nhầm theo luật CHẶN, nhiều nhất trước.
	OverHoldRules []ShadowRuleCount
	// SentHours: số đơn nhân viên gửi theo giờ trong ngày (mọi đơn có kết luận bóng đã gửi).
	SentHours []ShadowHour
	// Ready: đủ điều kiện đề nghị chủ shop bật gửi thật; Why là các lý do chưa đủ (rỗng khi Ready).
	Ready bool
	Why   []string
}

type shadowRow struct {
	state, orderStatus string
	decidedAt          time.Time
	shipped            *time.Time
	blocks             []string
}

// BuildShadowReport gom các dòng (đã đọc) thành báo cáo; hàm thuần để test quy luật không cần database.
func buildShadowReport(rows []shadowRow, now time.Time, grace time.Duration) ShadowReport {
	zone := vietnamZone()
	byDay := map[string]*ShadowDay{}
	over := map[string]int{}
	hours := map[int]int{}
	var sum ShadowDay
	for _, r := range rows {
		cell := ClassifyShadow(r.state, r.orderStatus, r.shipped, r.decidedAt, now, grace)
		key := r.decidedAt.In(zone).Format(time.DateOnly)
		d := byDay[key]
		if d == nil {
			d = &ShadowDay{Date: key}
			byDay[key] = d
		}
		for _, t := range []*ShadowDay{d, &sum} {
			t.add(cell)
		}
		if cell == ShadowOverHold {
			for _, c := range r.blocks {
				over[c]++
			}
		}
		if r.shipped != nil {
			hours[r.shipped.In(zone).Hour()]++
		}
	}
	rep := ShadowReport{}
	for _, d := range byDay {
		d.rate()
		rep.Days = append(rep.Days, *d)
	}
	sort.Slice(rep.Days, func(i, j int) bool { return rep.Days[i].Date < rep.Days[j].Date })
	sum.rate()
	rep.Sum = sum
	for c, n := range over {
		rep.OverHoldRules = append(rep.OverHoldRules, ShadowRuleCount{Code: c, Count: n})
	}
	sort.Slice(rep.OverHoldRules, func(i, j int) bool {
		a, b := rep.OverHoldRules[i], rep.OverHoldRules[j]
		return a.Count > b.Count || (a.Count == b.Count && a.Code < b.Code)
	})
	for h, n := range hours {
		rep.SentHours = append(rep.SentHours, ShadowHour{Hour: h, Count: n})
	}
	sort.Slice(rep.SentHours, func(i, j int) bool { return rep.SentHours[i].Hour < rep.SentHours[j].Hour })
	rep.Ready, rep.Why = shadowReadiness(rep)
	return rep
}

func (d *ShadowDay) add(cell string) {
	switch cell {
	case ShadowMatchSend:
		d.MatchSend++
	case ShadowMatchHold:
		d.MatchHold++
	case ShadowWrongSend:
		d.WrongSend++
	case ShadowOverHold:
		d.OverHold++
	default:
		d.Pending++
	}
}

func (d *ShadowDay) rate() {
	if n := d.Resolved(); n > 0 {
		d.Rated = true
		d.MatchRateBP = (d.MatchSend + d.MatchHold) * 10000 / n
	}
}

// shadowReadiness áp điều kiện QĐ-TG-6 lên cả khoảng; khớp so bằng số nguyên (không làm tròn lên 98%).
func shadowReadiness(r ShadowReport) (bool, []string) {
	var why []string
	days := 0
	for _, d := range r.Days {
		if d.Resolved() > 0 { // ngày chỉ có đơn chưa rõ chưa tính; ngày nghỉ (không đơn) không làm hỏng cả tuần
			days++
		}
	}
	if days < ShadowMinDays {
		why = append(why, fmt.Sprintf("mới có %d ngày có đơn đã rõ, cần ≥ %d ngày", days, ShadowMinDays))
	}
	if n := r.Sum.Resolved(); n < ShadowMinResolved {
		why = append(why, fmt.Sprintf("mới có %d đơn đã rõ, cần ≥ %d đơn", n, ShadowMinResolved))
	}
	if r.Sum.Rated && r.Sum.MatchRateBP < ShadowMatchRateBP {
		why = append(why, fmt.Sprintf("khớp %d,%02d%% chưa tới 98%%", r.Sum.MatchRateBP/100, r.Sum.MatchRateBP%100))
	}
	if r.Sum.WrongSend > 0 {
		why = append(why, fmt.Sprintf("%d đơn bóng gửi mà nhân viên không gửi (tự gửi nhầm)", r.Sum.WrongSend))
	}
	return len(why) == 0, why
}

// ShadowReportFor đọc các kết luận chạy bóng ghi trong [since, until) và dựng báo cáo tại thời điểm now. grace ≤ 0 thì
// dùng ShadowDefaultGrace. Chạy trong tx tenant của bên gọi (chỉ đọc). Quá shadowRowLimit dòng thì báo lỗi để không
// báo số thiếu.
func ShadowReportFor(ctx context.Context, tx pgx.Tx, since, until, now time.Time, grace time.Duration) (ShadowReport, error) {
	if grace <= 0 {
		grace = ShadowDefaultGrace
	}
	rows, err := store.New(tx).ShadowReportRows(ctx, store.ShadowReportRowsParams{
		Since: since.UTC(), Until: until.UTC(), RowLimit: shadowRowLimit + 1,
	})
	if err != nil {
		return ShadowReport{}, fmt.Errorf("đọc kết luận chạy bóng tự gửi: %w", err)
	}
	if len(rows) > shadowRowLimit {
		return ShadowReport{}, fmt.Errorf("báo cáo bóng quá %d đơn: thu hẹp khoảng ngày", shadowRowLimit)
	}
	in := make([]shadowRow, 0, len(rows))
	for _, r := range rows {
		var results []RuleResult
		if err := json.Unmarshal(r.Results, &results); err != nil {
			return ShadowReport{}, fmt.Errorf("giải kết quả luật %s: %w", uuid.UUID(r.OrderID), err)
		}
		sr := shadowRow{state: r.State, orderStatus: r.OrderStatus, decidedAt: r.DecidedAt}
		if r.Shipped {
			sr.shipped = &r.ShippedAt
		}
		for _, x := range results {
			if x.Status == RuleStatusBlock || x.Status == RuleStatusMissing {
				sr.blocks = append(sr.blocks, x.Code)
			}
		}
		in = append(in, sr)
	}
	return buildShadowReport(in, now.UTC(), grace), nil
}
