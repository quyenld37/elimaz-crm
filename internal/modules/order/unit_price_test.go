package order_test

// Giá bán gõ tay từng dòng (Đơn hàng PR 7): tạo đơn, gửi lại, sửa đơn, các đơn không được sửa giá.

import (
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/order"
)

// lnAt là dòng đơn có giá bán gõ tay price.
func lnAt(v uuid.UUID, q int32, discount, price int64) order.LineInput {
	return order.LineInput{VariantID: v, Quantity: q, LineDiscount: discount, UnitPrice: &price}
}

// setPrice đổi giá niêm yết của biến thể v.
func (e *orderEnv) setPrice(v uuid.UUID, price int64) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), `UPDATE catalog.variants SET price = $2 WHERE id = $1`, v, price)
		return err //nolint:wrapcheck // test
	})
}

// Giá niêm yết 500.000, gõ 450.000 × 2 → tiền hàng 900.000; ghi ai đổi giá từ mấy sang mấy. Gõ cao hơn, gõ 0 đồng đều
// được; gõ đúng giá niêm yết không tính là đổi giá.
func TestCreate_UnitPriceOverride(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(500000, 20)
	for _, c := range []struct {
		price, subtotal int64
		changed         bool
	}{{450000, 900000, true}, {600000, 1200000, true}, {0, 0, true}, {500000, 1000000, false}} {
		res := e.mustCreateM2(e.m2Input(0, lnAt(v, 2, 0, c.price)))
		o := res.Order
		if o.Items[0].UnitPrice != c.price || o.Subtotal != c.subtotal || o.GrandTotal != c.subtotal || o.CODAmount != c.subtotal {
			t.Errorf("giá %d: %+v", c.price, o)
		}
		var want []order.PriceChange
		if c.changed {
			want = []order.PriceChange{{SKU: o.Items[0].SKU, From: 500000, To: c.price}}
		}
		if !slices.Equal(res.PriceChanges, want) {
			t.Errorf("giá %d: PriceChanges = %+v, mong %+v", c.price, res.PriceChanges, want)
		}
	}
	if _, err := e.createM2(e.m2Input(0, lnAt(v, 2, 900001, 450000))); !errors.Is(err, order.ErrLineDiscountExceeds) {
		t.Errorf("giảm dòng hơn giá gõ × số lượng: %v", err)
	}
}

