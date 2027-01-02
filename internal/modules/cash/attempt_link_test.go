package cash_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// linkPrefix: website mặc định của shop thử.
const linkPrefix = "https://elimaz.com.vn/thanh-toan/"

func (e *attemptEnv) link(id uuid.UUID) (l cash.PaymentLink, err error) {
	err = e.app(func(tx pgx.Tx) (err error) {
		l, err = e.svc.CreateLink(e.t.Context(), tx, e.tenant, id, e.actor())
		return err //nolint:wrapcheck // test
	})
	return l, err
}

func (e *attemptEnv) mustLink(id uuid.UUID) cash.PaymentLink {
	e.t.Helper()
	l, err := e.link(id)
	if err != nil {
		e.t.Fatalf("tạo link: %v", err)
	}
	return l
}

func (e *attemptEnv) cancelLink(id uuid.UUID, version int64) error {
	return e.app(func(tx pgx.Tx) error {
		_, err := e.svc.CancelLink(e.t.Context(), tx, e.tenant, id, version)
		return err //nolint:wrapcheck // test
	})
}

func (e *attemptEnv) toCOD(id uuid.UUID, version int64) (o order.Order, err error) {
	err = e.app(func(tx pgx.Tx) (err error) {
		o, err = e.svc.SwitchToCOD(e.t.Context(), tx, e.tenant, id, version, e.actor())
		return err //nolint:wrapcheck // test
	})
	return o, err
}

// byLink đọc lượt theo link như trang của khách.
func (e *attemptEnv) byLink(tenant uuid.UUID, url logging.Secret) (v cash.AttemptView, err error) {
	err = tenancy.WithTenant(e.t.Context(), e.staff.App, tenant, func(tx pgx.Tx) (err error) {
		v, err = e.svc.AttemptByLink(e.t.Context(), tx, logging.Secret(strings.TrimPrefix(string(url), linkPrefix)))
		return err //nolint:wrapcheck // test
	})
	return v, err //nolint:wrapcheck // test
}

// received ghi tiền của lượt mới nhất trong tx bằng Ingest, như khi ngân hàng báo có.
func (e *attemptEnv) received(ctx context.Context, tx pgx.Tx, o order.Order, amount int64) error {
	var account uuid.UUID
	var code string
	if err := tx.QueryRow(ctx, `SELECT account_id, transfer_code FROM cash.payment_attempts WHERE order_id = $1
		ORDER BY created_at DESC, id DESC LIMIT 1`, o.ID).Scan(&account, &code); err != nil {
		return err //nolint:wrapcheck // test
	}
	_, err := e.svc.Ingest(ctx, tx, e.tenant, account, e.transfer(uuid.NewString(), code, amount), cash.TxnWebhook)
	return err //nolint:wrapcheck // test
}

// Tạo link cho đơn nhân viên lên: lượt order_link đủ số phải thu, link mở được đúng lượt đó, đơn không đổi gì; database chỉ có
// băm của token.
func TestPaymentLink_Create(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	l := e.mustLink(o.ID)
	token, ok := strings.CutPrefix(string(l.URL), linkPrefix)
	if !ok || len(token) != 32 || !l.Opened || l.Attempt.Origin != cash.AttemptOrderLink || l.Attempt.Amount != 630000 ||
		l.Attempt.Status != cash.AttemptPending || !l.Attempt.ExpiresAt.Equal(e.now.Add(30*time.Minute)) {
		t.Fatalf("link: %+v, token dài %d", l.Attempt, len(token))
	}
	if got, err := e.byLink(e.tenant, l.URL); err != nil || got.ID != l.Attempt.ID || got.QRPayload != l.Attempt.QRPayload {
		t.Errorf("mở link: %+v %v", got, err)
	}
	if got := e.get(o.ID); got.PendingReason != "" || got.Status != order.StatusNew || got.Version != o.Version {
		t.Errorf("đơn bị đổi: %s %q version %d", got.Status, got.PendingReason, got.Version)
	}
	if n := e.count(`SELECT count(*) FROM cash.payment_attempts a WHERE a.link_token_sha256 = sha256($1::text::bytea)
		AND strpos(a::text, $1::text) = 0`, token); n != 1 {
		t.Error("database không chỉ giữ băm của token")
	}
	var url logging.Secret
	e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
		url, err = e.svc.LinkURL(ctx, tx, e.tenant, l.Attempt.ID)
		return err //nolint:wrapcheck // test
	})
	if url != l.URL {
		t.Error("đọc lại lượt không ra đúng link")
	}
	confirmed := e.orderD2()
	if _, err := e.link(confirmed.ID); err != nil {
		t.Errorf("đơn đã xác nhận: %v", err)
	}
}

