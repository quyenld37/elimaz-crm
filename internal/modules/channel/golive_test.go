package channel_test

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
)

// pageEnv là một Page mới, nhân viên thao tác, bus báo hiệu và Writer của yêu cầu requestID (dùng chung cho các test đổi
// chế độ gửi).
type pageEnv struct {
	id    uuid.UUID
	actor identity.AuthUser
	bus   *realtimetest.RecordingBus
	w     channel.Writer
}

func (e *chEnv) newPageEnv(requestID string) pageEnv {
	e.t.Helper()
	id := e.staff.ChannelAccount(e.t, e.tenant, "fakechat", "p-1", "P")
	user := e.staff.User(e.t, e.tenant, "chu@elimaz.test", "active")
	bus := &realtimetest.RecordingBus{}
	return pageEnv{
		id: id, actor: identity.AuthUser{TenantID: e.tenant, UserID: user}, bus: bus,
		w: channel.Writer{Realtime: bus, RequestID: requestID},
	}
}

// alertJobs là số lệnh cảnh báo bật gửi đã ghi.
func (e *chEnv) alertJobs() int {
	e.t.Helper()
	return e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM platform.jobs WHERE kind = $1`, channel.SendModeAlertKind)
}

// switchMode chạy SwitchSendMode của p trong một tx tenant.
func (e *chEnv) switchMode(p pageEnv, from, to string, now time.Time) (channel.ChannelAccount, error) {
	var a channel.ChannelAccount
	err := e.in(e.t.Context(), func(tx pgx.Tx) (err error) {
		a, err = p.w.SwitchSendMode(e.t.Context(), tx, p.id, from, to, p.actor, now)
		return err //nolint:wrapcheck // test
	})
	return a, err
}

// SwitchSendMode (Task 267): read_only → enabled đặt live_since = now, version+1, một audit channel.send_mode_changed,
// một báo hiệu, một lệnh cảnh báo; sai chế độ nguồn → ErrModeMismatch, không đổi gì; enabled → read_only đặt
// live_since NULL; tài khoản không có → ErrAccountNotFound; chế độ lạ → ErrInvalidSendMode.
func TestSwitchSendMode(t *testing.T) {
	t.Parallel()
	e := newChEnv(t)
	p := e.newPageEnv("req-sw")
	id, ctx, bus, w, actor := p.id, t.Context(), p.bus, p.w, p.actor
	now := time.Date(2026, 11, 29, 10, 0, 0, 0, time.UTC)
	sw := func(from, to string) (channel.ChannelAccount, error) { return e.switchMode(p, from, to, now) }
	if _, err := sw(channel.SendModeEnabled, channel.SendModeReadOnly); !errors.Is(err, channel.ErrModeMismatch) {
		t.Fatalf("sai chế độ nguồn: %v", err)
	}
	if _, err := sw(channel.SendModeReadOnly, "lạ"); !errors.Is(err, channel.ErrInvalidSendMode) {
		t.Fatalf("chế độ lạ: %v", err)
	}
	a, err := sw(channel.SendModeReadOnly, channel.SendModeEnabled)
	if err != nil || a.SendMode != channel.SendModeEnabled || a.Version != 2 || a.LiveSince == nil || !a.LiveSince.Equal(now) {
		t.Fatalf("mở gửi = %+v, %v", a, err)
	}
	if _, err := sw(channel.SendModeReadOnly, channel.SendModeEnabled); !errors.Is(err, channel.ErrModeMismatch) {
		t.Fatalf("mở lần hai: %v", err)
	}
	if n := e.alertJobs(); n != 1 {
		t.Fatalf("lệnh cảnh báo = %d, muốn 1", n)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'channel.send_mode_changed'
		AND entity_id = $1 AND request_id = 'req-sw'`, id.String()); n != 1 {
		t.Fatalf("audit = %d, muốn 1", n)
	}
	if len(bus.Signals()) != 1 {
		t.Fatalf("báo hiệu = %d, muốn 1", len(bus.Signals()))
	}
	b, err := sw(channel.SendModeEnabled, channel.SendModeReadOnly)
	if err != nil || b.SendMode != channel.SendModeReadOnly || b.Version != 3 || b.LiveSince != nil {
		t.Fatalf("lùi = %+v, %v", b, err)
	}
	if err := e.in(ctx, func(tx pgx.Tx) error {
		_, err := w.SwitchSendMode(ctx, tx, uuid.UUID{1}, channel.SendModeReadOnly, channel.SendModeEnabled, actor, now)
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, channel.ErrAccountNotFound) {
		t.Fatalf("không có tài khoản: %v", err)
	}
}

// 20 yêu cầu mở gửi song song cùng một Page: đúng một yêu cầu thắng, 19 còn lại ErrModeMismatch; một lệnh cảnh báo.
func TestSwitchSendMode_Concurrent(t *testing.T) {
	t.Parallel()
	e := newChEnv(t)
	p := e.newPageEnv("req-conc")
	var wg sync.WaitGroup
	var mu sync.Mutex
	ok, mismatch := 0, 0
	for range 20 {
		wg.Go(func() {
			_, err := e.switchMode(p, channel.SendModeReadOnly, channel.SendModeEnabled, time.Now().UTC())
			mu.Lock()
			defer mu.Unlock()
			switch {
			case err == nil:
				ok++
			case errors.Is(err, channel.ErrModeMismatch):
				mismatch++
			default:
				t.Errorf("lỗi lạ: %v", err)
			}
		})
	}
	wg.Wait()
	if ok != 1 || mismatch != 19 {
		t.Fatalf("thắng %d, mode_mismatch %d; muốn 1 và 19", ok, mismatch)
	}
	if n := e.alertJobs(); n != 1 {
		t.Fatalf("lệnh cảnh báo = %d, muốn 1", n)
	}
}
