package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// payKeys là khóa mã hóa trường của máy chủ thử có module tiền.
func payKeys(t *testing.T) *fieldcrypt.Keyring {
	t.Helper()
	ring, err := fieldcrypt.ParseKeyring("k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
	if err != nil {
		t.Fatal(err)
	}
	return ring
}

// bankOn thêm tài khoản nhận tiền dùng được, bật nhận chuyển khoản trên web và link trên đơn (hạn 30 phút); trả module tiền.
func (e *orderAPIEnv) bankOn() *cash.Service {
	e.t.Helper()
	svc := cash.New(cash.Deps{Keys: payKeys(e.t), Queue: queue.NewQueue(), Events: events.NewRegistry()}).Service
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		ctx := e.t.Context()
		acc, err := svc.CreateProviderAccount(ctx, tx, e.shop.Tenant, cash.ProviderAccountInput{
			Provider: cash.ProviderSePay, BankBin: "970422", BankName: "MB", AccountNumber: payAccountNo, AccountName: "HKD ELIMAZ",
			Status: cash.ProviderAccountActive,
		})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err := svc.PutProviderKeys(ctx, tx, acc.ID, acc.Version, cash.ProviderKeys{API: "a", Webhook: "w"}); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = cash.PutPaySettings(ctx, tx, 0, cash.PaySettings{WebCheckoutEnabled: true, OrderLinkEnabled: true, ExpiresMinutes: 30}, uuid.Nil)
		return err //nolint:wrapcheck // test
	})
	return svc
}

// attemptOn đưa đơn o về new, chờ chuyển khoản, mở lượt web_checkout như lúc website tạo đơn; trả thân getOrder.
func (e *orderAPIEnv) attemptOn(o map[string]any) map[string]any {
	e.t.Helper()
	svc := e.bankOn()
	id := uuid.MustParse(fmt.Sprint(o["id"]))
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		ctx := e.t.Context()
		if _, err := tx.Exec(ctx, `UPDATE ord.orders SET status = 'new', pending_reason = $2, confirmed_at = NULL, confirmed_by = NULL
			WHERE id = $1`, id, order.PendingAwaitingPayment); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := svc.OpenAttempt(ctx, tx, e.shop.Tenant, cash.OpenAttemptInput{OrderID: id, Origin: cash.AttemptWebCheckout},
			cash.Actor{Type: cash.ActorSystem})
		return err //nolint:wrapcheck // test
	})
	return e.orderBody(o["id"])
}

func (e *orderAPIEnv) orderBody(id any) map[string]any {
	e.t.Helper()
	return decodeJSON(e.t, serveAs(e.srv, e.keys, http.MethodGet, fmt.Sprintf("/api/v1/orders/%v", id), orderViewer, "", ""))
}

// wantAttempt đòi lượt trong thân đơn o đúng số tiền, tình trạng; trả lượt.
func wantAttempt(t *testing.T, what string, o map[string]any, amount float64, status string) map[string]any {
	t.Helper()
	a, _ := o["paymentAttempt"].(map[string]any)
	if a["amount"] != amount || a["status"] != status {
		t.Fatalf("%s: lượt %v, muốn %v %s", what, o["paymentAttempt"], amount, status)
	}
	return a
}

// getOrder có lượt mới nhất, listOrders có hạn khi đang chờ. Sửa đơn đổi số còn phải thu (dòng hàng và tiền trong một lần lưu)
// → đúng một lượt mới, giữ hạn, thân trả về đã là lượt mới; sửa không đổi tiền → giữ lượt; trả đủ → hết chờ, version trong
// thân sửa tiếp được.
func TestUpdateOrder_ReissuesAttempt(t *testing.T) {
	t.Parallel()
	e := newPrepaidEnv(t)
	v := e.variant(e.shop.Seller, 250000, 5)
	plain := e.mustCreate("p0", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	if _, ok := e.orderBody(plain["id"])["paymentAttempt"]; ok {
		t.Error("đơn không có lượt mà getOrder trả paymentAttempt")
	}
	o := e.attemptOn(e.mustCreate("p1", m2Body("confirmed", fullAddr, 0, m2Line(v, 2, 0))))
	id, item := o["id"], firstItemID(t, o)
	first := wantAttempt(t, "getOrder", o, 500000, cash.AttemptPending)
	list := decodeJSON(t, serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/orders", orderViewer, "", ""))
	deadlines := map[any]any{}
	for _, it := range list["items"].([]any) { //nolint:forcetypeassert // test
		row := it.(map[string]any) //nolint:forcetypeassert // test
		deadlines[row["id"]] = row["paymentExpiresAt"]
	}
	if deadlines[id] != first["expiresAt"] || deadlines[plain["id"]] != nil {
		t.Errorf("hạn trong danh sách: %v, muốn %v", deadlines, first["expiresAt"])
	}
	edit := func(key, rest string) {
		t.Helper()
		rec := e.patchOrder(confirmSale, key, id, fmt.Sprintf(`{"version":%v,%s}`, o["version"], rest))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", key, rec.Code, rec.Body.String())
		}
		o = decodeJSON(t, rec)
	}
	edit("k1", `"carrierNote":"gọi trước"`)
	if a := wantAttempt(t, "sửa ghi chú", o, 500000, cash.AttemptPending); a["id"] != first["id"] {
		t.Error("sửa ghi chú mà cấp mã mới")
	}
	edit("k2", fmt.Sprintf(`"lines":[{"itemId":"%v","variantId":"%s","qty":3}],"prepaid":{"deposit":50000,"bankTransfer":0}`, item, v))
	a := wantAttempt(t, "đổi hàng và tiền", o, 700000, cash.AttemptPending)
	if a["transferCode"] == first["transferCode"] || a["expiresAt"] != first["expiresAt"] || o["pendingReason"] != "awaiting_payment" {
		t.Errorf("lượt mới %v, đơn chờ %v", a, o["pendingReason"])
	}
	if n := e.count(`SELECT count(*) FROM cash.payment_attempts WHERE order_id = $1`, id); n != 2 {
		t.Errorf("%d lượt sau một lần sửa, muốn 2", n)
	}
	edit("k3", `"prepaid":{"deposit":750000,"bankTransfer":0}`)
	wantAttempt(t, "trả đủ", o, 700000, cash.AttemptCancelled)
	if o["pendingReason"] != nil {
		t.Errorf("trả đủ mà đơn còn chờ %v", o["pendingReason"])
	}
	edit("k4", `"carrierNote":"version vẫn khớp"`)
}
