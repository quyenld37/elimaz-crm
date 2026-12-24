package order_test

import (
	"errors"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order"
)

// Bốn trạng thái bán của mẫu (plan Sản phẩm, SP-1): nhân viên lên đơn được hàng Mới, website thì không.

// productStatus đặt trạng thái mẫu của biến thể v bằng chủ bảng.
func (e *orderEnv) productStatus(v uuid.UUID, status string) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), `UPDATE catalog.products SET status = $1
			WHERE id = (SELECT product_id FROM catalog.variants WHERE id = $2)`, status, v)
		return err //nolint:wrapcheck // test
	})
}

// Mẫu Mới còn 3, nhân viên bán 1 → tạo được, có thể bán còn 2; mẫu Hết hàng còn 3 trong kho → không lên đơn được.
func TestCreate_DraftProductSellable(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(250000, 3)
	e.productStatus(v, "draft")
	if res := e.mustCreateM2(e.m2Input(0, ln(v, 1, 0))); len(res.Order.Items) != 1 {
		t.Errorf("đơn hàng Mới: %+v", res.Order.Items)
	}
	if b := e.balance(v); b.Available != 2 {
		t.Errorf("có thể bán sau đơn: mong 2, có %d", b.Available)
	}
	e.productStatus(v, "out_of_stock")
	if _, err := e.createM2(e.m2Input(0, ln(v, 1, 0))); !errors.Is(err, order.ErrNotForSale) {
		t.Errorf("mẫu Hết hàng: mong ErrNotForSale, có %v", err)
	}
	if b := e.balance(v); b.Available != 2 {
		t.Errorf("đơn bị từ chối không được giữ hàng: mong 2, có %d", b.Available)
	}
}

// Hàng Mới còn trong kho: website báo giá không bán được, gửi đơn thì bị từ chối đúng biến thể đó. Hết hàng cũng vậy.
func TestWeb_DraftStaysHidden(t *testing.T) {
	t.Parallel()
	e := newWebEnv(t)
	for i, status := range []string{"draft", "out_of_stock"} {
		_, vs := e.product(5, 200000)
		e.productStatus(vs[0], status)
		q := e.mustQuote(order.WebQuoteInput{Lines: []order.WebLine{wl(vs[0], 1, 200000)}})
		if q.Lines[0].Problem != order.ProblemUnavailable {
			t.Errorf("báo giá mẫu %s: mong %q, có %q", status, order.ProblemUnavailable, q.Lines[0].Problem)
		}
		_, err := e.createWeb(e.webInput([]string{"0903000131", "0903000132"}[i], "", wl(vs[0], 1, 200000)))
		ue, ok := errors.AsType[*order.ItemUnavailableError](err)
		if !ok || !slices.Equal(ue.VariantIDs, vs) {
			t.Errorf("đơn web mẫu %s: mong ItemUnavailableError %v, có %v", status, vs, err)
		}
	}
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 0 {
		t.Errorf("có %d đơn, mong 0", n)
	}
}

// Món flash sale đã lên lịch mà mẫu bị đưa về Mới hay chuyển Hết hàng: khách không mua được.
func TestFlashBuy_ProductNotOnSale(t *testing.T) {
	t.Parallel()
	f := newFlashEnv(t)
	s := f.schedule(3, 1, 10)
	c := f.customers(1)[0]
	for _, status := range []string{"draft", "out_of_stock"} {
		f.productStatus(s.variant, status)
		if _, err := f.buyOnce(t.Context(), f.in(s, c, 1)); !errors.Is(err, order.ErrNotForSale) {
			t.Errorf("mua flash mẫu %s: mong ErrNotForSale, có %v", status, err)
		}
	}
}
