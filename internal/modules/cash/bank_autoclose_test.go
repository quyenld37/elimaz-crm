package cash_test

import (
	"context"
	"errors"
	"io/fs"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/migrations"
)

// Dòng chuyển thiếu tự đóng khi đơn đã đủ tiền (chủ shop 31/12/2026).

// auditSink giữ các dòng audit module nhờ bên gọi ghi.
type auditSink struct {
	mu   sync.Mutex
	rows []cash.AuditRecord
}

func (a *auditSink) record(_ context.Context, _ pgx.Tx, r cash.AuditRecord) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.rows = append(a.rows, r)
	return nil
}

// of là các dòng audit của thực thể id.
func (a *auditSink) of(id uuid.UUID) []cash.AuditRecord {
	a.mu.Lock()
	defer a.mu.Unlock()
	var out []cash.AuditRecord
	for _, r := range a.rows {
		if r.EntityID == id {
			out = append(out, r)
		}
	}
	return out
}

// short: đơn chờ chuyển khoản 630.000, khách chuyển amount (thiếu) theo mã giao dịch id.
func (e *attemptEnv) short(id string, amount int64) (order.Order, cash.AttemptView, cash.BankTxnView) {
	e.t.Helper()
	o, at := e.waiting()
	v := e.mustIngest(at.AccountID, e.transfer(id, at.TransferCode, amount))
	if v.State != cash.TxnReview || v.ReviewReason != cash.ReviewUnderpaid {
		e.t.Fatalf("lần chuyển thiếu: %s/%s", v.State, v.ReviewReason)
	}
	return o, at, v
}

// shortTwice: đơn 630.000, khách chuyển thiếu hai lần, 100.000 rồi 200.000.
func (e *attemptEnv) shortTwice() (o order.Order, at cash.AttemptView, first, second cash.BankTxnView) {
	e.t.Helper()
	o, at, first = e.short("1", 100000)
	return o, at, first, e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 200000))
}

// wantAutoClosed đòi dòng v đã tự đóng vì đơn o đủ tiền (paid_later), xem wantAutoClosedAs.
func (e *attemptEnv) wantAutoClosed(v cash.BankTxnView, o order.Order) {
	e.t.Helper()
	e.wantAutoClosedAs(v, o, cash.ResolutionPaidLater)
}

// wantAutoClosedAs đòi dòng v (bản đọc lúc còn ở Cần xử lý) đã tự đóng với cách đóng resolution: không có người đóng, version
// tăng, đúng một dòng audit chỉ mang mã đơn và cách đóng, có báo màn hình.
func (e *attemptEnv) wantAutoClosedAs(v cash.BankTxnView, o order.Order, resolution string) {
	e.t.Helper()
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'resolved' AND resolution = $3
		AND review_reason = $4 AND resolved_by IS NULL AND resolved_at IS NOT NULL AND version = $2`, v.ID, v.Version+1, resolution, v.ReviewReason); n != 1 {
		e.t.Errorf("dòng %s chưa tự đóng với %s", v.ReviewReason, resolution)
	}
	rows := e.audits.of(v.ID)
	if len(rows) != 1 || rows[0].Action != cash.AuditBankTxnAutoClose || rows[0].TenantID != e.tenant ||
		rows[0].EntityType != "cash.bank_transaction" || rows[0].After["orderId"] != o.ID.String() ||
		rows[0].After["resolution"] != resolution || len(rows[0].After) != 3 {
		e.t.Errorf("audit của lần tự đóng: %+v", rows)
	}
	if e.signals(v.ID) < 2 {
		e.t.Error("tự đóng mà không báo màn hình")
	}
}

// wantStillOpen đòi dòng id còn ở Cần xử lý với lý do reason, chưa có audit tự đóng.
func (e *attemptEnv) wantStillOpen(id uuid.UUID, reason string) {
	e.t.Helper()
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'review' AND review_reason = $2
		AND resolution IS NULL`, id, reason); n != 1 || len(e.audits.of(id)) != 0 {
		e.t.Errorf("dòng %s không còn ở Cần xử lý, hay đã có audit tự đóng", reason)
	}
}

