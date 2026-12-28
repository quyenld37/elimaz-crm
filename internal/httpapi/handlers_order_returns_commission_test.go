package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// Đơn đã chi hoa hồng (CTV-9): chỉ Chủ shop lập được phiếu làm shop hoàn tiền; người khác 409 kèm số tiền.

const (
	returnOwner    = "chu-tra@elimaz.test"
	returnDirector = "giam-doc-tra@elimaz.test"
	paidAmount     = 500000
)

// newPaidReturnEnv thêm Chủ shop và Giám đốc theo nhóm thật (chủ nhận ra bằng nhóm, không bằng quyền).
func newPaidReturnEnv(t *testing.T) *orderAPIEnv {
	t.Helper()
	e := newReturnAPIEnv(t)
	e.addOwnerAndDirector()
	return e
}

// addOwnerAndDirector: Giám đốc giữ nhóm director, thêm order.return (mặc định nhóm không có) để tới được luật hoa hồng.
func (e *orderAPIEnv) addOwnerAndDirector() {
	e.t.Helper()
	tenant := e.shop.Tenant
	e.staff.Exec(e.t, tenant, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(e.t.Context(), tx, tenant) })
	assignRole(e.t, e.staff, tenant, e.staff.User(e.t, tenant, returnOwner, "active"), "owner")
	director := e.staff.User(e.t, tenant, returnDirector, "active")
	assignRole(e.t, e.staff, tenant, director, "director")
	e.staff.Grant(e.t, tenant, director, []string{"order.return"}, "all", "")
}

// commissionOn gắn cho đơn id một hoa hồng amount ở trạng thái status (chủ bảng; đường thật: internal/modules/affiliate).
func (e *orderAPIEnv) commissionOn(id any, status string, amount int64) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.shop.Tenant, `WITH a AS (
			INSERT INTO affiliate.affiliates (tenant_id, full_name, phone, applied_via)
			SELECT tenant_id, 'CTV thử', '+84' || left(translate(id::text, 'abcdef-', '012345'), 30), 'staff' FROM ord.orders WHERE id = $1
			RETURNING id, tenant_id),
		r AS (
			INSERT INTO affiliate.commission_rules (tenant_id, rule_key, rule_version, name, scope, rate_bp, created_by, created_at)
			SELECT tenant_id, gen_random_uuid(), 1, 'Mặc định', 'default', 300, gen_random_uuid(), now() FROM a RETURNING id),
		t AS (
			INSERT INTO affiliate.affiliate_attributions (tenant_id, seller_id, order_id, affiliate_id, source_type, model, window_days,
				attributed_at, rule_at, updated_at)
			SELECT o.tenant_id, o.seller_id, o.id, a.id, 'staff', 'last_click', 7, now(), now(), now()
			FROM a, ord.orders AS o WHERE o.id = $1 RETURNING id, affiliate_id)
		INSERT INTO affiliate.commissions (tenant_id, seller_id, order_id, order_item_id, affiliate_id, attribution_id, rule_id, quantity,
			eligible_amount, rate_bp, amount, accrual_seq, status, created_at, updated_at)
		SELECT i.tenant_id, i.seller_id, i.order_id, i.id, t.affiliate_id, t.id, r.id, i.quantity, i.net_amount, 300, $3::bigint, 1, $2::text,
			now(), now()
		FROM t, r, ord.order_items AS i WHERE i.order_id = $1`, id, status, amount)
}

// paidOrder là đơn đã giao 250.000 đã chi hoa hồng paidAmount.
func (e *orderAPIEnv) paidOrder(key string, v uuid.UUID) map[string]any {
	e.t.Helper()
	o := e.deliveredAPIOrder(key, v)
	e.commissionOn(o["id"], "paid", paidAmount)
	return o
}

