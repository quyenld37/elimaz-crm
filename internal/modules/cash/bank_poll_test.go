package cash_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// fakeBank là nhà cung cấp giả: trả txns nằm trong khoảng hỏi, hay err; đếm số lần bị gọi và giữ khóa đã nhận. listErr: chỉ
// ListIncoming lỗi (Ping vẫn đạt); lists là số lần ListIncoming bị gọi, firstFrom là đầu khoảng của lần gọi đầu tiên.
type fakeBank struct {
	mu        sync.Mutex
	txns      []cash.Incoming
	err       error
	listErr   error
	onList    func(lists int) // gọi trong ListIncoming với số thứ tự lần gọi (nil: không)
	lists     int
	firstFrom time.Time
	seen      bool
	calls     int
	from, to  time.Time
	cred      cash.Credentials
}

func (b *fakeBank) ListIncoming(_ context.Context, cred cash.Credentials, from, to time.Time) ([]cash.Incoming, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.calls, b.from, b.to, b.cred = b.calls+1, from, to, cred
	if b.lists++; b.lists == 1 {
		b.firstFrom = from
	}
	if b.onList != nil {
		b.onList(b.lists)
	}
	if err := errors.Join(b.err, b.listErr); err != nil {
		return nil, err
	}
	var out []cash.Incoming
	for _, t := range b.txns {
		if !t.OccurredAt.Before(from) && !t.OccurredAt.After(to) {
			out = append(out, t)
		}
	}
	return out, nil
}

func (b *fakeBank) Ping(_ context.Context, cred cash.Credentials) (bool, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.calls, b.cred = b.calls+1, cred
	return b.seen, b.err
}

func (b *fakeBank) set(err error, txns ...cash.Incoming) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.err, b.txns = err, txns
}

func (b *fakeBank) called() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.calls
}

// apiTxn là cùng khoản tiền với in nhưng mang mã của API tra giao dịch (UUID), như SePay trả khi hỏi lại.
func apiTxn(in cash.Incoming) cash.Incoming {
	in.ProviderTxnID = uuid.NewString()
	return in
}

func (e *attemptEnv) poll() cash.SyncResult {
	e.t.Helper()
	res, err := e.svc.PollBank(e.t.Context(), e.tenant)
	if err != nil {
		e.t.Fatalf("tự hỏi lại: %v", err)
	}
	return res
}

func (e *attemptEnv) txnCount() int64 { return e.count("SELECT count(*) FROM cash.bank_transactions") }

// Webhook không tới: kỳ tự hỏi lại tìm thấy giao dịch, đơn hết chờ, giao dịch mang nguồn poll. Khoảng hỏi bắt đầu trước lúc tạo
// lượt 5 phút; lớp nối nhận đúng khóa API và số tài khoản của shop.
func TestPoll_FindsMissedWebhook(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	e.bank.set(nil, apiTxn(e.transfer("1", at.TransferCode, 630000)))
	if res := e.poll(); res.Added != 1 || res.Skipped != 0 {
		t.Fatalf("kỳ hỏi: %+v", res)
	}
	got := e.get(o.ID)
	if got.PendingReason != "" || got.PaymentStatus != order.PaymentPaid || e.status(at.TransferCode) != cash.AttemptPaid ||
		e.count("SELECT count(*) FROM cash.bank_transactions WHERE source = 'poll' AND state = 'matched'") != 1 {
		t.Errorf("đơn %q %s, lượt %s", got.PendingReason, got.PaymentStatus, e.status(at.TransferCode))
	}
	if want := at.CreatedAt.Add(-5 * time.Minute); !e.bank.from.Equal(want) || e.bank.to.Before(e.now) {
		t.Errorf("khoảng hỏi %s đến %s, muốn từ %s", e.bank.from, e.bank.to, want)
	}
	if e.bank.cred.APIKey != payAPIKey || e.bank.cred.AccountNumber != payAccountNo {
		t.Error("lớp nối không nhận đúng khóa API, số tài khoản")
	}
	// Lượt vừa trả không còn phải hỏi; lượt hết hạn trong 60 phút vẫn hỏi, sau đó thôi.
	calls := e.bank.called()
	if e.poll(); e.bank.called() != calls {
		t.Error("không còn lượt chờ mà vẫn gọi nhà cung cấp")
	}
	e.waiting()
	e.now = e.now.Add(31 * time.Minute)
	e.bank.set(nil)
	e.expire()
	e.now = e.now.Add(58 * time.Minute)
	if e.poll(); e.bank.called() != calls+2 { // một lần của expire, một lần của poll
		t.Errorf("lượt vừa hết hạn: gọi %d lần, muốn %d", e.bank.called(), calls+2)
	}
	e.now = e.now.Add(3 * time.Minute)
	if e.poll(); e.bank.called() != calls+2 {
		t.Error("lượt hết hạn quá 60 phút mà vẫn gọi nhà cung cấp")
	}
}