// Chuyển thiếu rồi chuyển nốt: dòng thiếu tự đóng, rời Cần xử lý, vẫn đếm ở Đã thanh toán. Lệnh xử lý tay còn giữ version cũ → 409.
func TestAutoClose_UnderpaidThenRest(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at, first := e.short("1", 600000)
	if c := e.countTxns(cash.BankTxnFilter{}); c.Review != 1 || c.Paid != 0 {
		t.Fatalf("sau lần thiếu: %+v", c)
	}
	rest := e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 30000))
	e.wantTxn(rest, o, cash.TxnMatched, "")
	e.wantAutoClosed(first, o)
	if c := e.countTxns(cash.BankTxnFilter{}); c.Review != 0 || c.Paid != 2 || c.All != 2 {
		t.Errorf("sau lần nốt: %+v, muốn Cần xử lý 0, Đã thanh toán 2", c)
	}
	if items, _ := e.listTxns("review", cash.BankTxnFilter{}, nil, 10); len(items) != 0 {
		t.Errorf("tab Cần xử lý còn %d dòng", len(items))
	}
	items, _ := e.listTxns("paid", cash.BankTxnFilter{}, nil, 10)
	found := false
	for _, it := range items {
		found = found || (it.ID == first.ID && it.Resolution == cash.ResolutionPaidLater && it.ResolvedBy == nil)
	}
	if !found {
		t.Errorf("tab Đã thanh toán thiếu dòng tự đóng: %+v", items)
	}
	if _, err := e.resolve(first, cash.ResolutionWaitingMore, ""); !errors.Is(err, cash.ErrBankTxnChanged) {
		t.Errorf("chờ khách chuyển thêm với version cũ: %v", err)
	}
}

// Chuyển thiếu rồi chuyển thừa: dòng thiếu tự đóng, dòng thừa ở lại Cần xử lý.
func TestAutoClose_UnderpaidThenOver(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at, first := e.short("1", 600000)
	over := e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 100000))
	e.wantTxn(over, o, cash.TxnReview, cash.ReviewOverpaid)
	e.wantAutoClosed(first, o)
	e.wantStillOpen(over.ID, cash.ReviewOverpaid)
	if c := e.countTxns(cash.BankTxnFilter{}); c.Review != 1 {
		t.Errorf("số đếm Cần xử lý: %+v, muốn 1 (dòng thừa)", c)
	}
}

// Thiếu hai lần mà chưa đủ: cả hai còn ở Cần xử lý. Lần thứ ba đủ: cả hai tự đóng.
func TestAutoClose_TwoShortStayOpen(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at, first, second := e.shortTwice()
	e.wantStillOpen(first.ID, cash.ReviewUnderpaid)
	e.wantStillOpen(second.ID, cash.ReviewUnderpaid)
	if c := e.countTxns(cash.BankTxnFilter{}); c.Review != 2 {
		t.Fatalf("hai lần thiếu: %+v", c)
	}
	e.wantTxn(e.mustIngest(at.AccountID, e.transfer("3", at.TransferCode, 330000)), o, cash.TxnMatched, "")
	e.wantAutoClosed(first, o)
	e.wantAutoClosed(second, o)
}

// Phần còn lại được thu tay (ghi phiếu thu ở đơn), hay tới qua một giao dịch gắn tay: dòng thiếu cũng tự đóng.
func TestAutoClose_ManualPaymentAndAttach(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, _, first := e.short("1", 600000)
	e.mustRecord(o.ID, cash.MethodCash, 30000)
	e.wantAutoClosed(first, o)

	o2, _, short := e.short("2", 600000)
	loose := e.unmatched("3", 30000)
	if got, err := e.attach(loose, o2.ID); err != nil || got.State != cash.TxnResolved {
		t.Fatalf("gắn phần còn lại: %+v %v", got, err)
	}
	e.wantAutoClosed(short, o2)
}

// Đơn đã hủy nhận nốt tiền: dòng thiếu không tự đóng (còn phải khôi phục đơn hay hoàn). Khôi phục đơn từ dòng tới sau: đơn
// đủ tiền, dòng thiếu tự đóng.
func TestAutoClose_CancelledOrderWaitsForRestore(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at, first := e.short("1", 600000)
	e.cancel(o.ID)
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	late := e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 30000))
	if late.ReviewReason != cash.ReviewOrderCancelled {
		t.Fatalf("tiền về sau khi hủy: %s/%s", late.State, late.ReviewReason)
	}
	e.wantStillOpen(first.ID, cash.ReviewUnderpaid)
	got := e.mustRestore(o, late)
	if got.PrepaidTotal != 630000 || got.CODAmount != 0 {
		t.Errorf("đơn sau khôi phục: đã trả %d thu hộ %d", got.PrepaidTotal, got.CODAmount)
	}
	e.wantAutoClosed(first, o)
}

