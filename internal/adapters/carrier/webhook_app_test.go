package carrier_test

import (
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/shiptest"
)

// otherTenant dựng tenant name (shop, tài khoản hãng giả có tuyến riêng) và trả bản sao của e nhìn vào tenant đó: dùng
// chung database, ingest, worker, chỉ số với e.
func (e *hookEnv) otherTenant(name string) *hookEnv {
	e.t.Helper()
	b := *e
	b.tenant = e.staff.Tenant(e.t, name)
	b.user = e.staff.User(e.t, b.tenant, "kho@"+name+".test", "active")
	testkit.InTenant(e.t, e.staff.Owner, b.tenant, func(tx pgx.Tx) (err error) {
		b.shop = shiptest.NewShop(e.t, tx, b.tenant)
		b.rk, err = fulfillment.EnsureAccountRoute(e.t.Context(), tx, b.shop.Account)
		return err //nolint:wrapcheck // test
	})
	return &b
}

// Task 619: hãng khai webhook theo ứng dụng, worker chỉ tài khoản nhận là tài khoản của tenant A. Chữ ký sai ở
// /hooks/fake → 401, 0 bản nhận. Gói đúng chữ ký ở /hooks/fake (không khóa tuyến) → 200, bản nhận không route_key, một
// việc vào của tenant A, một lệnh tra cho V-A, trạng thái không đổi (B10). Mã vận đơn của tenant B (B cũng có tài khoản
// hãng giả cùng loại) → tenant B không có việc vào, không lệnh tra; tenant A ghi "ngoài hệ thống", việc xong, không
// lỗi. Cùng sự kiện gửi lại qua /hooks/fake/<khóa A> → chống trùng, vẫn một lệnh tra. Đường có khóa tuyến của B vẫn
// chạy như cũ.
func TestWebhookApp_RoutesToConfiguredAccount(t *testing.T) {
	e := newHookEnvWith(t, hookOpts{app: true})
	b := e.otherTenant("B")
	va := e.shipment("FK0001")
	vb := b.shipment("FK0009")
	before := e.status(va.ID)

	e.rejectsBadSignature("")
	if s := e.post("", hookSecret, event("e1", "FK0001", "delivered", 1)); s != http.StatusOK {
		t.Fatalf("POST /hooks/fake = %d", s)
	}
	if n := e.staff.Count(t, "SELECT count(*) FROM platform.webhook_deliveries WHERE source = 'fake' AND route_key IS NULL"); n != 1 {
		t.Fatalf("bản nhận không route_key = %d, muốn 1", n)
	}
	e.drain()
	if n := e.countIn("SELECT count(*) FROM platform.jobs WHERE kind = 'inbound.fake' AND status = 'done' AND tenant_id = $1", e.tenant); n != 1 {
		t.Fatalf("việc vào done của tenant A = %d, muốn 1", n)
	}
	if n := e.sigRefresh(va.ID); n != 1 {
		t.Fatalf("lệnh tra V-A = %d, muốn 1", n)
	}
	if got := e.status(va.ID); got != before {
		t.Fatalf("V-A = %s sau tín hiệu delivered, muốn giữ %s", got, before)
	}

	if s := e.post("", hookSecret, event("e-b", "FK0009", "delivered", 2)); s != http.StatusOK {
		t.Fatalf("POST mã của B = %d", s)
	}
	e.drain()
	if n := b.countIn("SELECT count(*) FROM platform.jobs WHERE kind = 'inbound.fake' AND tenant_id = $1", b.tenant); n != 0 {
		t.Fatalf("việc vào của tenant B = %d, muốn 0", n)
	}
	if n := b.sigRefresh(vb.ID); n != 0 {
		t.Fatalf("lệnh tra V-B = %d qua webhook chung của A, muốn 0", n)
	}
	if n := e.metric("carrier_event_unmatched"); n != 1 {
		t.Fatalf("carrier_event_unmatched = %d, muốn 1", n)
	}
	if n := e.staff.Count(t, "SELECT count(*) FROM platform.jobs WHERE status = 'dead'"); n != 0 {
		t.Fatalf("việc dead = %d, muốn 0", n)
	}

	if s := e.post("/"+e.rk, hookSecret, event("e1", "FK0001", "delivered", 3)); s != http.StatusOK {
		t.Fatalf("POST /hooks/fake/<khóa A> = %d", s)
	}
	if s := e.post("/"+b.rk, hookSecret, event("e-b", "FK0009", "delivered", 4)); s != http.StatusOK {
		t.Fatalf("POST /hooks/fake/<khóa B> = %d", s)
	}
	e.drain()
	if n := e.sigRefresh(va.ID); n != 1 {
		t.Fatalf("lệnh tra V-A = %d sau gửi lại qua đường có khóa, muốn vẫn 1", n)
	}
	if n := b.sigRefresh(vb.ID); n != 1 {
		t.Fatalf("lệnh tra V-B qua đường có khóa của B = %d, muốn 1", n)
	}
}

// Task 619, QĐ-619-2: hãng khai webhook theo ứng dụng nhưng worker chưa đặt CARRIER_<KEY>_APP_ROUTE_KEY → ingest vẫn
// 200 và lưu, việc tách dead (có cảnh báo; gói mới đi bình thường sau khi đặt biến), không việc vào nào.
func TestWebhookApp_RouteUnset(t *testing.T) {
	e := newHookEnvWith(t, hookOpts{app: true, appRoute: func(string) string { return "" }})
	e.shipment("FK0001")
	if s := e.post("", hookSecret, event("e1", "FK0001", "delivered", 0)); s != http.StatusOK {
		t.Fatalf("POST /hooks/fake = %d", s)
	}
	e.drain()
	if n := e.staff.Count(t, "SELECT count(*) FROM platform.jobs WHERE kind = 'webhook.split' AND status = 'dead'"); n != 1 {
		t.Fatalf("việc tách dead = %d, muốn 1", n)
	}
	if n := e.countIn("SELECT count(*) FROM platform.jobs WHERE kind = 'inbound.fake'"); n != 0 {
		t.Fatalf("việc vào = %d, muốn 0", n)
	}
}
