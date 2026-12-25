package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
)

// Giá bán gõ tay qua API: tạo với unitPrice → 201, giá gõ; audit có SKU, giá cũ, giá mới. Cùng Idempotency-Key khác giá →
// 422 idempotency_key_reused, cả khi bản ghi chống trùng đã hết hạn. Sửa giá → 200, audit ghi trường unitPrice.
func TestOrderAPI_UnitPrice(t *testing.T) {
	t.Parallel()
	e := newOrderConfirmEnv(t)
	v := e.variant(e.shop.Seller, 500000, 5)
	line := func(price int64) string {
		return fmt.Sprintf(`{"variantId":"%s","qty":2,"unitPrice":%d}`, v, price)
	}
	o := e.mustCreate("k-price", m2Body("confirmed", fullAddr, 0, line(450000)))
	if o["grandTotal"] != float64(900000) {
		t.Fatalf("tạo đơn gõ giá: %v", o)
	}
	audit := func(action string, from, to int64) int {
		return e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = $1 AND entity_id = $2::text
			AND after->'priceChanges'->0->>'from' = $3::text AND after->'priceChanges'->0->>'to' = $4::text
			AND after->'priceChanges'->0->>'sku' <> ''`, action, o["id"], fmt.Sprint(from), fmt.Sprint(to))
	}
	if n := audit("order.create", 500000, 450000); n != 1 {
		t.Errorf("audit order.create: %d", n)
	}
	reused := m2Body("confirmed", fullAddr, 0, line(440000))
	expect(t, "cùng khóa khác giá", e.post("k-price", reused), http.StatusUnprocessableEntity, "idempotency_key_reused")
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `DELETE FROM platform.idempotency_keys`)
		return err //nolint:wrapcheck // test
	})
	expect(t, "hết hạn, khác giá", e.post("k-price", reused), http.StatusUnprocessableEntity, "idempotency_key_reused")

	rec := e.patchOrder(confirmSale, "k-edit", o["id"], fmt.Sprintf(
		`{"version":%v,"lines":[{"itemId":"%v","variantId":"%s","qty":2,"unitPrice":400000}]}`, o["version"], firstItemID(t, o), v))
	if got := decodeJSON(t, rec); rec.Code != http.StatusOK || got["grandTotal"] != float64(800000) {
		t.Fatalf("sửa giá: %d %s", rec.Code, rec.Body.String())
	}
	if n := audit("order.update", 450000, 400000); n != 1 {
		t.Errorf("audit order.update: %d", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.update' AND entity_id = $1::text
		AND after->'fields' = '["lines", "unitPrice"]'::jsonb`, o["id"]); n != 1 {
		t.Errorf("trường đã sửa trong audit: %d", n)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 1 {
		t.Errorf("%d đơn, mong 1", n)
	}
}