// Sửa đơn rẻ đi tới đúng số khách đã chuyển (bỏ phí ship 30.000): đơn đủ tiền mà không có phiếu thu mới, dòng thiếu vẫn tự
// đóng trong cùng lần sửa.
func TestAutoClose_OrderEditedDownToPaid(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, _, first := e.short("1", 600000)
	if got := e.shipping(e.get(o.ID), 0); got.GrandTotal != 600000 || got.PrepaidTotal != 600000 || got.PendingReason != "" {
		t.Fatalf("đơn sau khi bỏ phí ship: tổng %d đã trả %d chờ %q", got.GrandTotal, got.PrepaidTotal, got.PendingReason)
	}
	e.wantAutoClosed(first, o)
}

// Lưới cuối: dòng thiếu còn treo trên đơn đã đủ tiền (đường nào đó làm đơn đủ tiền mà không đóng) thì consumer cash_refunds
// đóng khi nhận order.updated kế tiếp của đơn; giao lại sự kiện không đổi gì thêm. Đơn chưa đủ tiền thì không đụng.
func TestAutoClose_ConsumerSweepsStuckRow(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at, first := e.short("1", 600000)
	e.mustDeliver(e.orderEvent(o.ID, order.TopicOrderUpdated))
	e.wantStillOpen(first.ID, cash.ReviewUnderpaid)
	e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 30000))
	old := e.stuck(first)
	ev := e.orderEvent(o.ID, order.TopicOrderUpdated)
	e.mustDeliver(ev)
	e.mustDeliver(ev)
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'resolved' AND resolution = 'paid_later'
		AND resolved_by IS NULL AND version = $2`, old.ID, old.Version+1); n != 1 {
		t.Error("consumer không đóng dòng thiếu còn treo của đơn đã đủ tiền, hay đóng hai lần")
	}
}

// stuck đưa dòng v đã tự đóng về lại Cần xử lý như dòng treo của bản cũ; trả bản đang có trong database.
func (e *attemptEnv) stuck(v cash.BankTxnView) cash.BankTxnView {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.tenant, `UPDATE cash.bank_transactions SET state = 'review', resolution = NULL, resolved_at = NULL
		WHERE id = $1`, v.ID)
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT version FROM cash.bank_transactions WHERE id = $1`, v.ID).Scan(&v.Version)
	})
	return v
}

// detachShipment gỡ vận đơn hiện hành khỏi đơn id (vận đơn bị hủy, đơn đi tiếp).
func (e *attemptEnv) detachShipment(id uuid.UUID) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		snap, err := order.LockSnapshot(ctx, tx, e.seller, id)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = e.w.DetachShipment(ctx, tx, e.seller, id, *snap.CurrentShipmentID, e.orderActor(), e.now)
		return err //nolint:wrapcheck // test
	})
}

// closeShipped chạy phần cash của móc gửi hãng (fulfillment.Deps.OnShipped) cho đơn id, trong transaction riêng.
func (e *attemptEnv) closeShipped(id uuid.UUID) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) error { return e.svc.CloseUnderpaidShipped(ctx, tx, e.tenant, id) })
}

