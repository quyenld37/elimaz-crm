package fulfillment_test

import (
	"strings"
	"testing"
	"time"

	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Cầu dao theo hãng (đề xuất mục 6), phần đóng → mở: 3 lỗi liên tiếp → mở 10 phút (thành công giữa chừng về 0, không
// báo); trong lúc mở chặn.
func TestBreakerOpens(t *testing.T) {
	t.Parallel()
	t0 := vnAt(10, 0).UTC()
	b := fulfillment.BreakerState{CarrierKey: "viettelpost"}
	if ok, probe := fulfillment.BreakerAllows(b, t0); !ok || probe {
		t.Fatalf("đóng phải cho qua, không thử: %v %v", ok, probe)
	}
	b, ev := fulfillment.BreakerOnFailure(b, "timeout", t0)
	if ev != "" || b.Failures != 1 || b.OpenUntil != nil {
		t.Fatalf("lỗi 1: %+v %q", b, ev)
	}
	if b, ev = fulfillment.BreakerOnSuccess(b); ev != "" || b.Failures != 0 {
		t.Fatalf("thành công giữa chừng phải về 0 mà không báo: %+v %q", b, ev)
	}
	b, _ = fulfillment.BreakerOnFailure(b, "timeout", t0)
	b, _ = fulfillment.BreakerOnFailure(b, "timeout", t0)
	if ok, _ := fulfillment.BreakerAllows(b, t0); !ok || b.OpenUntil != nil {
		t.Fatalf("2 lỗi liên tiếp vẫn cho qua: %+v", b)
	}
	b, ev = fulfillment.BreakerOnFailure(b, "auth", t0)
	if ev != fulfillment.BreakerEventOpened || b.OpenUntil == nil || !b.OpenUntil.Equal(t0.Add(10*time.Minute)) ||
		b.OpenedAt == nil || !b.OpenedAt.Equal(t0) || b.LastFailure != "auth" {
		t.Fatalf("lỗi 3 phải mở 10 phút: %+v %q", b, ev)
	}
	if ok, _ := fulfillment.BreakerAllows(b, t0.Add(9*time.Minute+59*time.Second)); ok {
		t.Fatal("đang mở phải chặn")
	}
}

// Phần nửa mở → đóng: hết lúc mở → cho thử; đã có lượt thử thì chờ (quá 10 phút thì thử lại); thử lỗi → mở lại, giữ
// lúc mở đầu, không báo lại; thành công → đóng, báo "hoạt động lại".
func TestBreakerProbeAndRecover(t *testing.T) {
	t.Parallel()
	t0 := vnAt(10, 0).UTC()
	until := t0.Add(10 * time.Minute)
	b := fulfillment.BreakerState{CarrierKey: "viettelpost", Failures: 3, OpenedAt: &t0, OpenUntil: &until, LastFailure: "auth"}
	if ok, probe := fulfillment.BreakerAllows(b, until); !ok || !probe {
		t.Fatalf("hết lúc mở phải cho thử: %v %v", ok, probe)
	}
	claimed := until
	b.ProbeAt = &claimed
	if ok, _ := fulfillment.BreakerAllows(b, claimed.Add(time.Minute)); ok {
		t.Fatal("đã có lượt thử thì lượt khác chờ")
	}
	if ok, probe := fulfillment.BreakerAllows(b, claimed.Add(10*time.Minute)); !ok || !probe {
		t.Fatal("lượt thử quá 10 phút không có kết quả thì cho thử lại")
	}
	b, ev := fulfillment.BreakerOnFailure(b, "timeout", claimed.Add(time.Minute))
	if ev != "" || b.ProbeAt != nil || !b.OpenUntil.Equal(claimed.Add(11*time.Minute)) || !b.OpenedAt.Equal(t0) {
		t.Fatalf("thử lỗi phải mở lại, giữ lúc mở đầu, không báo lại: %+v %q", b, ev)
	}
	b, ev = fulfillment.BreakerOnSuccess(b)
	if ev != fulfillment.BreakerEventRecovered || b.Failures != 0 || b.OpenUntil != nil || b.OpenedAt != nil ||
		b.ProbeAt != nil || b.LastFailure != "" {
		t.Fatalf("thành công sau khi mở phải đóng và báo: %+v %q", b, ev)
	}
}

// breakerModel là mô hình của TestBreakerProperty: số lỗi liên tiếp và đã báo "mở" trong đợt lỗi này chưa.
type breakerModel struct {
	b      fulfillment.BreakerState
	streak int
	opened bool
}

// gate kiểm BreakerAllows lúc now so với mô hình; cho thử thì nhận lượt và đòi lượt thứ hai bị chặn.
func (m *breakerModel) gate(t *rapid.T, now time.Time) {
	ok, probe := fulfillment.BreakerAllows(m.b, now)
	if m.streak < fulfillment.BreakerThreshold && (!ok || probe) {
		t.Fatalf("%d lỗi liên tiếp mà chặn (%v %v)", m.streak, ok, probe)
	}
	if !probe {
		return
	}
	claimed := now
	m.b.ProbeAt = &claimed
	if again, _ := fulfillment.BreakerAllows(m.b, now); again {
		t.Fatal("hai lượt thử cùng lúc")
	}
}

func (m *breakerModel) failure(t *rapid.T, now time.Time) {
	var ev string
	m.b, ev = fulfillment.BreakerOnFailure(m.b, "timeout", now)
	m.streak++
	if (ev == fulfillment.BreakerEventOpened) != (m.streak == fulfillment.BreakerThreshold) {
		t.Fatalf("báo mở %q ở lỗi thứ %d", ev, m.streak)
	}
	m.opened = m.opened || ev == fulfillment.BreakerEventOpened
	if m.streak >= fulfillment.BreakerThreshold && (m.b.OpenUntil == nil || !m.b.OpenUntil.Equal(now.Add(fulfillment.BreakerOpenFor))) {
		t.Fatalf("đủ lỗi mà chưa mở tới %v: %+v", now.Add(fulfillment.BreakerOpenFor), m.b)
	}
}

func (m *breakerModel) success(t *rapid.T) {
	var ev string
	m.b, ev = fulfillment.BreakerOnSuccess(m.b)
	if (ev == fulfillment.BreakerEventRecovered) != m.opened {
		t.Fatalf("báo hoạt động lại %q, đã mở %v", ev, m.opened)
	}
	m.streak, m.opened = 0, false
	if m.b.Failures != 0 || m.b.OpenUntil != nil {
		t.Fatalf("thành công phải đóng: %+v", m.b)
	}
}

// Quy luật cầu dao trên chuỗi sự kiện ngẫu nhiên: chỉ chặn khi đã có ≥ 3 lỗi liên tiếp kể từ lần thành công cuối;
// "mở" báo đúng một lần mỗi đợt lỗi, "hoạt động lại" chỉ sau khi đã báo "mở"; mỗi lần nửa mở chỉ một lượt thử.
func TestBreakerProperty(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(t *rapid.T) {
		now := vnAt(8, 0).UTC()
		m := &breakerModel{b: fulfillment.BreakerState{CarrierKey: "viettelpost"}}
		for range rapid.IntRange(1, 60).Draw(t, "n") {
			now = now.Add(time.Duration(rapid.IntRange(0, 15*60).Draw(t, "gap")) * time.Second)
			m.gate(t, now)
			switch rapid.IntRange(0, 2).Draw(t, "event") {
			case 0:
				m.failure(t, now)
			case 1:
				m.success(t)
			}
		}
	})
}

// Lô đầu tiên chạy sau lúc t (đơn vào hàng lúc t đi lô này): đơn rơi tính từ đây, không từ lúc vào hàng.
func TestNextBatchAfter(t *testing.T) {
	t.Parallel()
	base := fulfillment.DefaultAutoDispatchSettings() // 08:00–20:00, 30 phút, không Chủ nhật
	cutoff := base
	cutoff.CutoffMinute = new(14*60 + 10)
	cases := []struct {
		name string
		s    fulfillment.AutoDispatchSettings
		t    time.Time
		want time.Time
	}{
		{"giữa kỳ", base, vnAt(10, 5), vnAt(10, 30)},
		{"đúng mốc thì lô sau", base, vnAt(10, 30), vnAt(11, 0)},
		{"trước giờ làm", base, vnAt(6, 0), vnAt(8, 0)},
		{"sau lô cuối: sáng mai", base, vnAt(19, 50), vnAt(8, 0).AddDate(0, 0, 1)},
		{"thứ Bảy tối: bỏ Chủ nhật", base, vnAt(19, 50).AddDate(0, 0, -2), vnAt(8, 0)},
		{"giờ chốt lệch kỳ: lô 14:10 chạy lúc 14:30", cutoff, vnAt(14, 5), vnAt(14, 30)},
		{"sau giờ chốt: sáng mai", cutoff, vnAt(14, 15), vnAt(8, 0).AddDate(0, 0, 1)},
	}
	for _, c := range cases {
		got, ok := fulfillment.NextBatchAfter(c.s, c.t.UTC())
		if !ok || !got.Equal(c.want) {
			t.Errorf("%s: %v %v, muốn %v", c.name, got.In(vnTest), ok, c.want)
		}
	}
	broken := base
	broken.BatchEveryMinutes = 0
	if _, ok := fulfillment.NextBatchAfter(broken, vnAt(10, 0)); ok {
		t.Error("không có lô nào thì ok = false")
	}
}

// Quy luật: lô kế tiếp > t, là lúc BatchBound đổi sang mốc > t lần đầu (dò từng phút).
func TestNextBatchAfterProperty(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(t *rapid.T) {
		s := drawBatchSettings(t, 22*60)
		at := vnAt(0, 0).Add(time.Duration(rapid.IntRange(0, 7*24*60-1).Draw(t, "minute")) * time.Minute).UTC()
		got, ok := fulfillment.NextBatchAfter(s, at)
		var want time.Time
		for m := at.Add(time.Minute); m.Before(at.Add(9 * 24 * time.Hour)); m = m.Add(time.Minute) {
			if b, in := fulfillment.BatchBound(s, m); in && b.After(at) {
				want = m
				break
			}
		}
		if ok != !want.IsZero() || (ok && !got.Equal(want)) {
			t.Fatalf("lô kế tiếp sau %v: %v %v, dò được %v", at.In(vnTest), got.In(vnTest), ok, want.In(vnTest))
		}
	})
}

