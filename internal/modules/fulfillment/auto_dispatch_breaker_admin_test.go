package fulfillment_test

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/carriers/fake"
)

// Trạng thái cầu dao tính theo giờ (Task 602): đóng khi < 3 lỗi, mở tới hết lúc dừng, nửa mở sau đó.
func TestBreakerStatus(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 11, 30, 3, 0, 0, 0, time.UTC)
	until := now.Add(5 * time.Minute)
	past := now.Add(-time.Minute)
	stale := now.Add(-11 * time.Minute)
	cases := []struct {
		name string
		b    fulfillment.BreakerState
		want string
	}{
		{"trống", fulfillment.BreakerState{}, fulfillment.BreakerClosed},
		{"2 lỗi", fulfillment.BreakerState{Failures: 2, LastFailure: "timeout"}, fulfillment.BreakerClosed},
		{"3 lỗi còn hạn", fulfillment.BreakerState{Failures: 3, OpenUntil: &until}, fulfillment.BreakerOpen},
		{"hết hạn, chưa ai thử", fulfillment.BreakerState{Failures: 3, OpenUntil: &past}, fulfillment.BreakerHalfOpen},
		{"hết hạn, đang có lượt thử", fulfillment.BreakerState{Failures: 3, OpenUntil: &past, ProbeAt: &now}, fulfillment.BreakerOpen},
		{"hết hạn, lượt thử quá hạn", fulfillment.BreakerState{Failures: 4, OpenUntil: &past, ProbeAt: &stale}, fulfillment.BreakerHalfOpen},
	}
	for _, c := range cases {
		if got := c.b.Status(now); got != c.want {
			t.Errorf("%s: mong %s, có %s", c.name, c.want, got)
		}
	}
}

// newTimeoutEnv dựng môi trường tự gửi mà báo phí của hãng luôn quá hạn, kèm 4 đơn web cũ đủ lâu để được chấm (phone là
// 9 số đầu của SĐT, thêm 1 chữ số theo đơn). Một lượt chạy cho 3 lỗi liên tiếp: cầu dao mở.
func newTimeoutEnv(t *testing.T, phone string) (*autoEnv, []uuid.UUID) {
	t.Helper()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	a.quote.set(0, &fulfillment.CarrierError{Class: fulfillment.ClassUnknownOutcome, Code: "timeout"})
	ids := make([]uuid.UUID, 4)
	for i := range ids {
		ids[i] = a.webOrder(phone+string(rune('1'+i)), a.now().Add(time.Duration(-54+i)*time.Minute)).ID
	}
	return a, ids
}

// Mở lại cầu dao (Task 602): cầu dao đang mở → đóng, về 0 lỗi, việc nền đi tiếp ngay; đang đóng → không đổi gì, không
// lỗi; hãng chưa có dòng → ErrBreakerNotFound.
func TestResetAutoDispatchBreaker(t *testing.T) {
	t.Parallel()
	a, _ := newTimeoutEnv(t, "090300000")
	a.run()
	if b := a.breaker(fake.Key); b.Status(a.now()) != fulfillment.BreakerOpen || b.Failures != 3 {
		t.Fatalf("cầu dao phải đang mở: %+v", b)
	}
	reset := func(key string) (fulfillment.BreakerState, error) {
		var before fulfillment.BreakerState
		err := a.app(func(tx pgx.Tx) (err error) {
			before, err = fulfillment.ResetAutoDispatchBreaker(a.t.Context(), tx, key)
			return err //nolint:wrapcheck // test
		})
		return before, err
	}
	if _, err := reset("khong-co"); !errors.Is(err, fulfillment.ErrBreakerNotFound) {
		t.Fatalf("hãng chưa có dòng: %v", err)
	}
	before, err := reset(fake.Key)
	if err != nil || before.Failures != 3 || before.LastFailure != "timeout" {
		t.Fatalf("mở lại: %+v, %v", before, err)
	}
	b := a.breaker(fake.Key)
	if b.Status(a.now()) != fulfillment.BreakerClosed || b.Failures != 0 || b.OpenUntil != nil || b.OpenedAt != nil || b.ProbeAt != nil || b.LastFailure != "" {
		t.Fatalf("sau mở lại: %+v", b)
	}
	// Lặp lại: vẫn thành công, không đổi gì.
	if before, err = reset(fake.Key); err != nil || before.Failures != 0 {
		t.Fatalf("mở lại lần hai: %+v, %v", before, err)
	}
	// Việc nền gọi hãng lại ngay (không chờ hết 10 phút): hãng vẫn lỗi → đếm lại từ 0, chưa mở sau 2 đơn.
	calls := a.quoteCalls()
	a.run()
	if a.quoteCalls() == calls {
		t.Fatal("sau mở lại việc nền phải gọi hãng ngay")
	}
}