// Đơn có link 630.000, khách chuyển 100.000 (nhân viên bấm chờ thêm) rồi 50.000, đơn gửi hãng với thu hộ 480.000: dòng thiếu
// còn mở tự đóng với to_cod, không có người đóng, có audit, vào Đã thanh toán; lệnh tay giữ version cũ → 409. Tiền, thu hộ,
// version của đơn không đổi. Dòng đã xử lý tay, dòng không khớp, dòng thiếu của đơn khác giữ nguyên. Chạy lại không ghi thêm.
// Vận đơn bị gỡ sau đó: dòng vẫn đóng, thu hộ của đơn vẫn là tổng trừ tiền đã nhận.
func TestAutoClose_ShippedUnderpaidBecomesCOD(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	otherOrder, _, other := e.short("9", 600000)
	o := e.orderD2()
	at := e.mustLink(o.ID).Attempt
	waited, err := e.resolve(e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 100000)), cash.ResolutionWaitingMore, "")
	if err != nil {
		t.Fatal(err)
	}
	open := e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 50000))
	if open.State != cash.TxnReview || open.ReviewReason != cash.ReviewUnderpaid {
		t.Fatalf("lần chuyển thiếu thứ hai: %s/%s", open.State, open.ReviewReason)
	}
	stray := e.unmatched("3", 70000)
	if cod, err := e.shipD2(o.ID); err != nil || cod != 480000 {
		t.Fatalf("gửi hãng: thu hộ %d, %v", cod, err)
	}
	before, sum, otherBefore := e.get(o.ID), e.paymentsTotal(o.ID), e.get(otherOrder.ID)

	e.closeShipped(o.ID)
	e.closeShipped(o.ID)
	e.wantAutoClosedAs(open, o, cash.ResolutionToCOD)
	e.wantClosed(waited.ID, cash.ResolutionWaitingMore)
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND version = $2`, waited.ID, waited.Version); n != 1 || len(e.audits.of(waited.ID)) != 0 {
		t.Error("dòng đã xử lý tay bị đổi khi đơn gửi hãng")
	}
	e.wantStillOpen(stray.ID, cash.ReviewUnmatched)
	e.wantStillOpen(other.ID, cash.ReviewUnderpaid)
	if got := e.get(otherOrder.ID); got.Version != otherBefore.Version {
		t.Errorf("đơn khác đổi version %d → %d", otherBefore.Version, got.Version)
	}
	if got := e.get(o.ID); got.Version != before.Version || got.CODAmount != 480000 || got.PrepaidTotal != 150000 || e.paymentsTotal(o.ID) != sum {
		t.Errorf("tự đóng mà đơn đổi: version %d → %d, thu hộ %d, đã trả %d, phiếu %d → %d", before.Version, got.Version,
			got.CODAmount, got.PrepaidTotal, sum, e.paymentsTotal(o.ID))
	}
	items, _ := e.listTxns("paid", cash.BankTxnFilter{}, nil, 10)
	found := false
	for _, it := range items {
		found = found || (it.ID == open.ID && it.Resolution == cash.ResolutionToCOD && it.ResolvedBy == nil)
	}
	if c := e.countTxns(cash.BankTxnFilter{}); !found || c.Review != 2 {
		t.Errorf("tab Đã thanh toán thiếu dòng tự đóng (%v), hay Cần xử lý %d dòng, muốn 2", found, c.Review)
	}
	if err := e.app(func(tx pgx.Tx) error {
		_, err := e.svc.ConvertBankTxnToCOD(t.Context(), tx, e.tenant, ref(open), e.actor())
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, cash.ErrBankTxnChanged) {
		t.Errorf("chuyển sang thu hộ với version cũ: %v", err)
	}

	e.detachShipment(o.ID)
	e.mustDeliver(e.orderEvent(o.ID, order.TopicOrderUpdated))
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'resolved' AND resolution = 'to_cod'`, open.ID); n != 1 {
		t.Error("gỡ vận đơn mà dòng đã tự đóng mở lại")
	}
	if got := e.get(o.ID); got.CODAmount != 480000 || got.PrepaidTotal != 150000 {
		t.Errorf("sau khi gỡ vận đơn: thu hộ %d, đã trả %d", got.CODAmount, got.PrepaidTotal)
	}
}

// Khách chuyển thiếu 100.000, đơn hủy, shop hoàn đủ 100.000, đơn được mở lại rồi gửi hãng với thu hộ đủ 630.000: dòng thiếu
// tự đóng với refunded (tiền đã trả lại khách, không nằm trong đơn), không vào Đã thanh toán.
func TestAutoClose_ShippedUnderpaidAlreadyRefunded(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.orderD2()
	at := e.mustLink(o.ID).Attempt
	short := e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 100000))
	e.cancel(o.ID)
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	e.wantRefund(o.ID, cash.RefundOrderCancel, 100000)
	e.mustPay(e.obligations(o.ID)[0].ID, 100000)
	old := e.stuck(short) // dòng của bản cũ: nay trả đủ là tự đóng
	e.reopen(o.ID)
	if cod, err := e.shipD2(o.ID); err != nil || cod != 630000 {
		t.Fatalf("gửi hãng: thu hộ %d, %v", cod, err)
	}
	e.closeShipped(o.ID)
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'resolved' AND resolution = 'refunded'
		AND resolved_by IS NULL AND version = $2`, old.ID, old.Version+1); n != 1 {
		t.Error("dòng thiếu đã hoàn khách không đóng với refunded khi gửi hãng")
	}
	if c := e.countTxns(cash.BankTxnFilter{}); c.Paid != 0 || c.Review != 0 {
		t.Errorf("số đếm: %+v; muốn Đã thanh toán 0, Cần xử lý 0", c)
	}
}

// Đơn đã đủ tiền mà dòng thiếu còn treo (dòng của bản cũ) lúc gửi hãng: đóng với paid_later, không phải to_cod.
func TestAutoClose_ShippedPaidOrderStaysPaidLater(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.orderD2()
	at := e.mustLink(o.ID).Attempt
	first := e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 600000))
	e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 30000))
	old := e.stuck(first)
	if cod, err := e.shipD2(o.ID); err != nil || cod != 0 {
		t.Fatalf("gửi hãng: thu hộ %d, %v", cod, err)
	}
	e.closeShipped(o.ID)
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'resolved' AND resolution = 'paid_later'
		AND resolved_by IS NULL AND version = $2`, old.ID, old.Version+1); n != 1 {
		t.Error("dòng thiếu của đơn đã đủ tiền không đóng với paid_later khi gửi hãng")
	}
}

