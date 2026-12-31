package cash_test

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/observability"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// healthRun chạy một kỳ tự kiểm kết nối của shop.
func (e *attemptEnv) healthRun() cash.HealthRun {
	e.t.Helper()
	run, err := e.svc.CheckProviders(e.t.Context(), e.tenant)
	if err != nil {
		e.t.Fatalf("tự kiểm kết nối: %v", err)
	}
	return run
}

// nextRun đẩy đồng hồ qua một kỳ (2 phút) rồi chạy kỳ tự kiểm.
func (e *attemptEnv) nextRun() cash.HealthRun {
	e.t.Helper()
	e.now = e.now.Add(2 * time.Minute)
	return e.healthRun()
}

func (e *attemptEnv) conn() (s cash.ConnectionStatus) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
		s, err = e.svc.PaymentConnection(ctx, tx)
		return err //nolint:wrapcheck // test
	})
	return s
}

// alertsWith là các cảnh báo đã gửi có key bắt đầu bằng prefix.
func (e *attemptEnv) alertsWith(prefix string) []string {
	var out []string
	for _, a := range e.alerts.sent {
		if strings.HasPrefix(a, prefix) {
			out = append(out, a)
		}
	}
	return out
}

func (e *attemptEnv) wantAlerts(when string, lost, recovered int) {
	e.t.Helper()
	if l, r := len(e.alertsWith("payment-provider-lost:")), len(e.alertsWith("payment-provider-recovered:")); l != lost || r != recovered {
		e.t.Errorf("%s: %d tin mất, %d tin nối lại; muốn %d, %d (%v)", when, l, r, lost, recovered, e.alerts.sent)
	}
}

// pullMark là mốc tải bù của tài khoản (nil: không còn).
func (e *attemptEnv) pullMark() (at *time.Time) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		return tx.QueryRow(ctx, "SELECT pull_pending_since FROM cash.payment_provider_accounts").Scan(&at)
	})
	return at
}

// Lịch tự kiểm: SePay không trả lời 2 kỳ liền chưa dựng băng, kỳ thứ 3 mới dựng và mốc là lần lỗi đầu; cảnh báo gửi đúng một
// lần; một kỳ đạt là băng tự mất, tin nối lại gửi đúng một lần. Lệnh chạy lại ngay trong kỳ không Ping thêm (không tính thêm lỗi).
func TestHealth_StreakRule(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	e.bank.set(cash.ErrProviderUnavailable)
	t0 := e.now
	if run := e.healthRun(); run.Checked != 1 || run.Lost != 0 || !e.conn().Connected {
		t.Fatalf("lỗi lần 1: %+v %+v", run, e.conn())
	}
	if run := e.healthRun(); run.Checked != 0 || e.bank.called() != 1 {
		t.Errorf("chạy lại ngay trong kỳ mà vẫn gọi nhà cung cấp: %+v, %d lần", run, e.bank.called())
	}
	if run := e.nextRun(); run.Lost != 0 || !e.conn().Connected {
		t.Fatalf("lỗi lần 2: %+v", run)
	}
	e.wantAlerts("chưa mất", 0, 0)
	run := e.nextRun()
	s := e.conn()
	if run.Lost != 1 || s.Connected || s.Since == nil || !s.Since.Equal(t0) || s.Cause != cash.CauseUnavailable {
		t.Fatalf("lỗi lần 3: %+v %+v, muốn mất từ %s", run, s, t0)
	}
	e.wantAlerts("vừa mất", 1, 0)
	if a := e.alertsWith("payment-provider-lost:")[0]; !strings.Contains(a, "|"+observability.SeverityUrgent+"|") ||
		strings.Contains(a, payAPIKey) || strings.Contains(a, payAccountNo) {
		t.Errorf("tin mất kết nối: %q", a)
	}
	if e.nextRun(); e.conn().Connected || !e.conn().Since.Equal(t0) {
		t.Errorf("lỗi lần 4: %+v", e.conn())
	}
	e.wantAlerts("còn mất", 1, 0)

	e.bank.set(nil)
	if run := e.nextRun(); run.Lost != 0 || !e.conn().Connected || e.conn().Since != nil || e.conn().Cause != "" {
		t.Fatalf("nối lại: %+v %+v", run, e.conn())
	}
	e.wantAlerts("vừa nối lại", 1, 1)
	e.nextRun()
	e.wantAlerts("đang nối", 1, 1)
	// Một lần chập chờn giữa lúc đang nối: không băng, không tin.
	e.bank.set(cash.ErrProviderUnavailable)
	e.nextRun()
	e.bank.set(nil)
	if e.nextRun(); !e.conn().Connected {
		t.Error("một lần chập chờn mà dựng băng")
	}
	e.wantAlerts("chập chờn", 1, 1)
}

