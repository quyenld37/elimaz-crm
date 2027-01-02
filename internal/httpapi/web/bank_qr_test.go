package web_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Đơn web chọn chuyển khoản (TT-4): đơn chờ chuyển khoản, lượt thanh toán trong câu trả lời, website hỏi lại lượt.

// qrEnv là orderEnv có module tiền, tài khoản nhận tiền và công tắc web bật (hạn 45 phút).
type qrEnv struct {
	*orderEnv
	svc     *cash.Service
	readKey string
	variant uuid.UUID
}

type paymentBody struct {
	Status        string     `json:"status"`
	Amount        int64      `json:"amount"`
	TransferCode  string     `json:"transferCode"`
	QRPayload     string     `json:"qrPayload"`
	BankBin       string     `json:"bankBin"`
	BankName      string     `json:"bankName"`
	AccountNumber string     `json:"accountNumber"`
	AccountName   string     `json:"accountName"`
	ExpiresAt     time.Time  `json:"expiresAt"`
	PaidAt        *time.Time `json:"paidAt"`
}

func newQREnv(t *testing.T) *qrEnv {
	t.Helper()
	ring, err := fieldcrypt.ParseKeyring("k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
	if err != nil {
		t.Fatal(err)
	}
	e := &qrEnv{}
	e.orderEnv = newOrderEnv(t, func(d *httpapi.Deps) {
		d.Cash = cash.New(cash.Deps{DB: d.DB, Keys: ring, Queue: queue.NewQueue(), Events: events.NewRegistry()}).Service
		e.svc = d.Cash
	})
	e.readKey, e.variant = e.serviceKey("web.orders.read"), e.product("PQR", "[]").Variants[0].ID
	e.stock(e.variant, 5)
	e.app(func(tx pgx.Tx) error {
		acc, err := e.svc.CreateProviderAccount(t.Context(), tx, e.tenant, cash.ProviderAccountInput{
			Provider: cash.ProviderSePay, BankBin: "970422", BankName: "MB", AccountNumber: "0123456789", AccountName: "HKD ELIMAZ",
			Status: cash.ProviderAccountActive,
		})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = e.svc.PutProviderKeys(t.Context(), tx, acc.ID, acc.Version, cash.ProviderKeys{API: "a", Webhook: "w"})
		return err //nolint:wrapcheck // test
	})
	e.webQR(true)
	return e
}

// webQR bật hay tắt nhận chuyển khoản trên web; link trên đơn luôn bật.
func (e *qrEnv) webQR(on bool) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		_, v, err := cash.GetPaySettings(e.t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = cash.PutPaySettings(e.t.Context(), tx, v, cash.PaySettings{WebCheckoutEnabled: on, OrderLinkEnabled: true, ExpiresMinutes: 45}, uuid.Nil)
		return err //nolint:wrapcheck // test
	})
}

// placeBy gửi đơn w với cách thanh toán method.
func (e *qrEnv) placeBy(key, method string, w webOrder) *httptest.ResponseRecorder {
	e.t.Helper()
	return e.placeRaw(e.key, key, strings.TrimSuffix(w.body(), "}")+fmt.Sprintf(`,"paymentMethod":%q}`, method))
}

// paid đọc khối payment của câu trả lời tạo đơn.
func (e *qrEnv) paid(rec *httptest.ResponseRecorder) (createdBody, paymentBody) {
	e.t.Helper()
	c := created(e.t, rec.Code, rec.Body.Bytes())
	var b struct {
		Payment *paymentBody `json:"payment"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &b); err != nil || b.Payment == nil {
		e.t.Fatalf("câu trả lời không có payment: %s", rec.Body.String())
	}
	return c, *b.Payment
}

func (e *qrEnv) attempts() int {
	return e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM cash.payment_attempts`)
}