// Dòng chuyển thiếu còn treo trên đơn đã đủ tiền (dòng của bản cũ, hay chạy đua): chờ thêm, hoàn tiền, chuyển sang thu hộ đều
// bị từ chối, dòng và tiền của đơn không đổi.
func TestUnderpaidCommands_RefusedWhenOrderPaid(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at, first := e.short("1", 600000)
	e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 30000))
	old := e.stuck(first)
	before := e.get(o.ID)
	for name, run := range map[string]func() error{
		"chờ khách chuyển thêm": func() error { _, err := e.resolve(old, cash.ResolutionWaitingMore, ""); return err },
		"hoàn tiền khách":       func() error { _, err := e.resolve(old, cash.ResolutionRefundOpened, ""); return err },
		"chuyển sang thu hộ": func() error {
			return e.app(func(tx pgx.Tx) error {
				_, err := e.svc.ConvertBankTxnToCOD(t.Context(), tx, e.tenant, ref(old), e.actor())
				return err //nolint:wrapcheck // test
			})
		},
	} {
		if err := run(); !errors.Is(err, cash.ErrOrderAlreadyPaid) {
			t.Errorf("%s trên đơn đã đủ tiền: %v", name, err)
		}
	}
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'review' AND version = $2`, old.ID, old.Version); n != 1 {
		t.Error("lệnh bị từ chối mà dòng đổi")
	}
	if got := e.get(o.ID); got.Version != before.Version || got.CODAmount != 0 || e.status(at.TransferCode) != cash.AttemptPaid {
		t.Errorf("lệnh bị từ chối mà đơn hay lượt đổi: version %d → %d, thu hộ %d", before.Version, got.Version, got.CODAmount)
	}
}

// runBackfill chạy lại khối điền dữ liệu của migration tên name trên dữ liệu của test.
func (e *attemptEnv) runBackfill(name string) {
	e.t.Helper()
	sql, err := fs.ReadFile(migrations.FS, name)
	if err != nil {
		e.t.Fatal(err)
	}
	_, block, ok := strings.Cut(string(sql), "-- +goose StatementBegin")
	block, _, ok2 := strings.Cut(block, "-- +goose StatementEnd")
	if !ok || !ok2 {
		e.t.Fatalf("migration %s không có khối điền dữ liệu", name)
	}
	if _, err := e.staff.Owner.Pool.Exec(e.t.Context(), block); err != nil {
		e.t.Fatalf("chạy khối điền dữ liệu: %v", err)
	}
}

// Câu điền dữ liệu của migration 0912 trên dòng treo của bản cũ: đơn đã đủ tiền thì dòng thiếu đóng với paid_later; đơn chưa
// đủ, đơn đã hủy thì giữ nguyên.
func TestMigration0912_BackfillClosesPaidOrders(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	_, at, paid := e.short("1", 600000)
	e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 30000))
	paid = e.stuck(paid)
	_, _, open := e.short("3", 600000)
	gone, _, cancelled := e.short("4", 600000)
	e.cancel(gone.ID)
	e.staff.ExecSQL(t, e.tenant, `UPDATE ord.orders SET prepaid_total = grand_total, cod_amount = 0, payment_status = 'paid' WHERE id = $1`, gone.ID)

	e.runBackfill("0912_cash_bank_txn_paid_later.sql")
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'resolved' AND resolution = 'paid_later'
		AND resolved_by IS NULL AND resolved_at IS NOT NULL AND version = $2`, paid.ID, paid.Version+1); n != 1 {
		t.Error("dòng treo của đơn đã đủ tiền chưa được đóng")
	}
	e.wantStillOpen(open.ID, cash.ReviewUnderpaid)
	e.wantStillOpen(cancelled.ID, cash.ReviewUnderpaid)
}
