package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
)

// Khoản phải hoàn của phiếu đổi khi đơn đã chi hoa hồng (CTV-9): đổi ngang lập được, nhưng tới lúc shop thật sự phải trả
// tiền (kho nhận, hay hủy, xóa, sửa giảm đơn thay thế sau khi nhận) thì chỉ Chủ shop làm được.

// exchangeStaff có đủ quyền đơn và kho nhưng không thuộc nhóm Chủ.
const exchangeStaff = "nhan-vien-doi@elimaz.test"

type exchangeEnv struct {
	*orderAPIEnv
	item        uuid.UUID
	orig, ret   map[string]any
	replacement string
}

// newEvenExchange: đơn 250.000 đã giao có hoa hồng ở status, nhân viên đổi ngang sang một món 250.000.
func newEvenExchange(t *testing.T, status string) *exchangeEnv {
	t.Helper()
	e := &exchangeEnv{orderAPIEnv: newPaidReturnEnv(t)}
	e.staff.Grant(t, e.shop.Tenant, e.staff.User(t, e.shop.Tenant, exchangeStaff, "active"), []string{
		"order.read", "order.create", "order.update", "order.cancel", "order.delete", "order.return", "order.return.receive",
	}, "all", "")
	e.item = e.variant(e.shop.Seller, 250000, 10)
	e.orig = e.deliveredAPIOrder("d1", e.item)
	e.commissionOn(e.orig["id"], status, paidAmount)
	code, r := e.exchangeFor(exchangeStaff, "x1", e.orig, e.variant(e.shop.Seller, 250000, 10))
	if code != http.StatusCreated {
		t.Fatalf("đổi ngang: %d %v", code, r)
	}
	e.ret, e.replacement = r, fmt.Sprint(r["replacementOrderId"])
	return e
}

func (e *exchangeEnv) receive(email, key string) *httptest.ResponseRecorder {
	e.t.Helper()
	return e.returnPost(email, key, fmt.Sprintf("/api/v1/returns/%s/receive", e.ret["id"]),
		fmt.Sprintf(`{"version":%v,"lines":[{"orderItemId":"%s","condition":"sellable"}]}`, e.ret["version"], firstItem(e.orig)))
}

func (e *exchangeEnv) replacementOrder() map[string]any {
	e.t.Helper()
	return decodeJSON(e.t, serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/orders/"+e.replacement, orderViewer, "", ""))
}

func (e *exchangeEnv) cancelReplacement(email, key string) *httptest.ResponseRecorder {
	e.t.Helper()
	return e.returnPost(email, key, "/api/v1/orders/"+e.replacement+"/cancel",
		fmt.Sprintf(`{"version":%v,"reason":"other"}`, e.replacementOrder()["version"]))
}

// cheaper đổi đơn thay thế sang món 180.000.
func (e *exchangeEnv) cheaper(email, key string) *httptest.ResponseRecorder {
	e.t.Helper()
	return e.patchOrder(email, key, e.replacement, fmt.Sprintf(`{"version":%v,"lines":[{"variantId":"%s","qty":1}]}`,
		e.replacementOrder()["version"], e.variant(e.shop.Seller, 180000, 10)))
}

// credited ghi phiếu cấn trừ đủ 250.000 như consumer cash_refunds.
func (e *exchangeEnv) credited() {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.shop.Tenant, `INSERT INTO cash.payments (tenant_id, order_id, method, amount, reference, received_at, actor_id)
		SELECT tenant_id, id, 'exchange_credit', 250000, 'exchange:' || $2::text, now(), '00000000-0000-0000-0000-000000000000'
		FROM ord.orders WHERE id = $1`, e.replacement, e.ret["id"])
}

func (e *exchangeEnv) want(label string, rec *httptest.ResponseRecorder, code int) {
	e.t.Helper()
	if rec.Code != code {
		e.t.Fatalf("%s: %d %s, muốn %d", label, rec.Code, rec.Body.String(), code)
	}
}

func (e *exchangeEnv) wantPaid(label string, rec *httptest.ResponseRecorder) {
	e.t.Helper()
	e.want(label, rec, http.StatusConflict)
	if b := decodeJSON(e.t, rec); b["error"] != "affiliate_commission_paid" || b["paidCommissionAmount"] != float64(paidAmount) {
		e.t.Fatalf("%s: %v", label, b)
	}
}

// wantBlockedReceive: nhân viên nhận phiếu bị chặn và lùi hết (phiếu còn requested, tồn không đổi); chủ shop nhận được.
func (e *exchangeEnv) wantBlockedReceive() {
	e.t.Helper()
	stock := func() int {
		return e.count(`SELECT on_hand FROM inventory.stock_balances WHERE variant_id = $1`, e.item)
	}
	before := stock()
	e.wantPaid("nhân viên nhận", e.receive(exchangeStaff, "n1"))
	if n := e.count(`SELECT count(*) FROM ord.returns WHERE id = $1 AND status = 'requested'`, e.ret["id"]); n != 1 || stock() != before {
		e.t.Fatalf("còn dấu vết lần nhận bị chặn: phiếu requested %d, tồn %d → %d", n, before, stock())
	}
	e.want("chủ shop nhận", e.receive(returnOwner, "n2"), http.StatusOK)
}