// Không có lượt nào đang chờ: không gọi nhà cung cấp. Chưa nối lớp nối cũng vậy. Lệnh của lịch chạy được, đúng kỳ 60 giây.
func TestPoll_NoPendingNoCall(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	e.newOrder()
	if res := e.poll(); res != (cash.SyncResult{}) || e.bank.called() != 0 {
		t.Errorf("không có lượt chờ: %+v, gọi %d lần", res, e.bank.called())
	}
	var cmd commands.Handler
	for _, h := range e.mod.CommandHandlers() {
		if h.Kind().Name == cash.PollBankSchedule {
			cmd = h
		}
	}
	scheduled := false
	for _, s := range e.mod.Schedules() {
		scheduled = scheduled || s.Name == cash.PollBankSchedule && s.PerTenant && s.Every == time.Minute
	}
	if cmd == nil || !scheduled {
		t.Fatal("module chưa có lịch, lệnh tự hỏi lại")
	}
	_, at := e.waiting()
	e.bank.set(nil, apiTxn(e.transfer("1", at.TransferCode, 630000)))
	var out struct{ Added, Skipped int }
	res, err := cmd.Execute(t.Context(), queue.Job{ID: uuid.New(), TenantID: &e.tenant, Payload: []byte(`{}`)})
	if err != nil || res.Status != commands.StatusDone || json.Unmarshal(res.Result, &out) != nil || out.Added != 1 {
		t.Errorf("chạy lệnh: %+v %v", res, err)
	}
	e.waiting()
	e.bank.set(cash.ErrProviderUnavailable)
	if res, err := cmd.Execute(t.Context(), queue.Job{ID: uuid.New(), TenantID: &e.tenant}); err != nil || res.Status != commands.StatusNotSent {
		t.Errorf("nhà cung cấp lỗi: %+v %v", res, err)
	}
	bare := cash.New(cash.Deps{DB: e.staff.App, Queue: queue.NewQueue()})
	if res, err := bare.Service.PollBank(t.Context(), e.tenant); err != nil || res != (cash.SyncResult{}) {
		t.Errorf("chưa nối lớp nối: %+v %v", res, err)
	}
}

// wantOneMoney đòi đơn o chỉ có một phiếu thu 630000 và một dòng giao dịch: một khoản tiền chỉ ghi một lần.
func (e *attemptEnv) wantOneMoney(o order.Order) {
	e.t.Helper()
	rows := e.count("SELECT count(*) FROM cash.bank_transactions WHERE order_id = $1", o.ID)
	if e.paymentsTotal(o.ID) != 630000 || e.count("SELECT count(*) FROM cash.payments WHERE order_id = $1", o.ID) != 1 || rows != 1 {
		e.t.Errorf("một khoản tiền mà ghi %d đồng, %d dòng giao dịch", e.paymentsTotal(o.ID), rows)
	}
}