// Link còn hạn: bấm lại ra đúng link cũ. Hết hạn: link mới, link cũ không phải lượt đang chờ nữa.
func TestPaymentLink_ReusesPending(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	first := e.mustLink(o.ID)
	e.now = e.now.Add(29 * time.Minute)
	if again := e.mustLink(o.ID); again.URL != first.URL || again.Attempt.ID != first.Attempt.ID || again.Opened {
		t.Error("link còn hạn mà ra link khác")
	}
	e.now = e.now.Add(time.Minute)
	next := e.mustLink(o.ID)
	if next.URL == first.URL || next.Attempt.ID == first.Attempt.ID || !next.Opened {
		t.Error("link hết hạn mà trả lại link cũ")
	}
	if got, err := e.byLink(e.tenant, first.URL); err != nil || got.ID != first.Attempt.ID || got.Status != cash.AttemptExpired {
		t.Errorf("mở link hết hạn: %+v %v", got, err)
	}
}

// Đơn đã cọc: link chỉ thu phần còn lại.
func TestPaymentLink_OnlyRemainder(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	e.mustRecord(o.ID, cash.MethodDeposit, 200000)
	if l := e.mustLink(o.ID); l.Attempt.Amount != 430000 {
		t.Errorf("link thu %d, muốn 430000", l.Attempt.Amount)
	}
}

// Công tắc tắt hay tài khoản tạm dừng: từ chối, kể cả khi đang có link; không để lại lượt.
func TestPaymentLink_Disabled(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, linked := e.newOrder(), e.newOrder()
	e.mustLink(linked.ID)
	e.settings(cash.PaySettings{WebCheckoutEnabled: true, ExpiresMinutes: 30})
	for _, id := range []uuid.UUID{o.ID, linked.ID} {
		if _, err := e.link(id); !errors.Is(err, cash.ErrPaymentLinkDisabled) {
			t.Errorf("tắt công tắc: %v", err)
		}
	}
	if n := e.count("SELECT count(*) FROM cash.payment_attempts WHERE order_id = $1", o.ID); n != 0 {
		t.Errorf("bị từ chối mà vẫn có %d lượt", n)
	}
}

// Đơn đã gửi hãng, hết tiền phải thu, đang chờ chuyển khoản theo mã của website: không tạo được link; đơn không có → lỗi riêng.
func TestPaymentLink_ShippedOrder(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	shipped := e.orderD2()
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		_, err := e.shop.Shipment(ctx, tx, e.seller, shipped.ID, e.user)
		return err //nolint:wrapcheck // test
	})
	paid := e.newOrder()
	e.mustRecord(paid.ID, cash.MethodCash, 630000)
	web, v := e.waiting()
	for what, id := range map[string]uuid.UUID{"đã gửi hãng": shipped.ID, "hết tiền phải thu": paid.ID, "đơn web đang chờ": web.ID} {
		if _, err := e.link(id); !errors.Is(err, cash.ErrPaymentLinkUnavailable) {
			t.Errorf("%s: %v", what, err)
		}
	}
	if e.status(v.TransferCode) != cash.AttemptPending {
		t.Error("lượt của website bị đụng")
	}
	if _, err := e.link(uuid.New()); !errors.Is(err, cash.ErrOrderNotFound) {
		t.Errorf("đơn không có: %v", err)
	}
}

// Link hết hạn: chỉ đóng link, đơn giữ nguyên, tạo lại được.
func TestPaymentLink_Expire_KeepsOrder(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	l := e.mustLink(o.ID)
	e.now = e.now.Add(time.Hour)
	if n := e.expire(); n != 1 {
		t.Fatalf("đóng %d lượt, muốn 1", n)
	}
	if got := e.get(o.ID); got.Status != order.StatusNew || got.Version != o.Version || e.held(o) != 2 ||
		e.status(l.Attempt.TransferCode) != cash.AttemptExpired {
		t.Errorf("đơn %s version %d, lượt %s", got.Status, got.Version, e.status(l.Attempt.TransferCode))
	}
	if next := e.mustLink(o.ID); next.URL == l.URL {
		t.Error("tạo lại ra link cũ")
	}
}