// Văn bản cảnh báo: tiếng Việt, chỉ số đếm, tên hãng, mã lỗi (không mã đơn, SĐT); không có gì để báo → "".
func TestAutoDispatchAlertText(t *testing.T) {
	t.Parallel()
	cases := []struct {
		a    fulfillment.AutoDispatchAlert
		want []string
	}{
		{
			fulfillment.AutoDispatchAlert{Kind: fulfillment.BreakerEventOpened, Carrier: "viettelpost", Code: "timeout"},
			[]string{"Viettel Post", "3 lần liền", "timeout", "10 phút", "chờ"},
		},
		{
			fulfillment.AutoDispatchAlert{Kind: fulfillment.BreakerEventRecovered, Carrier: "viettelpost"},
			[]string{"Viettel Post", "hoạt động lại"},
		},
		{
			fulfillment.AutoDispatchAlert{Kind: fulfillment.AutoDispatchAlertDropped, Queued: 2, NoTracking: 1, Separated: 1},
			[]string{"2 đơn", "1 đơn đã gửi hãng", "1 đơn lỗi lặp lại", "Cần duyệt"},
		},
		{
			fulfillment.AutoDispatchAlert{Kind: fulfillment.AutoDispatchAlertReviewRate, Review: 5, Total: 12},
			[]string{"5/12", "42%", "2 giờ"},
		},
		{fulfillment.AutoDispatchAlert{Kind: fulfillment.AutoDispatchAlertReconcile, Reconcile: &fulfillment.AutoDispatchReconcile{
			Day: "2026-12-01", Sent: 6, Matched: 2, NoTracking: 1, Cancelled: 1, Replaced: 1, NotSynced: 1,
		}}, []string{"01/12", "6 đơn", "khớp 2", "chưa có mã vận đơn 1", "vận đơn đã hủy 1", "không còn mang vận đơn tự gửi", "hãng chưa cập nhật 12 giờ 1"}},
		{fulfillment.AutoDispatchAlert{Kind: fulfillment.AutoDispatchAlertReconcile, Reconcile: &fulfillment.AutoDispatchReconcile{
			Day: "2026-12-01", Sent: 3, Matched: 3,
		}}, []string{"3 đơn", "khớp hết"}},
	}
	for _, c := range cases {
		got := fulfillment.AutoDispatchAlertText(c.a)
		for _, w := range c.want {
			if !strings.Contains(got, w) {
				t.Errorf("%s: %q thiếu %q", c.a.Kind, got, w)
			}
		}
	}
	for _, empty := range []fulfillment.AutoDispatchAlert{
		{Kind: fulfillment.AutoDispatchAlertDropped},
		{Kind: fulfillment.AutoDispatchAlertReconcile},
		{Kind: "lạ"},
	} {
		if got := fulfillment.AutoDispatchAlertText(empty); got != "" {
			t.Errorf("%+v phải rỗng: %q", empty, got)
		}
	}
}