// Câu trả lời hỏng rõ thì mất ngay ở kỳ đầu, kèm đúng nguyên nhân và mã kết quả: khóa sai, không có tài khoản, tài khoản ngân
// hàng tắt kết nối bên SePay. Mỗi lần mất một tin, mỗi lần nối lại một tin.
func TestHealth_DefiniteCausesLoseAtOnce(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	for i, c := range []struct {
		err           error
		seen          bool
		result, cause string
	}{
		{fmt.Errorf("401: %w", cash.ErrProviderRejected), false, "sepay_credentials", cash.CauseCredentials},
		{nil, false, "sepay_account_missing", cash.CauseAccountMissing},
		{cash.ErrBankLinkInactive, true, "sepay_bank_inactive", cash.CauseBankInactive},
	} {
		e.bank.err, e.bank.seen = c.err, c.seen
		at := e.now.Add(2 * time.Minute)
		run := e.nextRun()
		s := e.conn()
		if run.Lost != 1 || s.Connected || s.Cause != c.cause || s.Since == nil || !s.Since.Equal(at) ||
			e.count("SELECT count(*) FROM cash.payment_provider_accounts WHERE last_check_result = $1", c.result) != 1 {
			t.Errorf("%s: %+v %+v", c.result, run, s)
		}
		e.wantAlerts(c.result+" mất", i+1, i)
		e.bank.err, e.bank.seen = nil, true
		if e.nextRun(); !e.conn().Connected {
			t.Errorf("%s: kiểm đạt mà còn băng", c.result)
		}
		e.wantAlerts(c.result+" nối lại", i+1, i+1)
	}
}

// Cảnh báo gửi lỗi thì kỳ sau gửi lại, vẫn chỉ một tin cho một lần chuyển trạng thái; kết quả kỳ ghi alertFailed.
func TestHealth_AlertRetriedUntilSent(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	e.bank.set(cash.ErrProviderRejected)
	e.alerts.err = cash.ErrProviderUnavailable // lỗi nào cũng được: Telegram không nhận
	if run := e.nextRun(); !run.AlertFailed || run.Lost != 1 {
		t.Fatalf("gửi lỗi: %+v", run)
	}
	e.alerts.err = nil
	if run := e.nextRun(); run.AlertFailed {
		t.Errorf("gửi lại được: %+v", run)
	}
	e.nextRun()
	e.wantAlerts("gửi lại", 1, 0)
}

// Nối lại sau khi mất: tự tải giao dịch từ lúc bắt đầu mất trừ 5 phút tới giờ, qua đường Tải giao dịch (nguồn pull, chống ghi
// trùng). Tải lỗi thì vẫn là đã nối lại, mốc còn đó và có cảnh báo; kỳ sau tải lại tới khi được; xong thì thôi không tải nữa.
func TestHealth_RecoveryPull(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	id := e.latestAccount()
	e.bank.set(cash.ErrProviderRejected)
	e.nextRun()
	t0 := e.now
	e.now = e.now.Add(3 * time.Hour) // tiền về lúc đang mất kết nối, webhook không tới
	missed := apiTxn(e.transfer("1", "khong co ma", 50000))
	e.now = e.now.Add(2 * time.Hour)
	e.bank.set(nil, missed)
	e.bank.listErr = cash.ErrProviderUnavailable
	run := e.nextRun()
	if run.Lost != 0 || !e.conn().Connected || !run.PullPending || run.Pulled != 0 || e.txnCount() != 0 ||
		e.pullMark() == nil || !e.pullMark().Equal(t0) {
		t.Fatalf("nối lại nhưng tải lỗi: %+v, mốc %v", run, e.pullMark())
	}
	if len(e.alertsWith("payment-catchup-failed:")) != 1 {
		t.Errorf("tải bù lỗi phải có cảnh báo: %v", e.alerts.sent)
	}
	if want := t0.Add(-5 * time.Minute); !e.bank.firstFrom.Equal(want) {
		t.Errorf("tải bù từ %s, muốn %s", e.bank.firstFrom, want)
	}
	e.bank.listErr = nil
	run = e.nextRun()
	if run.Pulled != 1 || run.PullPending || e.pullMark() != nil || !e.bank.to.Equal(e.now) ||
		e.count("SELECT count(*) FROM cash.bank_transactions WHERE source = 'pull'") != 1 {
		t.Fatalf("tải lại: %+v, mốc %v, tới %s", run, e.pullMark(), e.bank.to)
	}
	audits := e.audits.of(id)
	if len(audits) != 1 || audits[0].Action != cash.AuditBankAutoPull || audits[0].After["added"] != 1 || audits[0].After["done"] != true {
		t.Errorf("audit tự tải bù: %+v", audits)
	}
	lists := e.bank.lists
	if run := e.nextRun(); run.Pulled != 0 || e.bank.lists != lists || e.txnCount() != 1 {
		t.Errorf("đã tải xong mà còn tải: %+v", run)
	}
}

