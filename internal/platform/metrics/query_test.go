package metrics_test

import (
	"math"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/metrics"
)

func vn() *time.Location { return time.FixedZone("ICT", 7*3600) }

// putHist ghi một phút histogram: n giá trị ở ngăn bin (chỉ số trong HistBoundsMs; len = ngăn "lớn hơn 5000").
func putHist(t *testing.T, d *db.DB, at time.Time, name, label, process string, bin int, n int32) {
	t.Helper()
	h := make([]int32, len(metrics.HistBoundsMs)+1)
	h[bin] = n
	if _, err := d.Pool.Exec(t.Context(), `INSERT INTO platform.metrics_minute (bucket, process, name, label, count, sum, max, hist)
		VALUES ($1, $2, $3, $4, $5, 0, 0, $6)`, at.UTC(), process, name, label, int64(n), h); err != nil {
		t.Fatal(err)
	}
}

func putCount(t *testing.T, d *db.DB, at time.Time, name, label string, n int64) {
	t.Helper()
	if _, err := d.Pool.Exec(t.Context(), `INSERT INTO platform.metrics_minute (bucket, process, name, label, count, sum, max)
		VALUES ($1, 'worker@a', $2, $3, $4::bigint, $4::double precision, 0)`, at.UTC(), name, label, n); err != nil {
		t.Fatal(err)
	}
}

// Ba phút dồn ở ngăn 300, 300, 1000 ms (mỗi phút 100 giá trị): p95 của tổng 300 là cận trên của ngăn chứa giá trị thứ
// 285 → 1000. Ngày sau chỉ có ngăn 100 → 100. Ngày thứ ba không có số liệu → 0 giá trị, p95 0 (không lỗi, không NULL).
// Phút 00:30 giờ Việt Nam rơi vào ngày sau (17:30 UTC của ngày trước). Nhãn lọc đúng nguồn; mọi tiến trình cộng chung.
func TestDailyP95(t *testing.T) {
	d := openDB(t)
	d0 := time.Date(2026, 11, 10, 0, 0, 0, 0, vn())
	putHist(t, d, d0.Add(10*time.Hour), "webhook_to_signal_ms", "facebook", "worker@a", 3, 100)
	putHist(t, d, d0.Add(11*time.Hour), "webhook_to_signal_ms", "facebook", "worker@a", 3, 100)
	putHist(t, d, d0.Add(12*time.Hour), "webhook_to_signal_ms", "facebook", "worker@b", 6, 100)
	putHist(t, d, d0.Add(24*time.Hour+30*time.Minute), "webhook_to_signal_ms", "facebook", "worker@a", 1, 40)
	putHist(t, d, d0.Add(11*time.Hour), "webhook_to_signal_ms", "fakechat", "worker@a", 8, 999) // nguồn khác
	putHist(t, d, d0.Add(11*time.Hour), "other_ms", "facebook", "worker@a", 8, 999)             // chỉ số khác

	got, err := metrics.DailyP95(t.Context(), d, "webhook_to_signal_ms", "facebook", d0, d0.AddDate(0, 0, 2), vn())
	if err != nil {
		t.Fatal(err)
	}
	want := []metrics.DayP95{
		{Day: "2026-11-10", Count: 300, P95Ms: 1000},
		{Day: "2026-11-11", Count: 40, P95Ms: 100},
		{Day: "2026-11-12"},
	}
	if len(got) != len(want) {
		t.Fatalf("số ngày = %d, muốn %d: %+v", len(got), len(want), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("ngày %d = %+v, muốn %+v", i, got[i], want[i])
		}
	}
	all, err := metrics.DailyP95(t.Context(), d, "webhook_to_signal_ms", "", d0, d0, vn()) // nhãn rỗng: mọi nguồn
	if err != nil || len(all) != 1 || all[0].Count != 1299 || all[0].P95Ms != 5000 {
		t.Errorf("mọi nguồn = %+v, %v; muốn 1 ngày 1299 giá trị, p95 5000", all, err)
	}
}

// Giá trị rơi ngăn cuối (> 5000 ms) → p95 +Inf (QuantileFromHist), không bị cắt giả.
func TestDailyP95Overflow(t *testing.T) {
	d := openDB(t)
	d0 := time.Date(2026, 11, 10, 0, 0, 0, 0, vn())
	putHist(t, d, d0.Add(time.Hour), "webhook_to_signal_ms", "facebook", "worker@a", len(metrics.HistBoundsMs), 10)
	got, err := metrics.DailyP95(t.Context(), d, "webhook_to_signal_ms", "facebook", d0, d0, vn())
	if err != nil || len(got) != 1 || !math.IsInf(got[0].P95Ms, 1) {
		t.Fatalf("ngăn cuối: %+v, %v; muốn +Inf", got, err)
	}
}

// DailyCount cộng cột count của counter theo ngày giờ Việt Nam, mọi tiến trình; ngày không có dòng → 0.
func TestDailyCount(t *testing.T) {
	d := openDB(t)
	d0 := time.Date(2026, 11, 10, 0, 0, 0, 0, vn())
	putCount(t, d, d0.Add(2*time.Hour), "send_blocked_read_only", "acc-1", 2)
	putCount(t, d, d0.Add(3*time.Hour), "send_blocked_read_only", "acc-1", 1)
	putCount(t, d, d0.Add(3*time.Hour), "send_blocked_read_only", "acc-2", 7)  // Page khác
	putCount(t, d, d0.Add(24*time.Hour), "send_blocked_read_only", "acc-1", 4) // đúng 00:00 ngày sau
	got, err := metrics.DailyCount(t.Context(), d, "send_blocked_read_only", "acc-1", d0, d0.AddDate(0, 0, 2), vn())
	if err != nil {
		t.Fatal(err)
	}
	want := []metrics.DayCount{{Day: "2026-11-10", Count: 3}, {Day: "2026-11-11", Count: 4}, {Day: "2026-11-12"}}
	if len(got) != 3 || got[0] != want[0] || got[1] != want[1] || got[2] != want[2] {
		t.Fatalf("DailyCount = %+v, muốn %+v", got, want)
	}
}

// Khoảng sai (from sau to) → lỗi, không truy vấn.
func TestDailyRangeInvalid(t *testing.T) {
	d := openDB(t)
	d0 := time.Date(2026, 11, 10, 0, 0, 0, 0, vn())
	if _, err := metrics.DailyP95(t.Context(), d, "x", "", d0.AddDate(0, 0, 1), d0, vn()); err == nil {
		t.Error("from sau to: muốn lỗi")
	}
	if _, err := metrics.DailyCount(t.Context(), d, "x", "", d0.AddDate(0, 0, 1), d0, vn()); err == nil {
		t.Error("from sau to: muốn lỗi")
	}
}
