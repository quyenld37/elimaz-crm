package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
)

const (
	opsCashier = "thu-ngan-tt6@elimaz.test"
	opsOwner   = "chu-shop-tt6@elimaz.test"
)

// opsBank là nhà cung cấp giả của test HTTP: trả txns hay err, nhớ khoảng ngày được hỏi.
type opsBank struct {
	mu       sync.Mutex
	txns     []cash.Incoming
	err      error
	calls    int
	from, to time.Time
}

func (b *opsBank) ListIncoming(_ context.Context, _ cash.Credentials, from, to time.Time) ([]cash.Incoming, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.calls, b.from, b.to = b.calls+1, from, to
	return b.txns, b.err
}

func (b *opsBank) Ping(context.Context, cash.Credentials) (bool, error) { return true, nil }

// newPayOpsEnv là newPrepaidEnv có tài khoản nhận tiền đủ khóa, link trên đơn bật, nhà cung cấp giả, một người chỉ có
// cash.payments.record và một người chỉ có payment.settings.manage.
func newPayOpsEnv(t *testing.T) (*orderAPIEnv, *opsBank) {
	t.Helper()
	e := newOrderConfirmEnv(t)
	for email, perm := range map[string]string{opsCashier: "cash.payments.record", opsOwner: "payment.settings.manage"} {
		e.staff.Grant(t, e.shop.Tenant, e.staff.User(t, e.shop.Tenant, email, "active"), []string{perm}, "all", "")
	}
	e.bankOn()
	bank := &opsBank{}
	d := testServerDeps(t, e.staff, e.keys, 0)
	d.Cash = cash.New(cash.Deps{
		DB: e.staff.App, Keys: payKeys(t), Queue: queue.NewQueue(), Events: events.NewRegistry(),
		Providers: map[string]cash.Provider{cash.ProviderSePay: bank}, Audit: RecordCashAudit,
	}).Service
	e.srv = NewServer(d)
	return e, bank
}

func (e *orderAPIEnv) opsAudits(action string) int {
	e.t.Helper()
	return e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = $1`, action)
}

// Kiểm tra lại trên đơn: nhà cung cấp lỗi → 503 payment_provider_unavailable, gửi lại cùng khóa được; hỏi được thì tiền vào
// đơn, có audit không mang số tài khoản. Cần order.update; đơn không có lượt → 404.
func TestRecheckOrderPayment_HTTP(t *testing.T) {
	t.Parallel()
	e, bank := newPayOpsEnv(t)
	v := e.variant(e.shop.Seller, 250000, 5)
	o := e.mustCreate("rc0", m2Body("confirmed", fullAddr, 0, m2Line(v, 2, 0)))
	id := o["id"]
	expect(t, "đơn chưa có lượt", e.orderAction(confirmSale, "rc1", id, "payment-recheck", ""), http.StatusNotFound, "not_found")
	l := mustOK(t, "tạo link", e.orderAction(confirmSale, "rc2", id, "payment-link", ""), http.StatusOK)
	a, _ := l["attempt"].(map[string]any)
	expect(t, "không có order.update", e.orderAction(opsCashier, "rc3", id, "payment-recheck", ""), http.StatusForbidden, "forbidden")
	expect(t, "đơn lạ", e.orderAction(confirmSale, "rc4", uuid.NewString(), "payment-recheck", ""), http.StatusNotFound, "not_found")
	if bank.calls != 0 {
		t.Fatalf("chưa tới lượt nào mà đã gọi nhà cung cấp %d lần", bank.calls)
	}

	bank.err = fmt.Errorf("quá hạn: %w", cash.ErrProviderUnavailable)
	expect(t, "nhà cung cấp lỗi", e.orderAction(confirmSale, "rc5", id, "payment-recheck", ""), http.StatusServiceUnavailable, "payment_provider_unavailable")
	bank.err = fmt.Errorf("401: %w", cash.ErrProviderRejected)
	expect(t, "khóa sai", e.orderAction(confirmSale, "rc5", id, "payment-recheck", ""), http.StatusServiceUnavailable, "payment_provider_unavailable")
	if e.opsAudits("order.payment_recheck") != 0 || e.count(`SELECT count(*) FROM cash.bank_transactions`) != 0 {
		t.Error("hỏi lỗi mà có audit hay giao dịch")
	}

	bank.err = nil
	bank.txns = []cash.Incoming{{
		ProviderTxnID: uuid.NewString(), Amount: 500000, OccurredAt: time.Now().UTC(),
		Content: logging.Text("KHACH CK " + fmt.Sprint(a["transferCode"])), BankRef: "FT1",
	}}
	got := mustOK(t, "hỏi được", e.orderAction(confirmSale, "rc5", id, "payment-recheck", ""), http.StatusOK)
	if got["added"] != float64(1) || got["skipped"] != float64(0) {
		t.Errorf("kết quả: %v", got)
	}
	wantAttempt(t, "sau khi hỏi", e.orderBody(id), 500000, cash.AttemptPaid)
	again := mustOK(t, "hỏi lần nữa", e.orderAction(confirmSale, "rc6", id, "payment-recheck", ""), http.StatusOK)
	if again["added"] != float64(0) || again["skipped"] != float64(1) || e.count(`SELECT count(*) FROM cash.payments WHERE order_id = $1`, id) != 1 {
		t.Errorf("hỏi lần hai: %v", again)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.payment_recheck' AND entity_id = $1::text
		AND strpos(audit_logs::text, $2) = 0`, id, payAccountNo); n != 2 {
		t.Errorf("%d dòng audit hỏi lại (không mang số tài khoản), muốn 2", n)
	}
}