// Mốc tải bù cũ hơn 31 ngày: chỉ tải 31 ngày gần nhất (trần của nút Tải giao dịch), từng đoạn một ngày.
func TestHealth_RecoveryPull_CapAt31Days(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	e.staff.ExecSQL(t, e.tenant, `UPDATE cash.payment_provider_accounts SET last_check_result = 'ok', pull_pending_since = $1`,
		e.now.Add(-40*24*time.Hour))
	e.now = e.now.Add(-2 * time.Minute)
	run := e.nextRun()
	if want := e.now.Add(-31 * 24 * time.Hour); run.PullPending || !e.bank.firstFrom.Equal(want) || e.bank.lists != 31 ||
		!e.bank.to.Equal(e.now) || e.pullMark() != nil {
		t.Errorf("trần 31 ngày: %+v, từ %s (muốn %s), %d đoạn, mốc %v", run, e.bank.firstFrom, want, e.bank.lists, e.pullMark())
	}
}

// Lệnh hết giờ giữa lúc tải bù nhiều ngày: đoạn đã tải xong (tiền đã vào sổ) vẫn có audit và mốc đã dời tới cuối đoạn đó, tin
// báo tải bù chưa xong vẫn đi; kỳ sau tải tiếp phần còn lại.
func TestHealth_RecoveryPull_CutMidway(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	id := e.latestAccount()
	start := e.now.Add(-72 * time.Hour)
	e.staff.ExecSQL(t, e.tenant, `UPDATE cash.payment_provider_accounts SET last_check_result = 'ok', pull_pending_since = $1`, start)
	old := e.transfer("1", "khong co ma", 50000)
	old.OccurredAt = start.Add(time.Hour)
	e.bank.set(nil, apiTxn(old))
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	e.bank.onList = func(lists int) {
		if lists == 2 {
			cancel() // lệnh hết giờ khi đang tải đoạn thứ hai
		}
	}
	run, err := e.svc.CheckProviders(ctx, e.tenant)
	audits := e.audits.of(id)
	if err != nil || !run.PullPending || run.Pulled != 1 || len(audits) == 0 || audits[0].After["added"] != 1 ||
		audits[0].After["done"] != false || e.pullMark() == nil || !e.pullMark().After(start) {
		t.Fatalf("bị cắt giữa chừng: %+v %v, audit %+v, mốc %v", run, err, audits, e.pullMark())
	}
	if len(e.alertsWith("payment-catchup-failed:")) != 1 {
		t.Errorf("tải bù bị cắt phải có cảnh báo: %v", e.alerts.sent)
	}
	e.bank.onList = nil
	if run := e.nextRun(); run.PullPending || run.Pulled != 0 || e.pullMark() != nil || e.txnCount() != 1 {
		t.Errorf("kỳ sau tải tiếp: %+v, mốc %v", run, e.pullMark())
	}
}