// Chỗ dễ sai nhất của TT-6: webhook mang mã số nguyên, API tra giao dịch mang UUID cho CÙNG một khoản tiền. Một khoản tiền chỉ
// được ghi một lần, dù hỏi lại bao nhiêu lần, dù webhook gửi lại. Ca này: webhook tới trước, hỏi lại sau, hai bên lệch giờ 1 giây.
func TestPoll_SameTxnAsWebhook(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	hook := e.transfer("69345", at.TransferCode, 630000)
	first := e.mustIngest(at.AccountID, hook)
	api := apiTxn(hook)
	api.OccurredAt = hook.OccurredAt.Add(time.Second)
	api.BankRef = " " + strings.ToLower(hook.BankRef) + " " // mã tham chiếu khác dạng (hoa thường, dấu cách) vẫn là một mã
	e.bank.set(nil, api)
	e.waiting() // còn một lượt chờ để kỳ hỏi chạy
	for range 3 {
		if res := e.poll(); res.Added != 0 || res.Skipped != 1 {
			t.Fatalf("hỏi lại giao dịch webhook đã ghi: %+v", res)
		}
	}
	e.wantOneMoney(o)
	if n := e.count("SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND twin_txn_id = $2 AND source = 'webhook'",
		first.ID, api.ProviderTxnID); n != 1 {
		t.Error("dòng của webhook không giữ mã của API")
	}
	if again := e.mustIngest(at.AccountID, hook); !again.Duplicate || again.ID != first.ID {
		t.Errorf("webhook gửi lại sau khi đã ghép: %+v", again)
	}
	e.wantOneMoney(o)
}

// Chiều ngược lại: kỳ hỏi lại ghi trước, webhook tới sau (kể cả gửi lại) không ghi thêm; hỏi lại lần nữa cũng không.
func TestPoll_SameTxnAsWebhook_PollFirst(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	hook := e.transfer("69346", at.TransferCode, 630000)
	e.bank.set(nil, apiTxn(hook))
	if res := e.poll(); res.Added != 1 {
		t.Fatalf("kỳ hỏi: %+v", res)
	}
	for range 2 {
		if v := e.mustIngest(at.AccountID, hook); !v.Duplicate || v.Source != cash.TxnPoll {
			t.Errorf("webhook tới sau: %+v", v)
		}
	}
	e.waiting()
	if res := e.poll(); res.Added != 0 || res.Skipped != 1 {
		t.Errorf("hỏi lại lần nữa: %+v", res)
	}
	e.wantOneMoney(o)
}

// Một bên không có mã tham chiếu ngân hàng: ghép theo đúng giờ và đúng nội dung. Webhook và kỳ hỏi lại chạy cùng lúc cũng chỉ
// ra một dòng (khóa tư vấn theo tài khoản, số tiền).
func TestPoll_SameTxnAsWebhook_NoRefAndRace(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	hook := e.transfer("69347", at.TransferCode, 630000)
	hook.BankRef = ""
	e.mustIngest(at.AccountID, hook)
	e.bank.set(nil, apiTxn(hook))
	e.waiting()
	if res := e.poll(); res.Added != 0 || res.Skipped != 1 {
		t.Errorf("không có mã tham chiếu: %+v", res)
	}
	e.wantOneMoney(o)

	o, at = e.waiting()
	hook = e.transfer("69349", at.TransferCode, 630000)
	e.bank.set(nil, apiTxn(hook))
	done := make(chan error, 2)
	go func() { _, err := e.ingest(at.AccountID, hook); done <- err }()
	go func() { _, err := e.svc.PollBank(t.Context(), e.tenant); done <- err }()
	for range 2 {
		if err := <-done; err != nil {
			t.Errorf("ghi đồng thời: %v", err)
		}
	}
	e.wantOneMoney(o)
}