// Khách chọn chuyển khoản: đơn new giữ hàng, chờ chuyển khoản, câu trả lời có mã QR; website hỏi lại thấy đúng khối đó và
// không có dữ liệu khách.
func TestWebOrder_BankQR_HoldsOrder(t *testing.T) {
	t.Parallel()
	e := newQREnv(t)
	w := e.order(phone(1), "", quoteLine(e.variant, 2, 350000))
	started := time.Now()
	c, p := e.paid(e.placeBy(w.ref, "bank_qr", w))
	want, err := cash.BuildVietQR("970422", "0123456789", c.GrandTotal, p.TransferCode)
	if err != nil || p.Status != cash.AttemptPending || p.Amount != c.GrandTotal || p.QRPayload != want || p.BankBin != "970422" ||
		p.BankName != "MB" || p.AccountNumber != "0123456789" || p.AccountName != "HKD ELIMAZ" || p.PaidAt != nil {
		t.Errorf("payment %+v (%v)", p, err)
	}
	if left := p.ExpiresAt.Sub(started); left < 44*time.Minute || left > 46*time.Minute {
		t.Errorf("hạn còn %v, muốn 45 phút", left)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM ord.orders o
		JOIN inventory.stock_balances b ON b.variant_id = $2 AND b.held = 2
		WHERE o.id = $1 AND o.status = 'new' AND o.pending_reason = 'awaiting_payment'`, c.OrderID, e.variant); n != 1 {
		t.Error("đơn không chờ chuyển khoản hay không giữ hàng")
	}
	view := e.get(e.readKey, ordersPath+"/"+w.ref)
	var v struct {
		DisplayStatus string `json:"displayStatus"`
		PaymentStatus string `json:"paymentStatus"`
		PrepaidTotal  *int64 `json:"prepaidTotal"`
	}
	if json.Unmarshal(view.Body.Bytes(), &v) != nil || v.DisplayStatus != "new" || v.PaymentStatus != "unpaid" ||
		v.PrepaidTotal == nil || *v.PrepaidTotal != 0 {
		t.Errorf("tra đơn: %s", view.Body.String())
	}
	changes := e.get(e.readKey, ordersPath+"/changes?since=2026-01-01T00:00:00Z").Body.String()
	if !strings.Contains(changes, `"paymentStatus":"unpaid"`) || !strings.Contains(changes, `"prepaidTotal":0`) {
		t.Errorf("luồng thay đổi: %s", changes)
	}
	rec := e.get(e.readKey, ordersPath+"/"+w.ref+"/payment")
	var again paymentBody
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &again) != nil || again.TransferCode != p.TransferCode ||
		again.QRPayload != p.QRPayload || !again.ExpiresAt.Equal(p.ExpiresAt) || again.Status != cash.AttemptPending {
		t.Errorf("hỏi lại lượt: %d %s", rec.Code, rec.Body.String())
	}
	for _, private := range []string{"Mai", w.phone[1:], "Lê Lợi", c.OrderID.String()} {
		if strings.Contains(rec.Body.String(), private) {
			t.Errorf("câu trả lời lộ %q: %s", private, rec.Body.String())
		}
	}
}

// Công tắc tắt: 409, không để lại đơn, giữ hàng, lượt hay câu trả lời lưu; đổi sang cod gửi lại cùng khóa thì qua, không có
// payment.
func TestWebOrder_BankQR_Disabled(t *testing.T) {
	t.Parallel()
	e := newQREnv(t)
	e.webQR(false)
	w := e.order(phone(2), "", quoteLine(e.variant, 1, 350000))
	refused(t, e.placeBy(w.ref, "bank_qr", w), http.StatusConflict, "payment_method_unavailable")
	held := e.staff.CountIn(t, e.tenant, `SELECT coalesce(sum(held), 0) FROM inventory.stock_balances`)
	if e.ordersOf(w.ref) != 0 || held != 0 || e.attempts() != 0 || e.storedKeys(w.ref) != 0 {
		t.Errorf("bị từ chối mà còn %d đơn, giữ %d, %d lượt, %d khóa", e.ordersOf(w.ref), held, e.attempts(), e.storedKeys(w.ref))
	}
	rec := e.placeBy(w.ref, "cod", w)
	created(t, rec.Code, rec.Body.Bytes())
	if strings.Contains(rec.Body.String(), "payment") || e.attempts() != 0 {
		t.Errorf("đơn COD có lượt thanh toán: %s", rec.Body.String())
	}
}

// Số tiền trên QR là tổng CRM tính, không phải số website gửi.
func TestWebOrder_QRUsesServerTotal(t *testing.T) {
	t.Parallel()
	e := newQREnv(t)
	w := e.order(phone(3), "", quoteLine(e.variant, 1, 350000))
	total := w.total
	w.via, w.total, w.fp = "queued", 1000, "sai"
	c, p := e.paid(e.placeBy(w.ref, "bank_qr", w))
	if c.GrandTotal != total || p.Amount != total || !strings.Contains(p.QRPayload, fmt.Sprintf("%d", total)) {
		t.Errorf("tổng %d, QR %d %s; muốn %d", c.GrandTotal, p.Amount, p.QRPayload, total)
	}
}

// Gửi lại cùng khóa, hay khóa khác cùng mã đơn website, kể cả khi shop vừa tắt chuyển khoản: vẫn một đơn, một lượt, cùng mã.
func TestWebOrder_Idempotent_SameAttempt(t *testing.T) {
	t.Parallel()
	e := newQREnv(t)
	w := e.order(phone(4), "", quoteLine(e.variant, 1, 350000))
	c, p := e.paid(e.placeBy(w.ref, "bank_qr", w))
	e.webQR(false)
	for _, key := range []string{w.ref, "khoa-khac-" + w.ref} {
		c2, p2 := e.paid(e.placeBy(key, "bank_qr", w))
		if c2.OrderID != c.OrderID || p2.TransferCode != p.TransferCode || !p2.ExpiresAt.Equal(p.ExpiresAt) {
			t.Errorf("khóa %s: đơn %s, mã %s; muốn %s, %s", key, c2.OrderID, p2.TransferCode, c.OrderID, p.TransferCode)
		}
	}
	if e.ordersOf(w.ref) != 1 || e.attempts() != 1 {
		t.Errorf("%d đơn, %d lượt", e.ordersOf(w.ref), e.attempts())
	}
}

// Khóa của shop khác và đơn không có lượt → 404; khóa thiếu web.orders.read → 403.
func TestGetWebOrderPayment_OtherKey(t *testing.T) {
	t.Parallel()
	e := newQREnv(t)
	w := e.order(phone(5), "", quoteLine(e.variant, 1, 350000))
	e.paid(e.placeBy(w.ref, "bank_qr", w))
	cod := e.order(phone(6), "", quoteLine(e.variant, 1, 350000))
	e.place(cod.ref, cod)
	path := func(ref string) string { return ordersPath + "/" + ref + "/payment" }
	for what, c := range map[string]struct {
		key, ref string
		status   int
	}{
		"shop khác":        {e.foreignReadKey(), w.ref, http.StatusNotFound},
		"đơn COD":          {e.readKey, cod.ref, http.StatusNotFound},
		"đơn không có":     {e.readKey, "WEB-khong-co", http.StatusNotFound},
		"khóa thiếu quyền": {e.key, w.ref, http.StatusForbidden},
	} {
		if rec := e.get(c.key, path(c.ref)); rec.Code != c.status || strings.Contains(rec.Body.String(), "ELZ") {
			t.Errorf("%s: %d %s, muốn %d", what, rec.Code, rec.Body.String(), c.status)
		}
	}
}

// foreignReadKey là khóa web.orders.read của shop B.
func (e *qrEnv) foreignReadKey() (key string) {
	e.t.Helper()
	b := e.staff.Tenant(e.t, "B")
	by := e.staff.User(e.t, b, "chu-b@example.com", "active")
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, b, func(tx pgx.Tx) (err error) {
		_, key, err = identity.CreateServiceKey(e.t.Context(), tx, identity.CreateServiceKeyInput{
			Name: "Website B", Permissions: []identity.Permission{"web.orders.read"}, Actor: identity.AuthUser{TenantID: b, UserID: by},
		})
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return key
}

// link tạo link thanh toán cho đơn của ref như nhân viên bấm; trả token cuối link.
func (e *qrEnv) link(ref string) (token string) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		var id uuid.UUID
		if err := tx.QueryRow(e.t.Context(), `SELECT id FROM ord.orders WHERE external_ref = $1`, ref).Scan(&id); err != nil {
			return err //nolint:wrapcheck // test
		}
		l, err := e.svc.CreateLink(e.t.Context(), tx, e.tenant, id, cash.Actor{Type: cash.ActorSystem})
		_, token, _ = strings.Cut(string(l.URL), "/thanh-toan/")
		return err //nolint:wrapcheck // test
	})
	return token
}

const linksPath = "/api/v1/web/payment-links/"

// Trang của link: mã đơn, mã QR, tài khoản nhận; không tên, SĐT, địa chỉ, món hàng, mã nội bộ.
func TestWebPaymentLink_NoPersonalData(t *testing.T) {
	t.Parallel()
	e := newQREnv(t)
	w := e.order(phone(7), "", quoteLine(e.variant, 2, 350000))
	rec := e.place(w.ref, w)
	c := created(t, rec.Code, rec.Body.Bytes())
	got := e.get(e.readKey, linksPath+e.link(w.ref))
	var b map[string]json.RawMessage
	var p paymentBody
	if got.Code != http.StatusOK || json.Unmarshal(got.Body.Bytes(), &b) != nil || json.Unmarshal(b["payment"], &p) != nil || len(b) != 2 {
		t.Fatalf("mở link: %d %s", got.Code, got.Body.String())
	}
	if string(b["orderCode"]) != fmt.Sprintf("%q", c.Code) || p.Amount != c.GrandTotal || p.Status != cash.AttemptPending ||
		p.AccountNumber != "0123456789" || p.QRPayload == "" {
		t.Errorf("thân: %s", got.Body.String())
	}
	for _, private := range []string{"Mai", w.phone[1:], "Lê Lợi", c.OrderID.String(), e.variant.String(), w.ref, "PQR"} {
		if strings.Contains(got.Body.String(), private) {
			t.Errorf("câu trả lời lộ %q: %s", private, got.Body.String())
		}
	}
}

// Token sai, của shop khác, link đã hủy → cùng một 404; khóa thiếu web.orders.read → 403. Câu trả lời không nhắc lại token.
func TestWebPaymentLink_BadToken(t *testing.T) {
	t.Parallel()
	e := newQREnv(t)
	w, dropped := e.order(phone(8), "", quoteLine(e.variant, 1, 350000)), e.order(phone(9), "", quoteLine(e.variant, 1, 350000))
	e.place(w.ref, w)
	e.place(dropped.ref, dropped)
	token, gone := e.link(w.ref), e.link(dropped.ref)
	e.staff.ExecSQL(t, e.tenant, `UPDATE cash.payment_attempts SET status = 'cancelled', closed_at = now()
		WHERE order_id = (SELECT id FROM ord.orders WHERE external_ref = $1)`, dropped.ref)
	for what, c := range map[string]struct {
		key, token string
		status     int
	}{
		"token sai":        {e.readKey, strings.Repeat("A", 32), http.StatusNotFound},
		"token ngắn":       {e.readKey, "x", http.StatusNotFound},
		"link đã hủy":      {e.readKey, gone, http.StatusNotFound},
		"shop khác":        {e.foreignReadKey(), token, http.StatusNotFound},
		"khóa thiếu quyền": {e.key, token, http.StatusForbidden},
	} {
		if rec := e.get(c.key, linksPath+c.token); rec.Code != c.status || strings.Contains(rec.Body.String(), "ELZ") ||
			len(c.token) == 32 && strings.Contains(rec.Body.String(), c.token) {
			t.Errorf("%s: %d %s, muốn %d", what, rec.Code, rec.Body.String(), c.status)
		}
	}
}

// Đơn đã gửi hãng: trang của link vẫn mở được, nói rõ link đóng vì đơn đã gửi, không có dữ liệu khách.
func TestWebPaymentLink_ClosedByShipment(t *testing.T) {
	t.Parallel()
	e := newQREnv(t)
	w := e.order(phone(10), "", quoteLine(e.variant, 1, 350000))
	rec := e.place(w.ref, w)
	c := created(t, rec.Code, rec.Body.Bytes())
	token := e.link(w.ref)
	var b struct {
		OrderCode    string      `json:"orderCode"`
		ClosedReason *string     `json:"closedReason"`
		Payment      paymentBody `json:"payment"`
	}
	open := e.get(e.readKey, linksPath+token)
	if open.Code != http.StatusOK || json.Unmarshal(open.Body.Bytes(), &b) != nil || b.ClosedReason != nil {
		t.Fatalf("link đang mở: %d %s", open.Code, open.Body.String())
	}
	ship := httpapi.CancelLinkOnShip(e.svc)
	e.app(func(tx pgx.Tx) error { return ship(t.Context(), tx, e.tenant, c.OrderID) })
	got := e.get(e.readKey, linksPath+token)
	if got.Code != http.StatusOK || json.Unmarshal(got.Body.Bytes(), &b) != nil || b.ClosedReason == nil || *b.ClosedReason != "shipped" ||
		b.Payment.Status != cash.AttemptCancelled || b.OrderCode != c.Code {
		t.Fatalf("link của đơn đã gửi: %d %s", got.Code, got.Body.String())
	}
	// Link đã đóng không còn đưa chỗ chuyển tiền: không mã QR, không tài khoản nhận (lúc còn mở thì có).
	var was, now struct {
		Payment paymentBody `json:"payment"`
	}
	if json.Unmarshal(open.Body.Bytes(), &was) != nil || was.Payment.QRPayload == "" || was.Payment.AccountNumber != "0123456789" {
		t.Fatalf("link đang mở phải có mã QR, tài khoản nhận: %s", open.Body.String())
	}
	if err := json.Unmarshal(got.Body.Bytes(), &now); err != nil {
		t.Fatal(err)
	}
	if p := now.Payment; p.QRPayload != "" || p.AccountNumber != "" || p.AccountName != "" || p.BankBin != "" || p.BankName != "" ||
		p.Amount != was.Payment.Amount || p.TransferCode != was.Payment.TransferCode {
		t.Errorf("link đã đóng còn mã QR, tài khoản nhận: %+v", p)
	}
	for _, pay := range []string{"0123456789", "HKD ELIMAZ", was.Payment.QRPayload} {
		if strings.Contains(got.Body.String(), pay) {
			t.Errorf("link đã đóng còn trả %q", pay)
		}
	}
	for _, private := range []string{"Mai", w.phone[1:], "Lê Lợi", c.OrderID.String(), w.ref, "PQR"} {
		if strings.Contains(got.Body.String(), private) {
			t.Errorf("câu trả lời lộ %q: %s", private, got.Body.String())
		}
	}
}

// Đơn đã nhận đủ tiền mặt: link bị hủy nhưng trang vẫn mở được, nói rõ đơn đã đủ tiền, không còn chỗ chuyển tiền.
func TestWebPaymentLink_ClosedByPayment(t *testing.T) {
	t.Parallel()
	e := newQREnv(t)
	w := e.order(phone(11), "", quoteLine(e.variant, 1, 350000))
	rec := e.place(w.ref, w)
	c := created(t, rec.Code, rec.Body.Bytes())
	token := e.link(w.ref)
	e.app(func(tx pgx.Tx) error {
		_, err := e.svc.RecordPayment(t.Context(), tx, e.tenant, cash.PaymentInput{
			OrderID: c.OrderID, Method: cash.MethodCash, Amount: c.GrandTotal,
		}, cash.Actor{Type: cash.ActorSystem})
		return err //nolint:wrapcheck // test
	})
	got := e.get(e.readKey, linksPath+token)
	var b struct {
		ClosedReason string      `json:"closedReason"`
		Payment      paymentBody `json:"payment"`
	}
	if got.Code != http.StatusOK || json.Unmarshal(got.Body.Bytes(), &b) != nil || b.ClosedReason != cash.ClosePaid ||
		b.Payment.Status != cash.AttemptCancelled || b.Payment.QRPayload != "" || b.Payment.AccountNumber != "" {
		t.Errorf("link của đơn đã đủ tiền: %d %s", got.Code, got.Body.String())
	}
}
