package fulfillment_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Bảng ca của ô so khớp (đề xuất mục 7): bóng gửi/giữ × nhân viên gửi/hủy/để đó/chưa tới hạn.
func TestClassifyShadow(t *testing.T) {
	t.Parallel()
	decided := vnAt(10, 30).UTC()
	sent := decided.Add(20 * time.Minute)
	grace := 24 * time.Hour
	cases := []struct {
		name, state, status string
		shipped             *time.Time
		now                 time.Time
		want                string
	}{
		{"bóng gửi, nhân viên gửi", "shadow_sent", "confirmed", &sent, decided.Add(time.Hour), fulfillment.ShadowMatchSend},
		{"bóng gửi, nhân viên hủy", "shadow_sent", "cancelled", nil, decided.Add(time.Hour), fulfillment.ShadowWrongSend},
		{"bóng gửi, để đó quá hạn", "shadow_sent", "confirmed", nil, decided.Add(grace), fulfillment.ShadowWrongSend},
		{"bóng gửi, để đó chưa tới hạn", "shadow_sent", "confirmed", nil, decided.Add(grace - time.Second), fulfillment.ShadowPending},
		{"bóng giữ, nhân viên gửi", "review", "confirmed", &sent, decided.Add(time.Hour), fulfillment.ShadowOverHold},
		{"bóng giữ, nhân viên hủy", "review", "cancelled", nil, decided.Add(time.Hour), fulfillment.ShadowMatchHold},
		{"bóng giữ, để đó quá hạn", "review", "new", nil, decided.Add(grace), fulfillment.ShadowMatchHold},
		{"bóng giữ, chưa tới hạn", "review", "new", nil, decided.Add(time.Hour), fulfillment.ShadowPending},
		{"nhân viên gửi sớm, ngay trong hạn", "review", "new", &sent, decided.Add(time.Minute), fulfillment.ShadowOverHold},
	}
	for _, c := range cases {
		if got := fulfillment.ClassifyShadow(c.state, c.status, c.shipped, decided, c.now, grace); got != c.want {
			t.Errorf("%s: %s, muốn %s", c.name, got, c.want)
		}
	}
}

// Quy luật: kết luận đã rõ (không pending) không đổi khi thời gian trôi thêm; pending chỉ khi chưa gửi, chưa hủy, còn
// trong hạn.
func TestClassifyShadowProperty(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(rt *rapid.T) {
		state := rapid.SampledFrom([]string{"shadow_sent", "review"}).Draw(rt, "state")
		status := rapid.SampledFrom([]string{"new", "confirmed", "cancelled"}).Draw(rt, "status")
		decided := vnAt(10, 0).UTC()
		var shipped *time.Time
		if rapid.Bool().Draw(rt, "shipped") {
			s := decided.Add(time.Duration(rapid.IntRange(0, 600).Draw(rt, "min")) * time.Minute)
			shipped = &s
		}
		grace := time.Duration(rapid.IntRange(1, 48).Draw(rt, "grace")) * time.Hour
		now := decided.Add(time.Duration(rapid.IntRange(0, 5000).Draw(rt, "now")) * time.Minute)
		got := fulfillment.ClassifyShadow(state, status, shipped, decided, now, grace)
		later := fulfillment.ClassifyShadow(state, status, shipped, decided, now.Add(time.Hour), grace)
		if got != fulfillment.ShadowPending && later != got {
			rt.Fatalf("kết luận đã rõ %s đổi thành %s khi thời gian trôi", got, later)
		}
		open := shipped == nil && status != "cancelled" && now.Sub(decided) < grace
		if (got == fulfillment.ShadowPending) != open {
			rt.Fatalf("pending=%v nhưng open=%v", got == fulfillment.ShadowPending, open)
		}
	})
}

// insertStaffShipment ghi một vận đơn do nhân viên gửi tay cho đơn lúc at (gửi thật không đi qua việc nền ở chạy bóng).
// lastDecidedAt là lúc ghi dòng quyết định mới nhất của tenant (đồng hồ database).
func (a *autoEnv) lastDecidedAt() time.Time {
	a.t.Helper()
	return readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) (time.Time, error) {
		var at time.Time
		err := tx.QueryRow(ctx, `SELECT max(decided_at) FROM fulfillment.auto_dispatch_decisions`).Scan(&at)
		return at, err //nolint:wrapcheck // test
	})
}

func (a *autoEnv) insertStaffShipment(orderID uuid.UUID, code string, at time.Time) {
	a.t.Helper()
	a.ownerExec(`INSERT INTO fulfillment.shipments (tenant_id, seller_id, code, order_id, carrier_key, carrier_account_id, status,
		tracking_code, cod_amount, created_at) SELECT c.tenant_id, o.seller_id, $2, o.id, c.carrier_key, c.id, 'awaiting_pickup', $2, 0, $3
		FROM fulfillment.carrier_accounts AS c, ord.orders AS o WHERE c.id = $4 AND o.id = $1`, orderID, code, at.UTC(), a.account)
}