// Hai khoản tiền thật giống nhau (khách chuyển hai lần) vẫn là hai dòng; nhà cung cấp trả hai mã khác nhau cho cùng mã tham
// chiếu thì dòng của webhook chỉ ghép một mã, mã còn lại thành dòng riêng (không còn dòng nào của đường kia chưa ghép, nên
// không bị coi là nghi trùng).
func TestPoll_TwoRealTransfersStayTwo(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	hook := e.transfer("69348", at.TransferCode, 630000)
	e.mustIngest(at.AccountID, hook)
	twice := apiTxn(e.transfer("x", at.TransferCode, 630000))
	e.bank.set(nil, apiTxn(hook), twice, apiTxn(hook))
	e.waiting()
	if res := e.poll(); res.Added != 2 || res.Skipped != 1 {
		t.Errorf("hỏi lại: %+v", res)
	}
	if res := e.poll(); res.Added != 0 || res.Skipped != 3 {
		t.Errorf("hỏi lại lần hai: %+v", res)
	}
	if n := e.count("SELECT count(*) FROM cash.bank_transactions WHERE order_id = $1", o.ID); e.paymentsTotal(o.ID) != 3*630000 || n != 3 {
		t.Errorf("ghi %d đồng, %d dòng", e.paymentsTotal(o.ID), n)
	}
}

// Giả định "mã tham chiếu của API bằng của webhook" sai: hai bên khác mã tham chiếu. Cùng giờ, cùng nội dung thì vẫn là một
// dòng. Lệch cả giờ thì không biết là một khoản tiền hay khách chuyển thêm: dòng tới sau vào Cần xử lý (possible_duplicate) và
// KHÔNG ghi tiền vào đơn. Ca nguy hiểm: đơn 630000, khách chuyển 315000; ghi hai lần thì đơn thành đủ tiền và được gửi đi.
func TestPoll_DifferentRef_NoDoubleMoney(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	hook := e.transfer("69350", at.TransferCode, 315000)
	if v := e.mustIngest(at.AccountID, hook); v.ReviewReason != cash.ReviewUnderpaid {
		t.Fatalf("chuyển thiếu: %+v", v)
	}
	same := apiTxn(hook)
	same.BankRef = "REF-KHAC-1"
	e.bank.set(nil, same)
	if res := e.poll(); res.Added != 0 || res.Skipped != 1 {
		t.Errorf("khác mã tham chiếu, cùng giờ và nội dung: %+v", res)
	}

	o2, at2 := e.waiting()
	hook2 := e.transfer("69351", at2.TransferCode, 315000)
	e.mustIngest(at2.AccountID, hook2)
	shifted := apiTxn(hook2)
	shifted.BankRef, shifted.OccurredAt = "REF-KHAC-2", hook2.OccurredAt.Add(7*time.Hour)
	e.bank.set(nil, same, shifted)
	e.now = e.now.Add(7 * time.Hour) // khoảng hỏi phủ tới giờ của dòng lệch
	e.waiting()
	for range 2 {
		e.poll()
	}
	for _, id := range []uuid.UUID{o.ID, o2.ID} {
		if got := e.get(id); e.paymentsTotal(id) != 315000 || got.PendingReason != order.PendingAwaitingPayment {
			t.Errorf("đơn nhận nửa tiền mà ghi %d đồng, chờ %q", e.paymentsTotal(id), got.PendingReason)
		}
	}
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE provider_txn_id = $1 AND state = 'review'
		AND review_reason = 'possible_duplicate' AND payment_id IS NULL AND order_id IS NULL AND transfer_code = $2`,
		shifted.ProviderTxnID, at2.TransferCode); n != 1 {
		t.Error("dòng nghi trùng không vào Cần xử lý với lý do possible_duplicate")
	}
}

// Khách trả làm hai lần cùng số tiền, cùng mã: lần đầu chỉ tới qua hỏi lại (webhook mất), lần hai tới qua webhook 10 phút
// sau với mã tham chiếu khác. Lúc webhook tới chưa chứng minh được là hai khoản tiền: giữ ở Cần xử lý, chưa ghi tiền. Kỳ hỏi
// sau nhà cung cấp liệt kê CẢ HAI giao dịch (hai mã riêng): đó là bằng chứng, lần hai được ghi vào đơn, đơn đủ tiền.
func TestPoll_SecondRealTransferOtherPath(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	first := apiTxn(e.transfer("70001", at.TransferCode, 315000))
	e.bank.set(nil, first)
	if res := e.poll(); res.Added != 1 || e.paymentsTotal(o.ID) != 315000 {
		t.Fatalf("lần đầu qua hỏi lại: %+v, %d đồng", res, e.paymentsTotal(o.ID))
	}
	e.now = e.now.Add(10 * time.Minute)
	hook := e.transfer("70002", at.TransferCode, 315000)
	held := e.mustIngest(at.AccountID, hook)
	if held.ReviewReason != cash.ReviewPossibleDuplicate || held.PaymentID != nil || e.paymentsTotal(o.ID) != 315000 {
		t.Fatalf("chưa có bằng chứng mà đã ghi: %s/%s, %d đồng", held.State, held.ReviewReason, e.paymentsTotal(o.ID))
	}
	e.bank.set(nil, first, apiTxn(hook))
	// Dòng bị giữ vừa được ghi tiền tính là giao dịch mới ghi, không phải "đã có, bỏ qua" (TT-7); hỏi thêm lần nữa không ghi thêm.
	if res := e.poll(); res.Added != 1 || res.Skipped != 1 {
		t.Errorf("kỳ ghi tiền cho dòng bị giữ: %+v, muốn ghi 1 bỏ qua 1", res)
	}
	// Đơn đã đủ tiền, không còn lượt chờ: kỳ sau có thể không hỏi nhà cung cấp nữa; hỏi hay không cũng không ghi thêm.
	if res := e.poll(); res.Added != 0 {
		t.Errorf("kỳ hỏi lại sau đó: %+v, muốn không ghi thêm", res)
	}
	if v := e.count(`SELECT version FROM cash.bank_transactions WHERE id = $1`, held.ID); v != held.Version+1 {
		t.Errorf("version dòng bị giữ sau khi tự ghi tiền: %d, muốn %d", v, held.Version+1)
	}
	if got := e.get(o.ID); e.paymentsTotal(o.ID) != 630000 || got.PendingReason == order.PendingAwaitingPayment {
		t.Errorf("hai khoản thật mà đơn ghi %d đồng, chờ %q", e.paymentsTotal(o.ID), got.PendingReason)
	}
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'matched' AND payment_id IS NOT NULL
		AND order_id = $2 AND twin_txn_id IS NOT NULL`, held.ID, o.ID); n != 1 || e.txnCount() != 2 {
		t.Errorf("dòng giữ lại chưa được ghi vào đơn (%d), %d dòng giao dịch", n, e.txnCount())
	}
}

