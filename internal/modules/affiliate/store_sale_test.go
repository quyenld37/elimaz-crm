package affiliate_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Khách từng mua qua link CTV rồi ra quầy mua: hóa đơn quầy không được ghi nhận, không sinh hoa hồng.
func TestAffiliate_StoreSaleNoCommission(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	e.ctv(e.open(), "acc-nam", "Nguyễn Văn Nam", "0911111111")
	click := e.click("NAM001", t0.Add(time.Hour)) // sau khi duyệt mới có mã
	web := e.webOrder(map[string]string{"linkCode": "NAM001", "clickId": click.String()}, "0912000111", t0.Add(2*time.Hour))
	at := t0.Add(3 * time.Hour)
	if len(e.commissions(web.ID)) == 0 {
		t.Fatal("đơn web qua link không có hoa hồng, phép thử không chứng minh gì")
	}
	var sale order.Order
	e.app(func(tx pgx.Tx) error {
		w := e.ow()
		res, err := w.CreateStoreSale(t.Context(), tx, order.StoreSaleInput{
			IdempotencyKey: uuid.New(), Lines: []order.LineInput{{VariantID: e.v1, Quantity: 1}},
			Customer: customer.OrderCustomerInput{CustomerID: &web.CustomerID},
		}, e.oa, at)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		sale = res.Order
		if err := w.ApplyPaymentTotals(t.Context(), tx, e.shop.Seller, sale.ID, sale.GrandTotal, e.oa, at); err != nil {
			return err //nolint:wrapcheck // test
		}
		return w.CompleteStoreSale(t.Context(), tx, e.shop.Seller, sale.ID, e.oa, at)
	})
	e.sync(sale.ID, at)
	if rows := e.commissions(sale.ID); len(rows) != 0 {
		t.Errorf("hóa đơn quầy có hoa hồng: %+v", rows)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM affiliate.affiliate_attributions WHERE order_id = $1`, sale.ID); n != 0 {
		t.Errorf("%d ghi nhận CTV cho hóa đơn quầy", n)
	}
}
