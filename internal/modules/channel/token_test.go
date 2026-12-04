package channel_test

import (
	"context"
	"errors"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/channel/channeltest"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
)

const testOA = "388613280878808645"

// oaStart là mốc nối OA của các test làm mới.
func oaStart() time.Time { return time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC) }

// oaFake là adapter Zalo giả (khóa "zalo"): phần nhắn tin của ConnectorAdapter, cộng OAConnector đếm số lần làm mới;
// mỗi lần làm mới trả cặp token mới "acc-<n>", "ref-<n>" sống 25 giờ; refreshErr khác nil thì trả lỗi đó.
type oaFake struct {
	*channeltest.ConnectorAdapter
	now        func() time.Time
	refreshes  atomic.Int32
	mu         sync.Mutex
	refreshErr error
	gate       chan struct{} // khác nil: RefreshToken chờ tới khi đóng (giữ hai worker cùng lúc)
	gotRefresh []logging.Secret
}

var _ channel.OAConnector = (*oaFake)(nil)

func (f *oaFake) AuthorizeURL(state string) (string, error) {
	return "https://oauth.test/?state=" + state, nil
}

// ExchangeCode: mã "code-ok" → cặp token đầu "acc-0", "ref-0"; mã khác → lỗi token hỏng.
func (f *oaFake) ExchangeCode(_ context.Context, code, _ string) (channel.OATokens, error) {
	if code != "code-ok" {
		return channel.OATokens{}, channeltest.ErrConnectAuth
	}
	return f.pair(0), nil
}

func (f *oaFake) pair(n int32) channel.OATokens {
	now := f.now().UTC()
	return channel.OATokens{
		Access: logging.Secret("acc-" + strconv.Itoa(int(n))), Refresh: logging.Secret("ref-" + strconv.Itoa(int(n))),
		AccessExpiresAt: now.Add(25 * time.Hour), RefreshExpiresAt: now.Add(89 * 24 * time.Hour),
	}
}

func (f *oaFake) RefreshToken(_ context.Context, refresh logging.Secret) (channel.OATokens, error) {
	f.mu.Lock()
	f.gotRefresh = append(f.gotRefresh, refresh)
	err, gate := f.refreshErr, f.gate
	f.mu.Unlock()
	if gate != nil {
		<-gate
	}
	if err != nil {
		return channel.OATokens{}, err
	}
	return f.pair(f.refreshes.Add(1)), nil
}

func (f *oaFake) OAInfo(context.Context, logging.Secret) (channel.PageInfo, error) {
	return channel.PageInfo{PageID: testOA, Name: "Elimaz fashion", CanMessage: true, CanModerate: true}, nil
}

// connectedOA dựng env có adapter OA giả, đặt đồng hồ ở oaStart và nối OA testOA với cặp token của lần đổi mã đầu.
func connectedOA(t *testing.T) (*connEnv, *oaFake, channel.ChannelAccount) {
	t.Helper()
	f := &oaFake{ConnectorAdapter: channeltest.NewConnectorAdapter("zalo")}
	e := newConnEnvFor(t, f.ConnectorAdapter, f)
	f.now = e.clock.Now
	e.clock.Set(oaStart())
	w := channel.Writer{Realtime: e.bus, RequestID: "req-oa"}
	var a channel.ChannelAccount
	if err := e.in(t.Context(), func(tx pgx.Tx) (err error) {
		a, err = w.ConnectOA(t.Context(), tx, e.kr, channel.ConnectOAInput{
			Channel: "zalo", OAID: testOA, Name: "Elimaz fashion", SellerID: e.seller, Tokens: f.pair(0),
		}, e.actor)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	return e, f, a
}

// routeKindTenant trả tenant của tuyến (kind, key); không có → uuid.Nil.
func (e *connEnv) routeKindTenant(kind, key string) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	if err := e.staff.Owner.Pool.QueryRow(e.t.Context(), `SELECT tenant_id FROM platform.tenant_routes
		WHERE kind = $1 AND external_key = $2`, kind, key).Scan(&id); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		e.t.Fatal(err)
	}
	return id
}