func (e *orderAPIEnv) returnAll(email, key string, o map[string]any) (code int, body map[string]any) {
	e.t.Helper()
	rec := e.returnPost(email, key, fmt.Sprintf("/api/v1/orders/%s/returns", o["id"]),
		fmt.Sprintf(`{"kind":"customer_return","lines":[{"orderItemId":"%s","qty":1}]}`, firstItem(o)))
	return rec.Code, decodeJSON(e.t, rec)
}

func (e *orderAPIEnv) exchangeFor(email, key string, o map[string]any, v uuid.UUID) (code int, body map[string]any) {
	e.t.Helper()
	rec := e.returnPost(email, key, fmt.Sprintf("/api/v1/orders/%s/returns", o["id"]), fmt.Sprintf(
		`{"kind":"exchange","lines":[{"orderItemId":"%s","qty":1}],"replacement":{"items":[%s]}}`, firstItem(o), m2Line(v, 1, 0)))
	return rec.Code, decodeJSON(e.t, rec)
}

// wantPaidRefusal đòi 409 kèm số tiền, và không để lại phiếu, đơn nào của đơn o.
func (e *orderAPIEnv) wantPaidRefusal(label string, o map[string]any, code int, body map[string]any) {
	e.t.Helper()
	if code != http.StatusConflict || body["error"] != "affiliate_commission_paid" || body["paidCommissionAmount"] != float64(paidAmount) {
		e.t.Fatalf("%s: %d %v", label, code, body)
	}
	if n := e.count(`SELECT count(*) FROM ord.returns WHERE order_id = $1`, o["id"]); n != 0 {
		e.t.Fatalf("%s: còn lại %d phiếu", label, n)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE order_type IN ('exchange', 'customer_return')`); n != 0 {
		e.t.Fatalf("%s: còn lại %d đơn thay thế hay đơn trả", label, n)
	}
}

func TestCreateReturn_CommissionPaid(t *testing.T) {
	t.Parallel()
	e := newPaidReturnEnv(t)
	v := e.variant(e.shop.Seller, 250000, 10)
	o := e.paidOrder("d1", v)
	for i, email := range []string{returnSale, returnDirector} {
		code, body := e.returnAll(email, fmt.Sprintf("r-chan-%d", i), o)
		e.wantPaidRefusal(email, o, code, body)
	}
	if code, body := e.returnAll(returnOwner, "r1", o); code != http.StatusCreated {
		t.Fatalf("chủ shop: %d %v", code, body)
	}

	unpaid := e.deliveredAPIOrder("d2", v)
	e.commissionOn(unpaid["id"], "approved", paidAmount)
	if code, body := e.returnAll(returnSale, "r2", unpaid); code != http.StatusCreated {
		t.Fatalf("hoa hồng chưa chi: %d %v", code, body)
	}
}

// Đổi sang món rẻ hơn: shop phải trả lại tiền chênh nên bị chặn như phiếu trả; chủ shop làm được.
func TestCreateReturn_ExchangeRefundsDifference(t *testing.T) {
	t.Parallel()
	e := newPaidReturnEnv(t)
	o := e.paidOrder("d1", e.variant(e.shop.Seller, 250000, 10))
	cheaper := e.variant(e.shop.Seller, 180000, 10)
	code, body := e.exchangeFor(returnSale, "x1", o, cheaper)
	e.wantPaidRefusal("bán hàng", o, code, body)
	if n := e.count(`SELECT held FROM inventory.stock_balances WHERE variant_id = $1`, cheaper); n != 0 {
		t.Fatalf("còn giữ %d chiếc sau khi bị chặn", n)
	}
	if code, body := e.exchangeFor(returnOwner, "x2", o, cheaper); code != http.StatusCreated {
		t.Fatalf("chủ shop: %d %v", code, body)
	}
}

// Đổi ngang, hay đổi sang món đắt hơn khách bù thêm: không chặn.
func TestCreateReturn_EvenExchange(t *testing.T) {
	t.Parallel()
	e := newPaidReturnEnv(t)
	v := e.variant(e.shop.Seller, 250000, 10)
	for i, price := range []int64{250000, 300000} {
		o := e.paidOrder(fmt.Sprintf("d%d", i), v)
		if code, body := e.exchangeFor(returnSale, fmt.Sprintf("x%d", i), o, e.variant(e.shop.Seller, price, 10)); code != http.StatusCreated {
			t.Fatalf("đổi sang món %d: %d %v", price, code, body)
		}
	}
}

// Gửi đơn thay thế "không cấn trừ" làm toàn bộ tiền món trả thành khoản phải hoàn (lựa chọn nằm ở bước gửi hãng, không ở
// phiếu đổi): đơn gốc đã chi hoa hồng thì chỉ Chủ shop chọn được. Đơn đã cấn trừ thì ô này không có tác dụng, không chặn.
func TestCreateReturn_ExchangeWithoutOffset(t *testing.T) {
	t.Parallel()
	setup := func(t *testing.T, status string) (e *shipAPIEnv, repl, returnID string, send func(email, key string) (int, map[string]any)) {
		t.Helper()
		e = newShipAPIEnv(t)
		e.addOwnerAndDirector()
		orig := e.confirmedOrder("o1")
		repl = e.confirmedOrder("o2")
		returnID = e.exchangeOrder(orig, repl, 100000)
		e.commissionOn(orig, status, paidAmount)
		return e, repl, returnID, func(email, key string) (int, map[string]any) {
			t.Helper()
			rec := serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/orders/"+repl+"/shipments", email, key,
				fmt.Sprintf(`{"carrierAccountId":"%s","skipExchangeCredit":true}`, e.accounts[0]))
			return rec.Code, decodeJSON(t, rec)
		}
	}
	t.Run("đã chi", func(t *testing.T) {
		t.Parallel()
		e, repl, _, send := setup(t, "paid")
		for i, email := range []string{shipAll, returnDirector} {
			code, b := send(email, fmt.Sprintf("s-chan-%d", i))
			if code != http.StatusConflict || b["error"] != "affiliate_commission_paid" || b["paidCommissionAmount"] != float64(paidAmount) {
				t.Fatalf("%s: %d %v", email, code, b)
			}
		}
		for _, q := range []string{
			"SELECT count(*) FROM fulfillment.shipments", "SELECT count(*) FROM cash.exchange_credit_skips",
			"SELECT count(*) FROM platform.jobs WHERE kind LIKE '%create_shipment%'",
		} {
			if n := e.count(q); n != 0 {
				t.Fatalf("còn lại sau khi bị chặn: %d (%s)", n, q)
			}
		}
		if code, b := send(returnOwner, "s-chu"); code != http.StatusAccepted {
			t.Fatalf("chủ shop: %d %v", code, b)
		}
		if n := e.count("SELECT count(*) FROM cash.exchange_credit_skips WHERE order_id = $1", repl); n != 1 {
			t.Fatalf("dấu không cấn trừ của chủ shop: %d, muốn 1", n)
		}
	})
	t.Run("chưa chi", func(t *testing.T) {
		t.Parallel()
		_, _, _, send := setup(t, "approved")
		if code, b := send(shipAll, "s1"); code != http.StatusAccepted {
			t.Fatalf("nhân viên: %d %v", code, b)
		}
	})
	t.Run("đã chi, đã cấn trừ", func(t *testing.T) {
		t.Parallel()
		e, repl, returnID, send := setup(t, "paid")
		e.staff.ExecSQL(t, e.shop.Tenant, `INSERT INTO cash.payments (tenant_id, order_id, method, amount, reference, received_at, actor_id)
			SELECT tenant_id, id, 'exchange_credit', 100000, 'exchange:' || $2::text, now(), '00000000-0000-0000-0000-000000000000'
			FROM ord.orders WHERE id = $1`, repl, returnID)
		if code, b := send(shipAll, "s1"); code != http.StatusAccepted {
			t.Fatalf("nhân viên: %d %v", code, b)
		}
	})
}