// Trước khi hủy đơn quá hạn, hỏi nhà cung cấp: tiền đã về thì đơn được ghi tiền, không bị hủy.
func TestExpire_ChecksProviderFirst(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	unpaid, uv := e.waiting()
	e.bank.set(nil, apiTxn(e.transfer("1", at.TransferCode, 630000)))
	e.now = e.now.Add(31 * time.Minute)
	if n := e.expire(); n != 1 {
		t.Fatalf("đóng %d lượt, muốn 1 (lượt chưa có tiền)", n)
	}
	got := e.get(o.ID)
	if got.Status != order.StatusNew || got.PendingReason != "" || got.PaymentStatus != order.PaymentPaid ||
		e.status(at.TransferCode) != cash.AttemptPaid {
		t.Errorf("đơn có tiền về: %s %q %s, lượt %s", got.Status, got.PendingReason, got.PaymentStatus, e.status(at.TransferCode))
	}
	if e.get(unpaid.ID).Status != order.StatusCancelled || e.status(uv.TransferCode) != cash.AttemptExpired {
		t.Error("đơn không có tiền về phải bị hủy")
	}
	if e.bank.called() != 1 {
		t.Errorf("hỏi nhà cung cấp %d lần cho một kỳ, muốn 1", e.bank.called())
	}
}

// wantUncheckedAlert đòi đúng một lượt được đếm là đóng khi chưa hỏi được nhà cung cấp, kèm cảnh báo của shop.
func (e *attemptEnv) wantUncheckedAlert(down error) {
	e.t.Helper()
	if e.alerts.key != "payment-provider-down:"+e.tenant.String() {
		e.t.Errorf("%v: hủy khi chưa hỏi được mà không cảnh báo (key %q)", down, e.alerts.key)
	}
	counted := int64(0)
	for _, r := range e.metrics.Drain() {
		if r.Name == cash.MetricExpireUnchecked {
			counted += r.Count
		}
	}
	if counted != 1 {
		e.t.Errorf("%v: đếm %d lượt đóng khi chưa hỏi được, muốn 1", down, counted)
	}
}

