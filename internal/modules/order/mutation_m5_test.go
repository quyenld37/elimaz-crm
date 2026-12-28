package order_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Test giết đột biến còn sống của vùng rủi ro cao M5 trong gói order (Task 221, gremlins): biên đầu vào, nhánh lỗi
// sau savepoint, lượt mua cùng mã ngoài đang chờ khóa, thứ tự khóa claims khi hủy lô đơn nháp.

// mutLongTx là tùy chọn transaction của các lượt phải chờ khóa trong test (lock_timeout dài, chỉ làm chốt chống treo).
func mutLongTx() db.TxOptions {
	return db.TxOptions{LockTimeout: 30 * time.Second, StatementTimeout: 60 * time.Second}
}

// mutHeldTx mở một transaction crm_app của tenant, chạy work trong đó, báo ready rồi giữ transaction (và mọi khóa)
// tới khi release đóng; kết quả commit gửi vào kênh trả về.
func (f *flashEnv) mutHeldTx(work func(ctx context.Context, tx pgx.Tx) error, ready chan<- struct{},
	release <-chan struct{},
) <-chan error {
	done := make(chan error, 1)
	go func() {
		once := false
		done <- tenancy.WithTenant(f.t.Context(), f.staff.App, f.tenant, func(tx pgx.Tx) error {
			if err := work(f.t.Context(), tx); err != nil {
				return err
			}
			if !once {
				once = true
				close(ready)
			}
			<-release
			return nil
		}, mutLongTx())
	}()
	return done
}

// mutHold mở transaction giữ khóa (mutHeldTx), chờ work chạy xong, trả kênh kết quả commit và hàm thả transaction
// (gọi nhiều lần vô hại; test dừng sớm thì t.Cleanup thả).
func (f *flashEnv) mutHold(work func(ctx context.Context, tx pgx.Tx) error) (<-chan error, func()) {
	f.t.Helper()
	ready, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	free := func() { once.Do(func() { close(release) }) }
	f.t.Cleanup(free)
	done := f.mutHeldTx(work, ready, release)
	select {
	case <-ready:
	case err := <-done:
		f.t.Fatalf("transaction giữ khóa kết thúc sớm: %v", err)
	}
	return done, free
}

// mutBlocked chạy work trong một transaction tenant ở goroutine riêng và chờ tới khi kết nối của nó đứng chờ một
// khóa; trả kênh kết quả.
func (f *flashEnv) mutBlocked(work func(ctx context.Context, tx pgx.Tx) error) <-chan error {
	f.t.Helper()
	pids, done := make(chan int32, 1), make(chan error, 1)
	go func() {
		done <- tenancy.WithTenant(f.t.Context(), f.staff.App, f.tenant, func(tx pgx.Tx) error {
			pid, err := mutPid(f.t.Context(), tx)
			if err != nil {
				return err
			}
			select {
			case pids <- pid:
			default:
			}
			return work(f.t.Context(), tx)
		}, mutLongTx())
	}()
	select {
	case pid := <-pids:
		f.mutWaitBlocked(pid, done)
	case err := <-done:
		f.t.Fatalf("lượt chờ khóa kết thúc trước khi đứng chờ: %v", err)
	}
	return done
}

// mutPid đọc pid của kết nối đang chạy tx (để chờ tới khi nó đứng chờ khóa).
func mutPid(ctx context.Context, tx pgx.Tx) (int32, error) {
	var pid int32
	err := tx.QueryRow(ctx, `SELECT pg_backend_pid()`).Scan(&pid)
	return pid, err //nolint:wrapcheck // test
}