// Sửa đơn đổi tổng tiền: link cũ hủy trong cùng giao dịch, khách mở không thấy nữa, không tự cấp link mới; tạo lại ra số mới.
func TestPaymentLink_TotalChanged_Cancels(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	l := e.mustLink(o.ID)
	e.shipping(o, 50000)
	if got := e.latest(o.ID); got.ID != l.Attempt.ID || got.Status != cash.AttemptCancelled {
		t.Fatalf("lượt sau khi sửa đơn: %+v", got)
	}
	if _, err := e.byLink(e.tenant, l.URL); !errors.Is(err, cash.ErrPaymentLinkNotFound) {
		t.Errorf("mở link đã hủy: %v", err)
	}
	if next := e.mustLink(o.ID); next.URL == l.URL || next.Attempt.Amount != 650000 {
		t.Errorf("link mới thu %d, muốn 650000", next.Attempt.Amount)
	}
}

// Link đã hủy hay hết hạn mà đơn nhận đủ tiền theo đường khác: khách mở thấy ClosePaid. Mới trả một phần, đơn đã hủy: như
// trước (không có link, hết hạn không lý do).
func TestPaymentLink_PaidOtherway(t *testing.T) {
	t.Parallel()
	for what, c := range map[string]struct {
		expire, cancelOrder bool
		cash                int64
		reason              string
		gone                bool
	}{
		"tiền mặt đủ, link bị hủy":         {cash: 630000, reason: cash.ClosePaid},
		"hết hạn rồi tiền mặt đủ":          {expire: true, cash: 630000, reason: cash.ClosePaid},
		"tiền mặt một phần, link bị hủy":   {cash: 200000, gone: true},
		"hết hạn rồi tiền mặt một phần":    {expire: true, cash: 200000},
		"đủ tiền rồi hủy đơn, link bị hủy": {cash: 630000, cancelOrder: true, gone: true},
		"hết hạn, đủ tiền rồi hủy đơn":     {expire: true, cash: 630000, cancelOrder: true},
	} {
		t.Run(what, func(t *testing.T) {
			t.Parallel()
			e := newAttemptEnv(t)
			o := e.newOrder()
			l := e.mustLink(o.ID)
			status := cash.AttemptCancelled
			if c.expire {
				e.now = e.now.Add(31 * time.Minute)
				e.expire()
				status = cash.AttemptExpired
			}
			e.mustRecord(o.ID, cash.MethodCash, c.cash)
			if c.cancelOrder {
				e.staff.ExecSQL(t, e.tenant, `UPDATE ord.orders SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, o.ID)
			}
			got, err := e.byLink(e.tenant, l.URL)
			if c.gone {
				if !errors.Is(err, cash.ErrPaymentLinkNotFound) {
					t.Fatalf("mở link: %+v %v, muốn không có link", got, err)
				}
				return
			}
			if err != nil || got.ID != l.Attempt.ID || got.Status != status || got.CloseReason != c.reason {
				t.Errorf("mở link: %s/%q %v, muốn %s/%q", got.Status, got.CloseReason, err, status, c.reason)
			}
		})
	}
}

// Hủy link: version cũ bị từ chối, hủy xong mã chuyển khoản tra ra lượt đã hủy, là điều kiện để TT-5 đưa tiền theo mã đó vào Cần
// xử lý (bảng giao dịch ngân hàng chưa có ở TT-8). Không còn link, link đã trả, lượt của website: không hủy được.
func TestPaymentLink_PaidAfterCancel_GoesReview(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	l := e.mustLink(o.ID)
	if err := e.cancelLink(o.ID, l.Attempt.Version+1); !errors.Is(err, order.ErrVersionConflict) {
		t.Errorf("version lệch: %v", err)
	}
	before := e.signals(o.ID)
	if err := e.cancelLink(o.ID, l.Attempt.Version); err != nil {
		t.Fatalf("hủy link: %v", err)
	}
	if e.signals(o.ID) != before+1 {
		t.Error("hủy link không báo màn hình")
	}
	code, ok := cash.ExtractTransferCode("MBVCB " + l.Attempt.TransferCode + " CT DEN")
	if !ok || e.status(code) != cash.AttemptCancelled || e.get(o.ID).Version != o.Version {
		t.Errorf("mã %s: %s", code, e.status(code))
	}
	if err := e.cancelLink(o.ID, l.Attempt.Version+1); !errors.Is(err, cash.ErrPaymentNotAllowed) {
		t.Errorf("hủy lần nữa: %v", err)
	}
	late := e.mustIngest(l.Attempt.AccountID, e.transfer("1", l.Attempt.TransferCode, 630000))
	if late.State != cash.TxnReview || late.ReviewReason != cash.ReviewOldCode || e.get(o.ID).PrepaidTotal != 630000 {
		t.Errorf("trả sau khi hủy link: %s/%s, đã ghi %d", late.State, late.ReviewReason, e.get(o.ID).PrepaidTotal)
	}
	web, v := e.waiting()
	if err := e.cancelLink(web.ID, v.Version); !errors.Is(err, cash.ErrPaymentNotAllowed) || e.status(v.TransferCode) != cash.AttemptPending {
		t.Errorf("hủy lượt của website: %v", err)
	}
	paid := e.newOrder()
	pl := e.mustLink(paid.ID)
	e.must(func(ctx context.Context, tx pgx.Tx) error { return e.received(ctx, tx, paid, 630000) })
	if err := e.cancelLink(paid.ID, pl.Attempt.Version); !errors.Is(err, cash.ErrPaymentJustReceived) {
		t.Errorf("hủy link đã trả: %v", err)
	}
}

// Đơn web đang chờ → COD: lượt đóng, đơn hết chờ, vẫn Mới, thu hộ đủ, hết hạn không bị hủy nữa. Đơn không chờ, version cũ, đơn
// không có: từ chối, không đổi gì.
func TestSwitchToCOD(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.waiting()
	if _, err := e.toCOD(o.ID, o.Version+1); !errors.Is(err, order.ErrVersionConflict) || e.status(v.TransferCode) != cash.AttemptPending {
		t.Errorf("version lệch: %v, lượt %s", err, e.status(v.TransferCode))
	}
	got, err := e.toCOD(o.ID, o.Version)
	if err != nil || got.PendingReason != "" || got.Status != order.StatusNew || got.CODAmount != 630000 ||
		e.status(v.TransferCode) != cash.AttemptCancelled {
		t.Fatalf("đổi sang COD: %v, đơn %s %q thu hộ %d, lượt %s", err, got.Status, got.PendingReason, got.CODAmount, e.status(v.TransferCode))
	}
	e.now = e.now.Add(time.Hour)
	if n := e.expire(); n != 0 || e.get(o.ID).Status != order.StatusNew {
		t.Errorf("sau khi đổi sang COD vẫn đóng %d lượt", n)
	}
	if _, err := e.toCOD(o.ID, got.Version); !errors.Is(err, order.ErrInvalidTransition) {
		t.Errorf("đơn không chờ: %v", err)
	}
	if _, err := e.toCOD(uuid.New(), 1); !errors.Is(err, cash.ErrOrderNotFound) {
		t.Errorf("đơn không có: %v", err)
	}
}

// Tiền về đúng lúc bấm Chuyển sang COD: bên nào khóa đơn trước thì thắng. Tiền trước → ErrPaymentJustReceived, tiền còn nguyên
// trên đơn.
func TestSwitchToCOD_RaceWithIngest(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.waiting()
	done := make(chan error, 1)
	toCOD := func() {
		_, err := e.toCOD(o.ID, o.Version)
		done <- err
	}
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		if err := e.received(ctx, tx, o, 630000); err != nil {
			return err
		}
		go toCOD()
		select {
		case err := <-done:
			t.Errorf("đổi sang COD không chờ khóa đơn: %v", err)
			done <- err
		case <-time.After(200 * time.Millisecond):
		}
		return nil
	})
	if err := <-done; !errors.Is(err, cash.ErrPaymentJustReceived) {
		t.Errorf("tiền về trước: %v", err)
	}
	if got := e.get(o.ID); got.CODAmount != 0 || got.PrepaidTotal != 630000 || e.status(v.TransferCode) != cash.AttemptPaid {
		t.Errorf("thu hộ %d, đã trả %d, lượt %s", got.CODAmount, got.PrepaidTotal, e.status(v.TransferCode))
	}
}

// Token sai, token của shop khác không mở được gì.
func TestPaymentLink_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	l := e.mustLink(e.newOrder().ID)
	b := e.staff.Tenant(t, "B")
	for what, c := range map[string]struct {
		tenant uuid.UUID
		url    logging.Secret
	}{
		"shop khác": {b, l.URL}, "token sai": {e.tenant, l.URL + "x"}, "token rỗng": {e.tenant, ""},
	} {
		if _, err := e.byLink(c.tenant, c.url); !errors.Is(err, cash.ErrPaymentLinkNotFound) {
			t.Errorf("%s: %v", what, err)
		}
	}
}