// Hỏi nhà cung cấp lỗi: không hủy, để kỳ sau. Quá hạn 15 phút mà vẫn lỗi: hủy, có đếm. Tiền về sau đó vào Cần xử lý.
func TestExpire_ProviderDown_Waits(t *testing.T) {
	t.Parallel()
	for _, down := range []error{cash.ErrProviderUnavailable, cash.ErrProviderRejected} {
		e := newAttemptEnv(t)
		o, at := e.waiting()
		e.bank.set(down)
		e.now = e.now.Add(31 * time.Minute)
		for range 2 {
			if n := e.expire(); n != 0 || e.get(o.ID).Status != order.StatusNew || e.status(at.TransferCode) != cash.AttemptPending {
				t.Fatalf("%v: hỏi lỗi mà đóng %d lượt", down, n)
			}
		}
		e.now = e.now.Add(14 * time.Minute) // quá hạn 15 phút
		if n := e.expire(); n != 1 || e.get(o.ID).Status != order.StatusCancelled || e.status(at.TransferCode) != cash.AttemptExpired {
			t.Fatalf("%v: quá 15 phút mà đóng %d lượt, đơn %s", down, n, e.get(o.ID).Status)
		}
		e.wantUncheckedAlert(down)
		late := e.mustIngest(at.AccountID, e.transfer("9", at.TransferCode, 630000))
		if late.State != cash.TxnReview || late.ReviewReason != cash.ReviewOrderCancelled || late.PaymentID == nil {
			t.Errorf("%v: tiền về sau khi hủy: %s/%s", down, late.State, late.ReviewReason)
		}
	}
}

// Hủy đơn quá hạn đúng lúc tiền về: hoặc đơn nhận tiền và sống, hoặc đơn bị hủy và tiền nằm ở Cần xử lý. Không bao giờ mất
// tiền, không deadlock.
func TestExpire_RaceWithIngest(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	for i := range 8 {
		o, at := e.waiting()
		e.now = e.now.Add(31 * time.Minute)
		in := e.transfer(fmt.Sprint("r", i), at.TransferCode, 630000)
		done := make(chan error, 2)
		go func() { _, err := e.svc.ExpireAttempts(t.Context(), e.tenant); done <- err }()
		go func() { _, err := e.ingest(at.AccountID, in); done <- err }()
		for range 2 {
			if err := <-done; err != nil {
				t.Fatalf("vòng %d: %v", i, err)
			}
		}
		e.expire() // kỳ sau: đơn bị bỏ qua vì đang khóa thì giờ mới xét
		got, status := e.get(o.ID), e.status(at.TransferCode)
		paid := got.Status == order.StatusNew && got.PendingReason == "" && status == cash.AttemptPaid
		cancelled := got.Status == order.StatusCancelled && status == cash.AttemptExpired &&
			e.count(`SELECT count(*) FROM cash.bank_transactions WHERE order_id = $1 AND state = 'review'
				AND review_reason = 'order_cancelled'`, o.ID) == 1
		if !paid && !cancelled || e.paymentsTotal(o.ID) != 630000 {
			t.Fatalf("vòng %d: đơn %s %q, lượt %s, đã ghi %d", i, got.Status, got.PendingReason, status, e.paymentsTotal(o.ID))
		}
	}
}