// Tải giao dịch theo khoảng ngày: ngày theo giờ Việt Nam, tính cả hai đầu; quá 31 ngày, ngược → 422; lỗi nhà cung cấp → 503; tải
// hai lần không thêm dòng. Cần cash.payments.record.
func TestPullBankTransactions_HTTP(t *testing.T) {
	t.Parallel()
	e, bank := newPayOpsEnv(t)
	const path = "/api/v1/bank-transactions/pull"
	pull := func(email, key, from, to string) (int, map[string]any) {
		rec := serveAs(e.srv, e.keys, http.MethodPost, path, email, key, fmt.Sprintf(`{"from":%q,"to":%q}`, from, to))
		return rec.Code, decodeJSON(t, rec)
	}
	if code, b := pull(opsOwner, "p1", "2026-12-01", "2026-12-02"); code != http.StatusForbidden {
		t.Errorf("không có cash.payments.record: %d %v", code, b)
	}
	for what, c := range map[string][2]string{"quá 31 ngày": {"2026-11-30", "2026-12-31"}, "ngược": {"2026-12-02", "2026-12-01"}} {
		if code, b := pull(opsCashier, "p2-"+c[0], c[0], c[1]); code != http.StatusUnprocessableEntity || b["error"] != "invalid_input" {
			t.Errorf("%s: %d %v", what, code, b)
		}
	}
	if bank.calls != 0 {
		t.Fatalf("khoảng ngày sai mà gọi nhà cung cấp %d lần", bank.calls)
	}
	bank.err = cash.ErrProviderUnavailable
	if code, b := pull(opsCashier, "p3", "2026-12-01", "2026-12-31"); code != http.StatusServiceUnavailable || b["error"] != "payment_provider_unavailable" {
		t.Errorf("nhà cung cấp lỗi: %d %v", code, b)
	}
	// Tải lỗi giữa chừng vẫn để lại dấu người bấm (TT-7), không có số tài khoản.
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'cash.bank_transactions.pull_failed'
		AND strpos(audit_logs::text, $1) = 0`, payAccountNo); n != 1 {
		t.Errorf("%d dòng audit tải giao dịch lỗi, muốn 1", n)
	}
	bank.err = nil
	bank.txns = []cash.Incoming{{
		ProviderTxnID: uuid.NewString(), Amount: 70000, OccurredAt: time.Date(2026, 12, 15, 3, 0, 0, 0, time.UTC),
		Content: "khong co ma don", BankRef: "FT9",
	}}
	code, b := pull(opsCashier, "p3", "2026-12-01", "2026-12-31") // cùng khóa với lần lỗi: được xét lại
	if code != http.StatusOK || b["added"] != float64(1) || b["skipped"] != float64(0) {
		t.Fatalf("tải: %d %v", code, b)
	}
	ict := time.FixedZone("ICT", 7*3600)
	if !bank.from.Equal(time.Date(2026, 12, 1, 0, 0, 0, 0, ict)) || !bank.to.Equal(time.Date(2026, 12, 31, 23, 59, 59, 0, ict)) {
		t.Errorf("khoảng hỏi %s đến %s", bank.from, bank.to)
	}
	if code, b := pull(opsCashier, "p4", "2026-12-01", "2026-12-31"); code != http.StatusOK || b["added"] != float64(0) || b["skipped"] != float64(1) {
		t.Errorf("tải lần hai: %d %v", code, b)
	}
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE source = 'pull' AND state = 'review'`); n != 1 {
		t.Errorf("%d giao dịch, muốn 1", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'cash.bank_transactions.pull'
		AND strpos(audit_logs::text, $1) = 0 AND strpos(audit_logs::text, 'khong co ma') = 0`, payAccountNo); n != 2 {
		t.Errorf("%d dòng audit tải giao dịch, muốn 2", n)
	}
}

// Kiểm tra kết nối: 202 kèm jobId, lệnh nằm trong hàng đợi, audit có jobId mà không có khóa, số tài khoản. Cần
// payment.settings.manage; tài khoản lạ → 404.
func TestCheckPaymentAccount_HTTP(t *testing.T) {
	t.Parallel()
	e, _ := newPayOpsEnv(t)
	var id, payload string
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT id::text FROM cash.payment_provider_accounts`).Scan(&id)
	})
	path := func(id string) string { return "/api/v1/payment-accounts/" + id + "/check" }
	expect(t, "không quyền", serveAs(e.srv, e.keys, http.MethodPost, path(id), opsCashier, "c1", ""), http.StatusForbidden, "forbidden")
	expect(t, "tài khoản lạ", serveAs(e.srv, e.keys, http.MethodPost, path(uuid.NewString()), opsOwner, "c2", ""), http.StatusNotFound, "not_found")
	got := mustOK(t, "kiểm", serveAs(e.srv, e.keys, http.MethodPost, path(id), opsOwner, "c3", ""), http.StatusAccepted)
	job := fmt.Sprint(got["jobId"])
	if n := e.count(`SELECT count(*) FROM platform.jobs WHERE id = $1::uuid AND kind = $2`, job, cash.CheckProviderKind); n != 1 {
		t.Fatalf("lệnh kiểm chưa vào hàng đợi: %v", got)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'cash.payment_account.check' AND entity_id = $1
		AND strpos(audit_logs::text, $2) > 0 AND strpos(audit_logs::text, $3) = 0`, id, job, payAccountNo); n != 1 {
		t.Errorf("%d dòng audit kiểm kết nối, muốn 1", n)
	}
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT payload::text FROM platform.jobs WHERE id = $1::uuid`, job).Scan(&payload)
	})
	if payload == "" || strings.Contains(payload, payAccountNo) {
		t.Errorf("payload lệnh kiểm: %q", payload)
	}
}