// Một đoạn tải bù lỗi giữa chừng (một dòng ghi được, một dòng database từ chối): khoản đã ghi vẫn có audit với đúng số, mốc
// giữ nguyên để kỳ sau tải lại, có cảnh báo.
func TestHealth_RecoveryPull_PartialChunk(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	id := e.latestAccount()
	start := e.now.Add(-2 * time.Hour)
	e.staff.ExecSQL(t, e.tenant, `UPDATE cash.payment_provider_accounts SET last_check_result = 'ok', pull_pending_since = $1`, start)
	good, bad := apiTxn(e.transfer("1", "khong co ma", 50000)), apiTxn(e.transfer("2", "khong co ma", 70000))
	bad.BankRef = "FT\x00" // PostgreSQL không nhận byte 0 trong text: dòng này luôn ghi lỗi
	e.bank.set(nil, good, bad)
	run := e.nextRun()
	audits := e.audits.of(id)
	if !run.PullPending || run.Pulled != 1 || e.txnCount() != 1 || len(audits) != 1 || audits[0].After["added"] != 1 ||
		audits[0].After["failed"] != true || e.pullMark() == nil || !e.pullMark().Equal(start) {
		t.Fatalf("đoạn lỗi giữa chừng: %+v, audit %+v, mốc %v", run, audits, e.pullMark())
	}
	if len(e.alertsWith("payment-catchup-failed:")) != 1 {
		t.Errorf("tải bù lỗi phải có cảnh báo: %v", e.alerts.sent)
	}
	// Kỳ sau: dòng đã ghi là bỏ qua, không thêm audit (không ghi thêm tiền), mốc vẫn giữ vì dòng kia còn lỗi.
	if run := e.nextRun(); run.Pulled != 0 || !run.PullPending || len(e.audits.of(id)) != 1 || e.txnCount() != 1 {
		t.Errorf("kỳ sau: %+v, %d audit", run, len(e.audits.of(id)))
	}
}

// Nút Kiểm tra kết nối có hiệu lực ngay cả hai chiều: bấm gặp lỗi (dù chỉ là chưa gọi được) thì dựng băng ngay, bấm đạt thì
// băng mất ngay; kỳ tự kiểm kế tải bù khoảng đã mất. Sửa khóa lúc đang mất: băng hạ như trước nay, mốc tải bù được giữ.
func TestHealth_ManualCheckBothWays(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	id := e.latestAccount()
	i := slices.IndexFunc(e.mod.CommandHandlers(), func(h commands.Handler) bool { return h.Kind().Name == cash.CheckProviderKind })
	cmd := e.mod.CommandHandlers()[i]
	e.bank.set(cash.ErrProviderUnavailable)
	t0 := e.now
	if got := e.checkOnce(cmd, id, false); got != "sepay_unavailable" || e.conn().Connected || !e.conn().Since.Equal(t0) ||
		e.conn().Cause != cash.CauseUnavailable {
		t.Fatalf("bấm kiểm gặp lỗi: %q %+v", got, e.conn())
	}
	e.now = e.now.Add(10 * time.Minute)
	e.bank.set(nil)
	if got := e.checkOnce(cmd, id, false); got != "ok" || !e.conn().Connected || e.pullMark() == nil || !e.pullMark().Equal(t0) {
		t.Fatalf("bấm kiểm đạt: %q %+v, mốc %v", got, e.conn(), e.pullMark())
	}
	if run := e.nextRun(); run.PullPending || e.pullMark() != nil || !e.bank.firstFrom.Equal(t0.Add(-5*time.Minute)) {
		t.Errorf("kỳ sau khi bấm đạt: %+v, tải từ %s", run, e.bank.firstFrom)
	}
	e.wantAlerts("mất rồi nối lại giữa hai kỳ", 0, 0) // chưa kỳ nào kịp báo mất thì cũng không báo nối lại

	e.bank.set(cash.ErrProviderRejected)
	e.nextRun()
	t1 := e.now
	e.wantAlerts("khóa sai", 1, 0)
	version := e.count("SELECT version FROM cash.payment_provider_accounts WHERE id = $1", id)
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		_, err := e.svc.PutProviderKeys(ctx, tx, id, version, cash.ProviderKeys{API: "khoa-api-moi"})
		return err //nolint:wrapcheck // test
	})
	if !e.conn().Connected || e.pullMark() == nil || !e.pullMark().Equal(t1) {
		t.Fatalf("sửa khóa lúc đang mất: %+v, mốc %v", e.conn(), e.pullMark())
	}
	e.wantAlerts("vừa sửa khóa, chưa kiểm lại", 1, 0)
	e.bank.set(nil)
	if run := e.nextRun(); run.PullPending || e.pullMark() != nil {
		t.Errorf("kỳ sau khi sửa khóa: %+v", run)
	}
	e.wantAlerts("khóa mới đạt", 1, 1)
}

