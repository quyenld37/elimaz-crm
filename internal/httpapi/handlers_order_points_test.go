package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/promotion"
)

// redeemCustomer bật chương trình tích điểm (cài đặt mẫu) và tạo một khách có have điểm; trả mã khách.
func (e *orderAPIEnv) redeemCustomer(have int) string {
	e.t.Helper()
	giver := e.staff.User(e.t, e.shop.Tenant, "tang-diem-don@elimaz.test", "active")
	var id string
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		if err := promotion.PutLoyaltySettings(e.t.Context(), tx, 0, promotion.LoyaltySettings{
			Enabled: true, EarnUnit: 10000, RedeemValue: 100, MinRedeem: 100, MaxRedeemPct: 20,
		}); err != nil {
			return err //nolint:wrapcheck // test
		}
		c, err := customer.Create(e.t.Context(), tx, "Chị Lan")
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		id = c.String()
		_, err = promotion.AdjustPoints(e.t.Context(), tx, promotion.AdjustInput{
			CustomerID: c, Points: have, Reason: "khách quen", ActorID: giver,
		})
		return err //nolint:wrapcheck // test
	})
	return id
}

// Tiêu điểm qua API (TD-5): xem trước, tạo, bốn mã từ chối kèm số, sửa, đọc lại; audit có số điểm.
func TestOrderAPI_Points(t *testing.T) {
	t.Parallel()
	e := newOrderAPIEnv(t)
	e.m2Prepare()
	cust, v := e.redeemCustomer(450), e.variant(e.shop.Seller, 250000, 10)
	preview := func(goods, points int) map[string]any {
		t.Helper()
		return mustOK(t, "xem trước", serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/orders/points-preview", orderClerk, "",
			fmt.Sprintf(`{"customerId":%q,"goodsAfterDiscounts":%d,"pointsRedeemed":%d}`, cust, goods, points)), http.StatusOK)
	}
	for k, want := range map[string]any{
		"enabled": true, "balance": float64(450), "maxPoints": float64(400), "value": float64(100), "minRedeem": float64(100),
		"pointsToEarn": float64(19), "levelName": nil,
	} {
		if got := preview(200000, 100); got[k] != want {
			t.Errorf("xem trước %s = %v, mong %v", k, got[k], want)
		}
	}
	if got := preview(49999, 0); got["maxPoints"] != float64(0) {
		t.Errorf("chưa đủ mức tối thiểu: maxPoints %v, mong 0", got["maxPoints"])
	}
	body := func(points int) string {
		return fmt.Sprintf(`{"customerId":%q,"intent":"confirmed","items":[%s],"shipAddress":%s,"shippingFee":0,"pointsRedeemed":%d}`,
			cust, m2Line(v, 1, 0), fullAddr, points)
	}
	for name, c := range map[string]struct {
		points, status int
		code, detail   string
		want           any
	}{
		"dưới mức": {99, http.StatusUnprocessableEntity, "points_below_min", "maxPoints", nil},
		"quá trần": {501, http.StatusUnprocessableEntity, "points_over_limit", "maxPoints", float64(500)},
		"thiếu":    {500, http.StatusConflict, "points_insufficient", "balance", float64(450)},
	} {
		rec := e.post("tu-choi-"+c.code, body(c.points))
		if b := decodeJSON(t, rec); rec.Code != c.status || b["error"] != c.code || b[c.detail] != c.want {
			t.Errorf("%s: %d %v", name, rec.Code, b)
		}
	}
	o := e.mustCreate("tieu-300", body(300))
	want := func(what string, o map[string]any, points, discount, total float64) {
		t.Helper()
		if o["pointsRedeemed"] != points || o["pointsDiscount"] != discount || o["discountTotal"] != discount ||
			o["grandTotal"] != total || o["codAmount"] != total {
			t.Fatalf("%s: %v", what, o)
		}
	}
	want("tạo", o, 300, 30000, 220000)
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.create' AND entity_id = $1
		AND after->>'pointsRedeemed' = '300'`, o["id"]); n != 1 {
		t.Errorf("audit thiếu số điểm: %d", n)
	}
	path := fmt.Sprintf("/api/v1/orders/%v", o["id"])
	edited := mustOK(t, "sửa", serveAs(e.srv, e.keys, http.MethodPatch, path, orderClerk, "sua-diem",
		fmt.Sprintf(`{"version":%v,"pointsRedeemed":0}`, o["version"])), http.StatusOK)
	want("bỏ điểm", edited, 0, 0, 250000)
	want("đọc lại", mustOK(t, "đọc", serveAs(e.srv, e.keys, http.MethodGet, path, orderViewer, "", ""), http.StatusOK), 0, 0, 250000)
	expect(t, "khách không có", serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/orders/points-preview", orderClerk, "",
		`{"customerId":"0197b0a0-0000-7000-8000-000000000001","goodsAfterDiscounts":1}`), http.StatusNotFound, "not_found")

	if o["pointsEarned"] != float64(0) || edited["pointsEarned"] != float64(0) {
		t.Errorf("chưa giao mà có điểm cộng: %v, %v", o["pointsEarned"], edited["pointsEarned"])
	}
	e.staff.ExecSQL(t, e.shop.Tenant, `INSERT INTO promotion.point_entries (tenant_id, customer_id, order_id, kind, points)
		SELECT tenant_id, customer_id, id, k.kind, k.points FROM ord.orders,
			(VALUES ('earn', 25), ('earn_reversal', -10), ('redeem', -100)) AS k (kind, points) WHERE id = $1`, o["id"])
	got := mustOK(t, "đọc", serveAs(e.srv, e.keys, http.MethodGet, path, orderViewer, "", ""), http.StatusOK)
	if got["pointsEarned"] != float64(15) {
		t.Errorf("điểm cộng %v, mong 15 (25 cộng, 10 trừ lại)", got["pointsEarned"])
	}

	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE platform.settings SET value = value || '{"enabled":false}' WHERE key = 'loyalty'`)
	rec := e.post("tat", body(100))
	if b := decodeJSON(t, rec); rec.Code != http.StatusUnprocessableEntity || b["error"] != "points_disabled" {
		t.Errorf("chương trình tắt: %d %v", rec.Code, b)
	}
	if got := preview(200000, 0); got["maxPoints"] != float64(0) || got["pointsToEarn"] != float64(0) || got["enabled"] != false {
		t.Errorf("xem trước khi tắt: %v", got)
	}
}