// Báo cáo bóng trên PostgreSQL thật: năm đơn đủ năm ô; chỉ kết luận ghi lúc chạy bóng được tính; giờ gửi và luật giữ
// nhầm ra đúng; chưa đủ ngày/đơn thì chưa Ready.
func TestShadowReport(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, true)
	a.staff.SeedAdminUnits(t)
	mk := func(phone string, note bool) uuid.UUID {
		o := a.webOrder(phone, a.now().Add(-50*time.Minute))
		if note {
			a.ownerExec(`UPDATE ord.orders SET carrier_note = 'gọi trước' WHERE id = $1`, o.ID)
		}
		return o.ID
	}
	sendOK, sendCancelled, sendOpen := mk("0901000011", false), mk("0901000012", false), mk("0901000013", false)
	holdSent, holdCancelled := mk("0901000014", true), mk("0901000015", true)
	a.run()
	a.setNow(vnAt(10, 31))
	if sum := a.run(); sum.ShadowSent != 3 || sum.Review != 0 {
		t.Fatalf("lượt bóng: %+v", sum)
	}
	// Nhân viên làm việc của họ sau kết luận bóng.
	a.insertStaffShipment(sendOK, "E261130AAAAAA", a.lastDecidedAt().Add(20*time.Minute))
	a.insertStaffShipment(holdSent, "E261130BBBBBB", a.lastDecidedAt().Add(4*time.Hour))
	a.ownerExec(`UPDATE ord.orders SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'customer_changed_mind' WHERE id = ANY($1)`,
		[]any{sendCancelled, holdCancelled})
	_ = sendOpen // để đó: pending khi còn hạn, tự gửi nhầm khi quá hạn

	// decided_at do đồng hồ database ghi (không theo đồng hồ giả), nên mốc của báo cáo lấy từ chính sổ.
	decided := a.lastDecidedAt()
	day := decided.In(vnTest)
	since := time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, vnTest)
	report := func(now time.Time, grace time.Duration) fulfillment.ShadowReport {
		return readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) (fulfillment.ShadowReport, error) {
			return fulfillment.ShadowReportFor(ctx, tx, since, since.AddDate(0, 0, 1), now, grace)
		})
	}
	r := report(decided.Add(time.Minute), time.Hour)
	if len(r.Days) != 1 || r.Days[0].Date != since.Format(time.DateOnly) {
		t.Fatalf("ngày: %+v", r.Days)
	}
	d := r.Sum
	if d.MatchSend != 1 || d.WrongSend != 1 || d.OverHold != 1 || d.MatchHold != 1 || d.Pending != 1 {
		t.Fatalf("ô so khớp: %+v", d)
	}
	if !d.Rated || d.MatchRateBP != 5000 {
		t.Fatalf("tỷ lệ khớp: %+v", d)
	}
	if len(r.OverHoldRules) != 1 || r.OverHoldRules[0].Code != "D3" || r.OverHoldRules[0].Count != 1 {
		t.Fatalf("luật giữ nhầm: %+v", r.OverHoldRules)
	}
	h1, h2 := decided.Add(20*time.Minute).In(vnTest).Hour(), decided.Add(4*time.Hour).In(vnTest).Hour()
	if len(r.SentHours) != 2 || r.SentHours[0].Count != 1 || r.SentHours[1].Count != 1 ||
		r.SentHours[0].Hour != min(h1, h2) || r.SentHours[1].Hour != max(h1, h2) {
		t.Fatalf("giờ gửi: %+v", r.SentHours)
	}
	if r.Ready || len(r.Why) < 3 {
		t.Fatalf("chưa được Ready: %+v", r)
	}
	// Quá hạn chờ: đơn để đó của bóng gửi thành tự gửi nhầm.
	if late := report(decided.Add(48*time.Hour), time.Hour).Sum; late.Pending != 0 || late.WrongSend != 2 {
		t.Fatalf("quá hạn: %+v", late)
	}
	// Ngoài khoảng ngày: không có gì.
	empty := readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) (fulfillment.ShadowReport, error) {
		return fulfillment.ShadowReportFor(ctx, tx, since.AddDate(0, 0, 1), since.AddDate(0, 0, 2), decided, 0)
	})
	if len(empty.Days) != 0 || empty.Sum.Rated || empty.Ready {
		t.Fatalf("khoảng rỗng: %+v", empty)
	}
}

// Gửi thật (không phải bóng) không lọt vào báo cáo bóng.
func TestShadowReportIgnoresLive(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	a.webOrder("0901000021", a.now().Add(-50*time.Minute))
	a.run()
	a.setNow(vnAt(10, 31))
	a.run()
	decided := a.lastDecidedAt()
	r := readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) (fulfillment.ShadowReport, error) {
		return fulfillment.ShadowReportFor(ctx, tx, decided.Add(-24*time.Hour), decided.Add(24*time.Hour), decided, 0)
	})
	if len(r.Days) != 0 {
		t.Fatalf("báo cáo bóng lẫn gửi thật: %+v", r.Days)
	}
}