// Shop nào kiểm tài khoản shop đó: shop A mất kết nối thì shop B vẫn nối, kỳ của B không đụng tài khoản của A. Tài khoản tạm
// dừng không bị kiểm. Chưa nối lớp nối thì không làm gì.
func TestHealth_TenantIsolation(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	b := e.staff.Tenant(t, "B")
	asB := func(fn func(ctx context.Context, tx pgx.Tx) error) {
		t.Helper()
		if err := tenancy.WithTenant(t.Context(), e.staff.App, b, func(tx pgx.Tx) error { return fn(t.Context(), tx) }); err != nil {
			t.Fatal(err)
		}
	}
	asB(func(ctx context.Context, tx pgx.Tx) error {
		acc, err := e.svc.CreateProviderAccount(ctx, tx, b, payInput())
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = e.svc.PutProviderKeys(ctx, tx, acc.ID, acc.Version, cash.ProviderKeys{API: payAPIKey, Webhook: payWebhookKey})
		return err //nolint:wrapcheck // test
	})
	e.bank.set(cash.ErrProviderRejected)
	e.nextRun()
	var connB cash.ConnectionStatus
	asB(func(ctx context.Context, tx pgx.Tx) (err error) {
		connB, err = e.svc.PaymentConnection(ctx, tx)
		return err //nolint:wrapcheck // test
	})
	if e.conn().Connected || !connB.Connected {
		t.Fatalf("A mất mà B: %+v", connB)
	}
	e.bank.set(nil)
	if run, err := e.svc.CheckProviders(t.Context(), b); err != nil || run.Checked != 1 || run.Lost != 0 {
		t.Errorf("kỳ của B: %+v %v", run, err)
	}
	if e.conn().Connected {
		t.Error("kỳ của B làm A hết mất kết nối")
	}
	e.wantAlerts("chỉ A", 1, 0)

	// Tạm dừng: không kiểm; đợt mất mới của tài khoản tạm dừng (bấm kiểm gặp lỗi) không gửi tin.
	e.staff.ExecSQL(t, e.tenant, "UPDATE cash.payment_provider_accounts SET status = 'paused', lost_since = lost_since + interval '1 second'")
	calls := e.bank.called()
	if run := e.nextRun(); run.Checked != 0 || e.bank.called() != calls || run.AlertFailed {
		t.Errorf("tài khoản tạm dừng mà vẫn kiểm: %+v", run)
	}
	e.wantAlerts("tạm dừng", 1, 0)
	bare := cash.New(cash.Deps{DB: e.staff.App, Queue: queue.NewQueue()})
	if run, err := bare.Service.CheckProviders(t.Context(), e.tenant); err != nil || run != (cash.HealthRun{}) {
		t.Errorf("chưa nối lớp nối: %+v %v", run, err)
	}
}

// Module có lịch cash.check_providers 2 phút một lần theo tenant và lệnh cùng tên; lệnh chạy được, kết quả là HealthRun, không
// mang khóa hay số tài khoản; SePay lỗi vẫn là lệnh xong (lỗi nằm ở tình trạng nối, không thành lệnh hết hạn).
func TestHealth_ScheduleAndCommand(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	i := slices.IndexFunc(e.mod.CommandHandlers(), func(h commands.Handler) bool { return h.Kind().Name == cash.CheckProvidersSchedule })
	found := false
	for _, s := range e.mod.Schedules() {
		found = found || s.Name == cash.CheckProvidersSchedule && s.PerTenant && s.Every == 2*time.Minute
	}
	if i < 0 || !found {
		t.Fatal("module chưa có lịch, lệnh tự kiểm kết nối")
	}
	cmd := e.mod.CommandHandlers()[i]
	e.bank.set(cash.ErrProviderUnavailable)
	var out cash.HealthRun
	res, err := cmd.Execute(t.Context(), queue.Job{ID: uuid.New(), TenantID: &e.tenant, Payload: []byte(`{}`)})
	if err != nil || res.Status != commands.StatusDone || json.Unmarshal(res.Result, &out) != nil || out.Checked != 1 ||
		strings.Contains(string(res.Result), payAPIKey) || strings.Contains(string(res.Result), payAccountNo) {
		t.Errorf("chạy lệnh: %+v %v", res, err)
	}
	if res, err := cmd.Execute(t.Context(), queue.Job{ID: uuid.New()}); err != nil || res.Status != commands.StatusRejected {
		t.Errorf("lệnh không có tenant: %+v %v", res, err)
	}
}