// Cùng khóa cùng giá → đơn cũ; khác giá → ErrDuplicateOrder; đơn không gửi giá gửi lại vẫn là đơn cũ, kể cả khi giá niêm
// yết đã đổi.
func TestCreate_UnitPriceReplay(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(500000, 20)
	in := e.m2Input(0, lnAt(v, 1, 0, 450000))
	first := e.mustCreateM2(in).Order
	again := e.mustCreateM2(in)
	if !again.Replayed || again.Order.ID != first.ID || len(again.PriceChanges) != 0 {
		t.Errorf("cùng khóa cùng giá: %+v", again)
	}
	other := in
	other.Lines = []order.LineInput{lnAt(v, 1, 0, 440000)}
	if _, err := e.createM2(other); !errors.Is(err, order.ErrDuplicateOrder) {
		t.Errorf("cùng khóa khác giá: %v, mong ErrDuplicateOrder", err)
	}
	plain := e.m2Input(0, ln(v, 1, 0))
	old := e.mustCreateM2(plain).Order
	e.setPrice(v, 550000)
	if got := e.mustCreateM2(plain); !got.Replayed || got.Order.ID != old.ID || got.Order.Items[0].UnitPrice != 500000 {
		t.Errorf("đơn không gửi giá: %+v", got)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 2 {
		t.Errorf("%d đơn, mong 2", n)
	}
}

// Không được gõ giá: đơn web, đơn chốt live, giá âm hay quá lớn, hai dòng cùng biến thể khác giá.
func TestCreate_UnitPriceRejected(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(500000, 20)
	web := e.m2Input(0, lnAt(v, 1, 0, 450000))
	web.Channel = order.ChannelWeb
	live := e.m2Input(0, lnAt(v, 1, 0, 450000))
	live.Channel, live.ExternalRef = order.ChannelFacebook, order.LiveRefPrefix+"1_2"
	for name, in := range map[string]order.CreateInput{
		"web": web, "live": live,
		"giá âm":        e.m2Input(0, lnAt(v, 1, 0, -1)),
		"giá quá lớn":   e.m2Input(0, lnAt(v, 1, 0, catalog.MaxMoney+1)),
		"hai dòng khác": e.m2Input(0, lnAt(v, 1, 0, 450000), lnAt(v, 1, 0, 460000)),
	} {
		if _, err := e.createM2(in); !errors.Is(err, order.ErrInvalidInput) {
			t.Errorf("%s: %v, mong ErrInvalidInput", name, err)
		}
	}
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 0 {
		t.Errorf("%d đơn, mong 0", n)
	}
}

// Đơn 2 × 500.000 có mã 10%: gõ giá 400.000 → tạm tính 800.000, mã 80.000, COD 720.000. Không gửi giá → giữ 400.000 dù
// giá niêm yết đã đổi. Dòng mới gõ giá lấy giá gõ.
func TestEdit_UnitPriceOverride(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	e.editCoupon("GIA10", 0)
	v, v2 := e.variant(500000, 20), e.variant(100000, 20)
	in := e.m2Input(0, ln(v, 2, 0))
	in.CouponCode = "GIA10"
	o := e.mustCreateM2(in).Order
	sku := o.Items[0].SKU
	line := editKeep(o.Items[0], 2, 0)
	line.UnitPrice = editPtr(int64(400000))
	res, err := e.editOrder(o.ID, order.EditInput{Version: o.Version, Lines: editLines(line)}, e.actor)
	if err != nil {
		t.Fatalf("sửa giá: %v", err)
	}
	got := res.Order
	if got.Items[0].UnitPrice != 400000 || got.Subtotal != 800000 || got.CouponDiscount != 80000 ||
		got.GrandTotal != 720000 || got.CODAmount != 720000 || got.Version != o.Version+1 {
		t.Errorf("sau sửa giá: %+v", got)
	}
	if !slices.Equal(res.Fields, []string{order.EditFieldLines, order.EditFieldUnitPrice}) ||
		!slices.Equal(res.PriceChanges, []order.PriceChange{{SKU: sku, From: 500000, To: 400000}}) {
		t.Errorf("trường sửa %v, đổi giá %+v", res.Fields, res.PriceChanges)
	}
	same, err := e.editOrder(o.ID, order.EditInput{Version: got.Version, Lines: editLines(line)}, e.actor)
	if err != nil || len(same.Fields) != 0 || same.Order.Version != got.Version {
		t.Errorf("gửi đúng giá đang lưu mà vẫn ghi: %v %+v", err, same)
	}
	e.setPrice(v, 700000)
	added := editAdd(v2, 1, 0)
	added.UnitPrice = editPtr(int64(90000))
	res, err = e.editOrder(o.ID, order.EditInput{
		Version: got.Version, Lines: editLines(editKeep(got.Items[0], 3, 0), added),
	}, e.actor)
	if err != nil {
		t.Fatalf("thêm dòng gõ giá: %v", err)
	}
	if a, b := itemOf(t, res.Order, v), itemOf(t, res.Order, v2); a.UnitPrice != 400000 || b.UnitPrice != 90000 ||
		res.Order.Subtotal != 1290000 || res.Order.CouponDiscount != 129000 {
		t.Errorf("sau thêm dòng: %+v", res.Order)
	}
	if !slices.Equal(res.PriceChanges, []order.PriceChange{{SKU: itemOf(t, res.Order, v2).SKU, From: 100000, To: 90000}}) {
		t.Errorf("đổi giá dòng mới: %+v", res.PriceChanges)
	}
}

// Sửa đơn: giá âm, đơn chốt live, đơn flash sale (kênh web) gõ giá → ErrInvalidInput, đơn không đổi.
func TestEdit_UnitPriceRejected(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(500000, 20)
	liveIn := e.m2Input(0, ln(v, 1, 0))
	liveIn.Channel, liveIn.ExternalRef = order.ChannelFacebook, order.LiveRefPrefix+"1_2"
	for name, c := range map[string]struct {
		o     order.Order
		price int64
	}{
		"giá âm": {e.mustCreateM2(e.m2Input(0, ln(v, 1, 0))).Order, -1},
		"live":   {e.mustCreateM2(liveIn).Order, 400000},
	} {
		line := editKeep(c.o.Items[0], 1, 0)
		line.UnitPrice = &c.price
		_, err := e.editOrder(c.o.ID, order.EditInput{Version: c.o.Version, Lines: editLines(line)}, e.actor)
		if !errors.Is(err, order.ErrInvalidInput) || !sameOrder(e.get(c.o.ID), c.o) {
			t.Errorf("%s: %v, mong ErrInvalidInput và đơn không đổi", name, err)
		}
	}
}

func TestEdit_UnitPriceFlashRejected(t *testing.T) {
	t.Parallel()
	f := newFlashEnv(t)
	s := f.schedule(4, 2, 10)
	o := f.getOrder(f.mustBuy(f.in(s, f.customers(1)[0], 1)).OrderID)
	line := editKeep(o.Items[0], 1, 0)
	line.UnitPrice = editPtr(int64(1000))
	err := f.app(func(tx pgx.Tx) error {
		_, err := f.writer().Edit(t.Context(), tx, f.seller, o.ID,
			order.EditInput{Version: o.Version, Lines: editLines(line)}, f.actor, f.start.Add(time.Minute))
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, order.ErrInvalidInput) || !sameOrder(f.getOrder(o.ID), o) {
		t.Errorf("sửa giá đơn flash: %v, mong ErrInvalidInput", err)
	}
}

// Phiếu đổi với KeepPrices (người đổi không có order.price): dòng thay thế gõ giá khác giá niêm yết → ErrPriceForbidden,
// không phiếu, không đơn thay thế; gõ đúng giá niêm yết → tạo được.
func TestCreateReturn_ExchangeKeepPrices(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v, l := e.variant(250000, 20), e.variant(250000, 20)
	o := e.deliveredOrder(ln(v, 1, 0))
	in := func(price int64) order.CreateReturnInput {
		repl := e.m2Input(0, lnAt(l, 1, 0, price))
		repl.KeepPrices = true
		return order.CreateReturnInput{
			Kind: order.ReturnExchange, Lines: []order.ReturnLineInput{rl(o.Items[0].ID, 1)}, Replacement: &repl,
		}
	}
	if _, err := e.createReturn(o.ID, in(200000)); !errors.Is(err, order.ErrPriceForbidden) {
		t.Errorf("đổi hàng lệch giá: %v, mong ErrPriceForbidden", err)
	}
	if n := e.count(`SELECT (SELECT count(*) FROM ord.returns) + (SELECT count(*) FROM ord.orders)`); n != 1 {
		t.Errorf("bị từ chối mà có %d đơn, phiếu; mong 1", n)
	}
	e.mustReturn(o.ID, in(250000))
}