// Bấm Kiểm tra lại trên đơn: hỏi ngay cho khoảng thời gian của lượt; nhà cung cấp lỗi thì báo lỗi, không ghi gì.
func TestRecheck_ProviderDown(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	e.bank.set(cash.ErrProviderUnavailable)
	if _, err := e.svc.RecheckOrder(t.Context(), e.tenant, o.ID); !errors.Is(err, cash.ErrProviderUnavailable) {
		t.Errorf("nhà cung cấp lỗi: %v", err)
	}
	e.bank.set(fmt.Errorf("khóa sai: %w", cash.ErrProviderRejected))
	if _, err := e.svc.RecheckOrder(t.Context(), e.tenant, o.ID); !errors.Is(err, cash.ErrProviderRejected) {
		t.Errorf("khóa sai: %v", err)
	}
	if e.txnCount() != 0 || e.get(o.ID).PendingReason != order.PendingAwaitingPayment {
		t.Error("hỏi lỗi mà đơn hay giao dịch đổi")
	}
	e.bank.set(nil, apiTxn(e.transfer("1", at.TransferCode, 630000)))
	if res, err := e.svc.RecheckOrder(t.Context(), e.tenant, o.ID); err != nil || res.Added != 1 ||
		e.get(o.ID).PaymentStatus != order.PaymentPaid || e.count("SELECT count(*) FROM cash.bank_transactions WHERE source = 'pull'") != 1 {
		t.Errorf("hỏi được: %+v %v", res, err)
	}
	if _, err := e.svc.RecheckOrder(t.Context(), e.tenant, e.newOrder().ID); !errors.Is(err, cash.ErrOrderNotFound) {
		t.Errorf("đơn không có lượt: %v", err)
	}
	if _, err := e.svc.RecheckOrder(t.Context(), e.staff.Tenant(t, "B"), o.ID); !errors.Is(err, cash.ErrOrderNotFound) {
		t.Errorf("đơn của shop khác: %v", err)
	}
}

// Tải giao dịch theo khoảng ngày: tối đa 31 ngày, không ngược.
func TestPull_RangeLimit(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	day := 24 * time.Hour
	for name, c := range map[string]struct{ from, to time.Time }{
		"quá 31 ngày": {e.now.Add(-31*day - time.Second), e.now},
		"ngược":       {e.now, e.now.Add(-time.Hour)},
		"thiếu ngày":  {time.Time{}, e.now},
	} {
		if _, err := e.svc.PullBank(t.Context(), e.tenant, c.from, c.to); !errors.Is(err, cash.ErrPullRange) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if e.bank.called() != 0 {
		t.Error("khoảng ngày sai mà vẫn gọi nhà cung cấp")
	}
	if _, err := e.svc.PullBank(t.Context(), e.tenant, e.now.Add(-31*day), e.now); err != nil {
		t.Errorf("đúng 31 ngày: %v", err)
	}
	if _, err := e.svc.PullBank(t.Context(), e.staff.Tenant(t, "B"), e.now.Add(-day), e.now); !errors.Is(err, cash.ErrPaymentAccountNotReady) {
		t.Errorf("shop chưa có tài khoản: %v", err)
	}
}

// Tải hai lần cùng khoảng: lần hai không thêm dòng nào, không thêm tiền. Giao dịch không mang mã đơn vẫn có dòng.
func TestPull_Twice_NoDup(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	stray := apiTxn(e.transfer("2", "khong co ma", 50000))
	e.bank.set(nil, apiTxn(e.transfer("1", at.TransferCode, 630000)), stray)
	from, to := e.now.Add(-time.Hour), e.now.Add(time.Hour)
	if res, err := e.svc.PullBank(t.Context(), e.tenant, from, to); err != nil || res != (cash.SyncResult{Added: 2}) {
		t.Fatalf("lần đầu: %+v %v", res, err)
	}
	if res, err := e.svc.PullBank(t.Context(), e.tenant, from, to); err != nil || res != (cash.SyncResult{Skipped: 2}) {
		t.Fatalf("lần hai: %+v %v", res, err)
	}
	if e.paymentsTotal(o.ID) != 630000 || e.txnCount() != 2 ||
		e.count("SELECT count(*) FROM cash.bank_transactions WHERE source = 'pull' AND state = 'review' AND review_reason = 'unmatched'") != 1 {
		t.Errorf("ghi %d đồng, %d dòng", e.paymentsTotal(o.ID), e.txnCount())
	}
}

// command là lệnh mang tên name của module.
//
//nolint:ireturn // lệnh của module chỉ lộ ra qua interface commands.Handler
func (e *attemptEnv) command(name string) commands.Handler {
	t := e.t
	t.Helper()
	i := slices.IndexFunc(e.mod.CommandHandlers(), func(h commands.Handler) bool { return h.Kind().Name == name })
	if i < 0 {
		t.Fatalf("module chưa có lệnh %s", name)
	}
	return e.mod.CommandHandlers()[i]
}

// checkOnce ghi lệnh kiểm kết nối tài khoản id, chạy lệnh rồi OnDone; stale: tài khoản đổi giữa hai bước. Trả last_check_result.
func (e *attemptEnv) checkOnce(cmd commands.Handler, id uuid.UUID, stale bool) string {
	e.t.Helper()
	job := queue.Job{TenantID: &e.tenant}
	e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
		job.ID, err = e.svc.CheckProviderAccount(ctx, tx, e.tenant, id)
		return err //nolint:wrapcheck // test
	})
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), "SELECT payload FROM platform.jobs WHERE id = $1", job.ID).Scan(&job.Payload)
	})
	res, err := cmd.Execute(e.t.Context(), job)
	if err != nil || res.Status != commands.StatusDone {
		e.t.Fatalf("chạy lệnh kiểm: %+v %v", res, err)
	}
	if out := string(res.Result) + string(job.Payload); strings.Contains(out, payAPIKey) || strings.Contains(out, payAccountNo) {
		e.t.Error("lệnh kiểm mang khóa hay số tài khoản")
	}
	if stale {
		e.staff.ExecSQL(e.t, e.tenant, "UPDATE cash.payment_provider_accounts SET version = version + 1 WHERE id = $1", id)
	}
	var got *string
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		if err := cmd.(commands.DoneHook).OnDone(ctx, job, res.Result, tx); err != nil { //nolint:forcetypeassert // lệnh kiểm có OnDone
			return err //nolint:wrapcheck // test
		}
		return tx.QueryRow(ctx, "SELECT last_check_result FROM cash.payment_provider_accounts WHERE id = $1", id).Scan(&got)
	})
	if got == nil {
		return ""
	}
	return *got
}