// Task 673: nối OA → tài khoản zalo token_kind zalo_oa, tuyến zalo_oa của shop, access token đọc lại được, refresh token
// mã hóa, không lệnh đăng ký webhook; ngắt → token xóa ngay, không lệnh hủy đăng ký.
func TestConnectOA(t *testing.T) {
	t.Parallel()
	e, _, a := connectedOA(t)
	if a.Channel != "zalo" || a.ExternalID != testOA || a.TokenKind != channel.TokenZaloOA || a.SendMode != "read_only" {
		t.Fatalf("tài khoản: %+v", a)
	}
	if tok, err := e.token(a.ID); err != nil || tok != "acc-0" {
		t.Fatalf("access token: %q %v", tok, err)
	}
	if got := e.routeKindTenant("zalo_oa", testOA); got != e.tenant {
		t.Errorf("tuyến zalo_oa thuộc %v, mong %v", got, e.tenant)
	}
	if n := e.count(`SELECT count(*) FROM channel.channel_accounts WHERE id = $1 AND refresh_enc IS NOT NULL
		AND refresh_enc <> convert_to('ref-0', 'UTF8') AND access_expires_at IS NOT NULL`, a.ID); n != 1 {
		t.Errorf("refresh token mã hóa và mốc hết hạn: %d dòng", n)
	}
	if n := len(e.jobStatuses(channel.SubscribePageKind)); n != 0 {
		t.Errorf("nối OA ghi %d lệnh đăng ký webhook, mong 0", n)
	}
	e.disconnect(a.ID)
	if _, err := e.token(a.ID); !errors.Is(err, channel.ErrNoCredentials) {
		t.Errorf("sau khi ngắt: %v, mong ErrNoCredentials", err)
	}
	if n := e.count(`SELECT count(*) FROM channel.channel_accounts WHERE id = $1 AND refresh_enc IS NULL
		AND access_expires_at IS NULL`, a.ID); n != 1 {
		t.Error("ngắt không xóa refresh token")
	}
	if n := len(e.jobStatuses(channel.UnsubscribePageKind)); n != 0 {
		t.Errorf("ngắt OA ghi %d lệnh hủy đăng ký, mong 0", n)
	}
}

// Làm mới: access token còn > 6 giờ → lịch không ghi lệnh; còn < 6 giờ → đúng một lệnh dù lịch chạy hai lần; hai worker
// chạy cùng lúc → Zalo chỉ bị gọi một lần với refresh token hiện tại; cặp mới được lưu; kết quả lệnh không có token ở
// dạng chữ thường; lịch chạy lại → không lệnh mới.
func TestTokenRefresh(t *testing.T) {
	t.Parallel()
	e, f, a := connectedOA(t)
	e.clock.Set(oaStart().Add(18 * time.Hour)) // còn 7 giờ
	e.runSchedule(channel.TokenRefreshSchedule)
	if n := len(e.jobStatuses(channel.TokenRefreshKind)); n != 0 {
		t.Fatalf("còn 7 giờ: %d lệnh, mong 0", n)
	}
	e.clock.Set(oaStart().Add(20 * time.Hour)) // còn 5 giờ
	e.runSchedule(channel.TokenRefreshSchedule)
	e.runSchedule(channel.TokenRefreshSchedule)
	if n := len(e.jobStatuses(channel.TokenRefreshKind)); n != 1 {
		t.Fatalf("còn 5 giờ, lịch chạy hai lần: %d lệnh, mong 1", n)
	}
	gate := make(chan struct{})
	f.mu.Lock()
	f.gate = gate
	f.mu.Unlock()
	w2 := queue.NewWorker(e.staff.App, nil, queue.WorkerOptions{
		WorkerID: "channel-oa-2/" + uuid.NewString(), Commands: commands.NewRunner(e.staff.App, e.cmds),
	})
	var wg sync.WaitGroup
	for _, w := range []*queue.Worker{e.worker, w2} {
		wg.Go(func() { e.staff.DrainJobs(t, w) })
	}
	time.AfterFunc(200*time.Millisecond, func() { close(gate) })
	wg.Wait()
	if n := f.refreshes.Load(); n != 1 {
		t.Fatalf("Zalo bị gọi làm mới %d lần, mong 1", n)
	}
	if len(f.gotRefresh) != 1 || f.gotRefresh[0] != "ref-0" {
		t.Errorf("refresh token gửi Zalo: %v", f.gotRefresh)
	}
	if tok, err := e.token(a.ID); err != nil || tok != "acc-1" {
		t.Fatalf("access token sau làm mới: %q %v", tok, err)
	}
	if got := e.jobStatuses(channel.TokenRefreshKind); len(got) != 1 || got[0] != "done" {
		t.Errorf("lệnh: %v", got)
	}
	if n := e.count(`SELECT count(*) FROM platform.jobs WHERE kind = $1 AND result::text LIKE '%acc-1%'`,
		channel.TokenRefreshKind); n != 0 {
		t.Error("kết quả lệnh chứa token ở dạng chữ thường")
	}
	e.runSchedule(channel.TokenRefreshSchedule)
	if n := len(e.jobStatuses(channel.TokenRefreshKind)); n != 1 {
		t.Errorf("sau làm mới (còn 25 giờ): %d lệnh, mong 1", n)
	}
}

// Zalo từ chối refresh token (hết hạn, đã dùng) → tài khoản degraded token_invalid kèm một cảnh báo gấp.
func TestTokenRefreshRejected(t *testing.T) {
	t.Parallel()
	e, f, a := connectedOA(t)
	f.mu.Lock()
	f.refreshErr = channeltest.ErrConnectAuth
	f.mu.Unlock()
	e.clock.Set(oaStart().Add(24 * time.Hour))
	e.runSchedule(channel.TokenRefreshSchedule)
	e.staff.DrainJobs(t, e.worker)
	if got := e.account(a.ID); got.Status != channel.StatusDegraded || got.StatusReason != channel.ReasonTokenInvalid {
		t.Fatalf("tài khoản: %s %s", got.Status, got.StatusReason)
	}
	if n := len(e.payloads(channel.AuthAlertKind)); n != 1 {
		t.Errorf("%d cảnh báo token hỏng, mong 1", n)
	}
}