// paidExchange chạy check trên đơn đổi ngang của đơn đã chi hoa hồng, trước và sau khi consumer cấn trừ.
func paidExchange(t *testing.T, check func(t *testing.T, e *exchangeEnv, credited bool)) {
	t.Helper()
	for _, credited := range []bool{false, true} {
		t.Run(fmt.Sprintf("đã cấn trừ %v", credited), func(t *testing.T) {
			t.Parallel()
			e := newEvenExchange(t, "paid")
			if credited {
				e.credited()
			}
			check(t, e, credited)
		})
	}
}

func TestExchange_CancelReplacementAfterPaid(t *testing.T) {
	t.Parallel()
	e := newEvenExchange(t, "paid")
	e.want("hủy đơn thay thế khi chưa nhận hàng", e.cancelReplacement(exchangeStaff, "h1"), http.StatusOK)
	e.wantBlockedReceive()
}

func TestExchange_CheaperReplacementAfterPaid(t *testing.T) {
	t.Parallel()
	paidExchange(t, func(t *testing.T, e *exchangeEnv, _ bool) {
		t.Helper()
		e.want("sửa rẻ đi khi chưa nhận hàng", e.cheaper(exchangeStaff, "s1"), http.StatusOK)
		e.wantBlockedReceive()
	})
}

// Sau khi kho nhận: hủy, xóa, sửa rẻ đi đều làm phát sinh khoản phải hoàn. Vẫn chặn khi sổ đã thu hồi hoa hồng của đơn gốc
// theo lần nhận (hoa hồng đó đáng lẽ chuyển sang đơn thay thế).
func TestExchange_CancelAfterReceive(t *testing.T) {
	t.Parallel()
	paidExchange(t, func(t *testing.T, e *exchangeEnv, credited bool) {
		t.Helper()
		e.want("nhân viên nhận", e.receive(exchangeStaff, "n1"), http.StatusOK)
		if credited {
			e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE affiliate.commissions SET reversed_amount = amount, returned_qty = quantity
					WHERE order_id = $1`, e.orig["id"])
		}
		e.wantPaid("hủy", e.cancelReplacement(exchangeStaff, "h1"))
		e.wantPaid("sửa rẻ đi", e.cheaper(exchangeStaff, "s1"))
		e.wantPaid("xóa", e.returnPost(exchangeStaff, "d1", "/api/v1/orders/"+e.replacement+"/delete",
			fmt.Sprintf(`{"version":%v}`, e.replacementOrder()["version"])))
		if o := e.replacementOrder(); o["status"] != "confirmed" || o["grandTotal"] != float64(250000) {
			t.Fatalf("đơn thay thế đổi sau khi bị chặn: %v %v", o["status"], o["grandTotal"])
		}
		e.want("sửa không đổi tiền", e.patchOrder(exchangeStaff, "s2", e.replacement,
			fmt.Sprintf(`{"version":%v,"carrierNote":"gọi trước"}`, e.replacementOrder()["version"])), http.StatusOK)
		e.want("chủ shop hủy", e.cancelReplacement(returnOwner, "h2"), http.StatusOK)
	})
}

// Đổi ngang bình thường, phiếu khách trả chủ shop đã lập, đơn chưa chi hoa hồng: nhân viên làm được như cũ.
func TestExchange_EvenReceiveByStaff(t *testing.T) {
	t.Parallel()
	t.Run("đổi ngang", func(t *testing.T) {
		t.Parallel()
		e := newEvenExchange(t, "paid")
		e.want("nhân viên nhận", e.receive(exchangeStaff, "n1"), http.StatusOK)
	})
	t.Run("chưa chi hoa hồng", func(t *testing.T) {
		t.Parallel()
		e := newEvenExchange(t, "approved")
		e.want("nhận", e.receive(exchangeStaff, "n1"), http.StatusOK)
		e.want("hủy", e.cancelReplacement(exchangeStaff, "h1"), http.StatusOK)
	})
	t.Run("phiếu khách trả của chủ shop", func(t *testing.T) {
		t.Parallel()
		e := newPaidReturnEnv(t)
		o := e.paidOrder("d1", e.variant(e.shop.Seller, 250000, 10))
		code, r := e.returnAll(returnOwner, "r1", o)
		if code != http.StatusCreated {
			t.Fatalf("lập phiếu: %d %v", code, r)
		}
		if rec := e.returnPost(returnWarehouse, "n1", fmt.Sprintf("/api/v1/returns/%s/receive", r["id"]),
			fmt.Sprintf(`{"version":%v,"lines":[{"orderItemId":"%s","condition":"sellable"}]}`, r["version"], firstItem(o))); rec.Code != http.StatusOK {
			t.Fatalf("kho nhận: %d %s", rec.Code, rec.Body.String())
		}
	})
}

// Đổi rồi trả món mới: đơn thay thế chưa có hoa hồng đã chi, nhưng đơn gốc thì có.
func TestExchange_ReturnReplacementOfPaidOrder(t *testing.T) {
	t.Parallel()
	e := newEvenExchange(t, "paid")
	e.want("nhân viên nhận", e.receive(exchangeStaff, "n1"), http.StatusOK)
	e.deliver(uuid.MustParse(e.replacement))
	repl := e.replacementOrder()
	code, b := e.returnAll(exchangeStaff, "r1", repl)
	if code != http.StatusConflict || b["error"] != "affiliate_commission_paid" || b["paidCommissionAmount"] != float64(paidAmount) {
		t.Fatalf("nhân viên lập phiếu trả món mới: %d %v", code, b)
	}
	if code, b := e.returnAll(returnOwner, "r2", repl); code != http.StatusCreated {
		t.Fatalf("chủ shop: %d %v", code, b)
	}
}