// mutWaitBlocked chờ tới khi kết nối pid đứng chờ một khóa chưa được cấp (pg_locks). Giờ thật chỉ làm chốt chống treo.
func (f *flashEnv) mutWaitBlocked(pid int32, failed <-chan error) {
	f.t.Helper()
	deadline := time.Now().Add(30 * time.Second)
	for f.count(`SELECT count(*) FROM pg_locks WHERE pid = $1 AND NOT granted`, pid) == 0 {
		select {
		case err := <-failed:
			f.t.Fatalf("lượt chờ khóa kết thúc trước khi đứng chờ: %v", err)
		default:
		}
		if time.Now().After(deadline) {
			f.t.Fatalf("kết nối %d không đứng chờ khóa", pid)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

// Biên đầu vào của BuyFlash, lượt lặp cùng mã ngoài khi đã hết suất, tổng tiền vượt MaxMoney, biên ghi chú của
// CompleteFlashDraft.
func TestMutM5_FlashBuyInputs(t *testing.T) {
	t.Parallel()
	f := newFlashWebEnv(t)
	s := f.schedule(1, 2, 10)
	c := f.customers(1)[0]

	// flashbuy.go:85 (|| đầu → &&): chỉ thiếu món, khách hay website đều là ErrInvalidInput.
	for _, in := range []order.FlashBuyInput{
		{WebsiteID: f.site, ItemID: uuid.Nil, CustomerID: c, Qty: 1, ExternalRef: "MUT-NIL-ITEM", Now: f.start.Add(time.Minute)},
		{WebsiteID: f.site, ItemID: s.item, CustomerID: uuid.Nil, Qty: 1, ExternalRef: "MUT-NIL-CUST", Now: f.start.Add(time.Minute)},
		{ItemID: s.item, CustomerID: c, Qty: 1, ExternalRef: "MUT-NIL-SITE", Now: f.start.Add(time.Minute)},
	} {
		if _, err := f.buyOnce(t.Context(), in); !errors.Is(err, order.ErrInvalidInput) {
			t.Errorf("thiếu món, khách hay website %+v: %v; muốn ErrInvalidInput", in, err)
		}
	}

	// flashbuy.go:85 (Qty > maxFlashQty → >=): Qty 10 hợp lệ, vượt giới hạn 2 của món → over_limit, không lỗi.
	if res, err := f.buyOnce(t.Context(), f.in(s, c, 10)); err != nil || res.Result != order.FlashOverLimit {
		t.Errorf("qty 10: %+v, %v; muốn over_limit", res, err)
	}

	// flashbuy.go:101 (found || err → &&): món 1 suất, giới hạn 2; lượt lặp cùng mã ngoài sau khi đã mua → bought
	// với đúng đơn đó (không lấy suất lần nữa, không sold_out).
	in := f.in(s, c, 1)
	first := f.mustBuy(in)
	again, err := f.buyOnce(t.Context(), in)
	if err != nil || again.Result != order.FlashBought || again.OrderID != first.OrderID {
		t.Errorf("lặp cùng mã ngoài: %+v, %v; muốn bought đơn %s", again, err, first.OrderID)
	}

	// flashbuy.go:235 (|| → &&, hai chỗ): giá flash × 2 vượt MaxMoney (không tràn int64) → ErrTotalOverflow.
	big := f.scheduleAt(catalog.MaxMoney, catalog.MaxMoney-1, 2, 2, 10)
	if _, err := f.buyOnce(t.Context(), f.in(big, c, 2)); !errors.Is(err, order.ErrTotalOverflow) {
		t.Errorf("tổng vượt MaxMoney: %v; muốn ErrTotalOverflow", err)
	}

	// flashcomplete.go:61 (> maxWebNoteRunes → >=): ghi chú đúng 2000 ký tự hợp lệ; mã ngoài không có → ErrNotFound.
	cin := order.CompleteFlashInput{
		ExternalRef: "MUT-KHONG-CO", Phone: "0912345678", ShipAddress: *fullAddress(), ShippingFee: 30000,
		Note: strings.Repeat("ă", 2000),
	}
	if _, err := f.complete(cin, f.start.Add(time.Minute)); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("ghi chú 2000 ký tự: %v; muốn ErrNotFound", err)
	}
}

// flashbuy.go:137 (found || err → &&): lượt A của khách giữ claim (giới hạn 1) chưa commit; lượt B cùng khách cùng mã
// ngoài đọc chưa thấy đơn, đứng chờ ở Claim; A commit → Claim của B vượt giới hạn, đọc lại theo mã ngoài → bought với
// đơn của A (không over_limit).
func TestMutM5_FlashBuyClaimWaitsSameRef(t *testing.T) {
	t.Parallel()
	f := newFlashEnv(t)
	s := f.schedule(3, 1, 10)
	in := f.in(s, f.customers(1)[0], 1)
	var a order.FlashBuyResult
	aDone, release := f.mutHold(func(ctx context.Context, tx pgx.Tx) error {
		var err error
		a, err = f.writer().BuyFlash(ctx, tx, in, f.service)
		return err //nolint:wrapcheck // test
	})
	if a.Result != order.FlashBought {
		t.Fatalf("lượt A: %+v", a)
	}
	var b order.FlashBuyResult
	bDone := f.mutBlocked(func(ctx context.Context, tx pgx.Tx) error {
		var err error
		b, err = f.writer().BuyFlash(ctx, tx, in, f.service)
		return err //nolint:wrapcheck // test
	})
	release()
	if err := <-aDone; err != nil {
		t.Fatalf("commit lượt A: %v", err)
	}
	if err := <-bDone; err != nil || b.Result != order.FlashBought || b.OrderID != a.OrderID {
		t.Fatalf("lượt B: %+v, %v; muốn bought đơn %s", b, err, a.OrderID)
	}
}

// flashbuy.go:192 (err != nil || found: phủ định, && ) và flashbuy.go:260 (ConstraintName == externalRefKey → !=):
// transaction A tạo đơn web thường cùng mã ngoài (khóa nghiệp vụ khác) chưa commit; lượt mua flash B đọc chưa thấy
// đơn, chèn đơn nháp thì đứng chờ unique; A commit → B đụng orders_external_ref_key, lùi savepoint, đọc lại thấy đơn
// không phải flash → ErrDuplicateOrder (không ErrFlashRetry, không lỗi chèn thô); claim của B đã trả.
func TestMutM5_FlashBuyRefTakenByWebOrder(t *testing.T) {
	t.Parallel()
	f := newFlashWebEnv(t)
	s := f.schedule(3, 2, 10)
	plain := f.variant(250000, 5)
	in := f.in(s, f.customers(1)[0], 1)
	aDone, release := f.mutHold(func(ctx context.Context, tx pgx.Tx) error {
		_, err := f.writer().Create(ctx, tx, order.CreateInput{
			IdempotencyKey: uuid.New(), SellerID: f.seller, Channel: order.ChannelWeb, ExternalRef: in.ExternalRef,
			Intent: order.IntentNew, Customer: customer.OrderCustomerInput{FullName: "Chị Lan"},
			ShipAddress: fullAddress(), Lines: []order.LineInput{ln(plain, 1, 0)},
		}, f.actor, f.start)
		return err //nolint:wrapcheck // test
	})
	bDone := f.mutBlocked(func(ctx context.Context, tx pgx.Tx) error {
		_, err := f.writer().BuyFlash(ctx, tx, in, f.service)
		return err //nolint:wrapcheck // test
	})
	release()
	if err := <-aDone; err != nil {
		t.Fatalf("commit đơn web A: %v", err)
	}
	if err := <-bDone; !errors.Is(err, order.ErrDuplicateOrder) {
		t.Fatalf("lượt mua B: %v; muốn ErrDuplicateOrder", err)
	}
	if got := f.claimed(s.item); got != 0 {
		t.Errorf("đã lấy sau lượt B lỗi: %d; muốn 0", got)
	}
}

// flashrelease.go:83 (c != 0 → ==): hủy lô hai đơn nháp quá hạn (món I1 < I2, khách CB > CA: đơn (I1, CB), (I2, CA))
// trả claims theo (món, khách) tăng dần: khi dòng claim (I1, CB) đang bị transaction khác khóa, lượt hủy đứng chờ ở
// đó mà chưa khóa (I2, CA) (thứ tự theo khách sẽ khóa (I2, CA) trước).
func TestMutM5_FlashExpireClaimLockOrder(t *testing.T) {
	t.Parallel()
	f := newFlashEnv(t)
	s1, s2 := f.schedule(2, 1, 10), f.schedule(2, 1, 10)
	if compareUUID(s1.item, s2.item) > 0 {
		s1, s2 = s2, s1
	}
	cs := f.customers(2)
	ca, cb := cs[0], cs[1]
	if compareUUID(ca, cb) > 0 {
		ca, cb = cb, ca
	}
	f.mustBuy(f.in(s1, cb, 1))
	f.mustBuy(f.in(s2, ca, 1))

	claimSQL := `SELECT quantity FROM promotion.flash_sale_claims WHERE flash_sale_item_id = $1 AND customer_id = $2
		FOR UPDATE`
	lockDone, release := f.mutHold(func(ctx context.Context, tx pgx.Tx) error {
		var q int
		return tx.QueryRow(ctx, claimSQL, s1.item, cb).Scan(&q)
	})
	var n int
	expDone := f.mutBlocked(func(ctx context.Context, tx pgx.Tx) error {
		var err error
		n, err = f.writer().ExpireDrafts(ctx, tx, f.start.Add(20*time.Minute), 500)
		return err //nolint:wrapcheck // test
	})
	probe := f.app(func(tx pgx.Tx) error {
		var q int
		return tx.QueryRow(t.Context(), claimSQL+" NOWAIT", s2.item, ca).Scan(&q)
	})
	release()
	if err := <-lockDone; err != nil {
		t.Fatalf("transaction khóa claim: %v", err)
	}
	if err := <-expDone; err != nil || n != 2 {
		t.Fatalf("hủy lô: %d, %v; muốn 2", n, err)
	}
	if probe != nil {
		t.Fatalf("claim (I2, CA) đã bị lượt hủy khóa trước (I1, CB): %v", probe)
	}
}

func compareUUID(a, b uuid.UUID) int { return strings.Compare(string(a[:]), string(b[:])) }

// Biên của validateWebQuote (webquote.go:202, 206, 210) và validShipChoice (webshipping.go:86): giá trị đúng bằng
// giới hạn là hợp lệ (biến thể lạ → dòng unavailable, không lỗi).
func TestMutM5_QuoteWebBounds(t *testing.T) {
	t.Parallel()
	e := newQuoteEnv(t)
	gone := uuid.New()
	maxMoney := catalog.MaxMoney
	for name, in := range map[string]order.WebQuoteInput{
		"giá gửi 0 (202:58)":                        {Lines: []order.WebLine{wl(gone, 1, 0)}},
		"giá gửi = MaxMoney (202:83)":               {Lines: []order.WebLine{wl(gone, 1, maxMoney)}},
		"phí = MaxMoney (206:42)":                   {Lines: []order.WebLine{wl(gone, 1, 100000)}, ShippingFee: maxMoney},
		"mã dài 64 ký tự (210:34)":                  {Lines: []order.WebLine{wl(gone, 1, 100000)}, CouponCode: strings.Repeat("Ă", 64)},
		"lựa chọn phí 0 (webshipping 86:15)":        {Lines: []order.WebLine{wl(gone, 1, 100000)}, Shipping: &order.WebShipChoice{Fee: 0}},
		"lựa chọn phí MaxMoney (webshipping 86:29)": {Lines: []order.WebLine{wl(gone, 1, 100000)}, ShippingFee: maxMoney, Shipping: &order.WebShipChoice{Fee: maxMoney}},
	} {
		q, err := e.quote(in)
		if err != nil || len(q.Lines) != 1 || q.Lines[0].Problem != order.ProblemUnavailable {
			t.Errorf("%s: %+v, %v; muốn báo giá, dòng unavailable", name, q, err)
		}
	}
}

// web.go:171 (ghi chú 2000 ký tự hợp lệ), web.go:257 (lỗi ErrInvalidInput của Create sau savepoint, không có đơn
// cùng mã ngoài → trả nguyên lỗi), web.go:279 (queued có vấn đề giao hàng: báo giá không kèm lựa chọn → vẫn tạo đơn
// price_review), web.go:410 (dòng không chiến dịch đứng trước không làm bỏ chiến dịch của dòng sau).
func TestMutM5_CreateFromWebPaths(t *testing.T) {
	t.Parallel()
	e := newWebEnv(t)
	_, plain := e.product(5, 200000)
	pc, camp := e.product(5, 400000)
	c := e.campaign(20, true, pc)

	in := e.webInput("0903000501", "", wl(plain[0], 1, 200000))
	in.Note = strings.Repeat("ă", 2000)
	if res, err := e.createWeb(in); err != nil || res.OrderID == uuid.Nil {
		t.Errorf("ghi chú 2000 ký tự: %+v, %v", res, err)
	}

	bad := e.webInput("0903000502", "", wl(plain[0], 1, 200000))
	bad.ShipAddress.Name = ""
	if res, err := e.createWeb(bad); !errors.Is(err, order.ErrInvalidInput) || res.OrderID != uuid.Nil {
		t.Errorf("địa chỉ thiếu tên: %+v, %v; muốn ErrInvalidInput", res, err)
	}

	ch := shipChoice(uuid.New(), 30000)
	ch.Problem = order.ShipProblemCarrierUnavailable
	queued := e.withShipping(e.webInput("0903000503", "", wl(plain[0], 1, 200000)), ch, 30000)
	queued.SubmittedVia = order.SubmittedQueued
	if res, err := e.createWeb(queued); err != nil || !res.PriceReview {
		t.Errorf("queued hãng ẩn: %+v, %v; muốn đơn price_review", res, err)
	}

	two := e.webInput("0903000504", "", wl(plain[0], 1, 200000), wl(camp[0], 1, 400000))
	res, err := e.createWeb(two)
	if err != nil {
		t.Fatalf("hai dòng: %v", err)
	}
	if r := e.itemRow(res.OrderID, camp[0]); r.campaign == nil || *r.campaign != c.ID {
		t.Errorf("dòng chiến dịch sau dòng thường: %+v; muốn chiến dịch %s", r, c.ID)
	}
}

// webintake.go:88 (Events == nil || Queue == nil → &&): Writer chỉ có một trong hai → lỗi, không ghi gì (đọc lại trong
// cùng tx vẫn mặc định). webview.go:135 (> maxWebCancelNoteRunes → >=): lời nhắn hủy đúng 500 ký tự hợp lệ; mã ngoài
// không có → ErrNotFound.
func TestMutM5_WebIntakeWiringAndCancelNote(t *testing.T) {
	t.Parallel()
	e := newOrderEnv(t)
	now := time.Now().UTC().Truncate(time.Second)
	site := e.staff.Site(t, e.tenant)
	for name, w := range map[string]order.Writer{
		"thiếu Queue":  {Events: events.NewRegistry()},
		"thiếu Events": {Queue: queue.NewQueue()},
	} {
		var wi order.WebIntake
		var setErr error
		err := e.app(func(tx pgx.Tx) error {
			_, setErr = w.SetWebIntake(t.Context(), tx, site, true, "Nghỉ Tết", 1, e.actor, now)
			var err error
			wi, err = order.GetWebIntake(t.Context(), tx, site)
			return err //nolint:wrapcheck // test
		})
		if setErr == nil || err != nil || wi.Paused || wi.Version != 1 {
			t.Errorf("%s: lỗi %v, đọc lại %+v (%v); muốn lỗi, không đổi", name, setErr, wi, err)
		}
	}

	err := e.app(func(tx pgx.Tx) error {
		_, err := e.writer().CancelFromWeb(t.Context(), tx, e.seller, "MUT-KHONG-CO", strings.Repeat("ă", 500), e.actor,
			now)
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, order.ErrNotFound) {
		t.Errorf("lời nhắn 500 ký tự: %v; muốn ErrNotFound", err)
	}
}
