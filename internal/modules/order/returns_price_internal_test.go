package order

import (
	"errors"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/order/internal/store"
)

// Tiền trả từng dòng phải ra đúng số màn quầy hiện trước (console/src/screens/quay/returnMoney.test.ts): lùi xuống đồng, cái
// cuối của dòng nhận phần còn lại, trả hết dòng thì đúng bằng tiền khách đã trả.
func TestPriceReturnLines_SameAsCounterScreen(t *testing.T) {
	t.Parallel()
	item := uuid.New()
	for name, c := range map[string]struct {
		net                     int64
		qty                     int32
		returnedQty             int32
		refunded                int64
		now                     int
		want                    int64
		exceeds, notOnThisOrder bool
	}{
		"một trong ba cái một triệu":   {net: 1_000_000, qty: 3, now: 1, want: 333_333},
		"hai trong ba":                 {net: 1_000_000, qty: 3, now: 2, want: 666_666},
		"cả ba":                        {net: 1_000_000, qty: 3, now: 3, want: 1_000_000},
		"cái cuối nhận phần lẻ":        {net: 1_000_000, qty: 3, returnedQty: 2, refunded: 666_666, now: 1, want: 333_334},
		"một trong hai":                {net: 818_000, qty: 2, now: 1, want: 409_000},
		"cả hai":                       {net: 818_000, qty: 2, now: 2, want: 818_000},
		"hàng tặng 0 đồng":             {net: 0, qty: 2, now: 1, want: 0},
		"quá số đã mua":                {net: 818_000, qty: 2, now: 3, exceeds: true},
		"quá số còn lại":               {net: 818_000, qty: 2, returnedQty: 1, refunded: 409_000, now: 2, exceeds: true},
		"dòng không thuộc hóa đơn này": {net: 818_000, qty: 2, now: 1, notOnThisOrder: true},
	} {
		items := []store.LockOrderItemsForReturnRow{{ID: item, Quantity: c.qty, NetAmount: c.net}}
		var prior []store.ReturnedLinesOfOrderRow
		if c.returnedQty > 0 {
			prior = append(prior, store.ReturnedLinesOfOrderRow{OrderItemID: item, Quantity: c.returnedQty, RefundAmount: c.refunded, Kind: ReturnCustomer})
		}
		line := ReturnLineInput{OrderItemID: item, Quantity: c.now}
		if c.notOnThisOrder {
			line.OrderItemID = uuid.New()
		}
		lines, goods, err := priceReturnLines(items, prior, []ReturnLineInput{line})
		switch {
		case c.exceeds || c.notOnThisOrder:
			want := ErrReturnQtyExceeds
			if c.notOnThisOrder {
				want = ErrInvalidInput
			}
			if !errors.Is(err, want) {
				t.Errorf("%s: %v, muốn %v", name, err, want)
			}
		case err != nil || goods != c.want || len(lines) != 1 || lines[0].refund != c.want:
			t.Errorf("%s: %d, %v; muốn %d", name, goods, err, c.want)
		}
	}
}

// Hóa đơn đã trả hết khi mọi dòng đều đã trả đủ số mua.
func TestAllReturned(t *testing.T) {
	t.Parallel()
	a, b := uuid.New(), uuid.New()
	items := []store.LockOrderItemsForReturnRow{{ID: a, Quantity: 2}, {ID: b, Quantity: 1}}
	back := func(id uuid.UUID, qty int32) store.ReturnedLinesOfOrderRow {
		return store.ReturnedLinesOfOrderRow{OrderItemID: id, Quantity: qty}
	}
	for name, c := range map[string]struct {
		prior []store.ReturnedLinesOfOrderRow
		want  bool
	}{
		"chưa trả":          {nil, false},
		"một dòng":          {[]store.ReturnedLinesOfOrderRow{back(a, 2)}, false},
		"một phần mỗi dòng": {[]store.ReturnedLinesOfOrderRow{back(a, 1), back(b, 1)}, false},
		"đủ qua hai phiếu":  {[]store.ReturnedLinesOfOrderRow{back(a, 1), back(b, 1), back(a, 1)}, true},
	} {
		if got := allReturned(items, c.prior); got != c.want {
			t.Errorf("%s: %v, muốn %v", name, got, c.want)
		}
	}
}
