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

// webQR bật hay tắt nhận chuyển khoản trên web.
func (e *qrEnv) webQR(on bool) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		_, v, err := cash.GetPaySettings(e.t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = cash.PutPaySettings(e.t.Context(), tx, v, cash.PaySettings{WebCheckoutEnabled: on, ExpiresMinutes: 45}, uuid.Nil)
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