// Kiểm tra kết nối: lệnh ghi kết quả vào tài khoản. Khóa sai, khóa đúng mà không thấy tài khoản, chưa gọi được, đạt. Kết quả
// không có khóa, số tài khoản; tài khoản đổi trong lúc kiểm thì kết quả cũ bị bỏ; chưa có khóa API thì không kiểm được.
func TestCheckAccount_BadKey(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	id := e.latestAccount()
	cmd := e.command(cash.CheckProviderKind)
	for _, c := range []struct {
		err  error
		seen bool
		want string
	}{
		{fmt.Errorf("401: %w", cash.ErrProviderRejected), false, "sepay_credentials"},
		{fmt.Errorf("quá hạn: %w", cash.ErrProviderUnavailable), false, "sepay_unavailable"},
		{nil, false, "sepay_account_missing"},
		{nil, true, "ok"},
	} {
		e.bank.err, e.bank.seen = c.err, c.seen
		if got := e.checkOnce(cmd, id, false); got != c.want {
			t.Errorf("kết quả kiểm %q, muốn %q", got, c.want)
		}
	}
	e.bank.err = cash.ErrProviderRejected
	if got := e.checkOnce(cmd, id, true); got != "ok" {
		t.Errorf("tài khoản đổi trong lúc kiểm mà kết quả cũ bị ghi đè: %q", got)
	}
	if e.bank.cred.APIKey != payAPIKey || e.bank.cred.AccountNumber != logging.Secret(payAccountNo) {
		t.Error("lớp nối không nhận đúng khóa, số tài khoản")
	}
	e.staff.ExecSQL(t, e.tenant, "UPDATE cash.payment_provider_accounts SET api_key_enc = NULL, api_key_kid = NULL WHERE id = $1", id)
	err := e.app(func(tx pgx.Tx) error {
		_, err := e.svc.CheckProviderAccount(t.Context(), tx, e.tenant, id)
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, cash.ErrPaymentAccountNotReady) {
		t.Errorf("chưa có khóa API: %v", err)
	}
}
