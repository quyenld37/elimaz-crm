package order_test

import (
	"errors"
	"sync"
	"testing"

	"elimaz.com.vn/crm/internal/modules/order"
)

// Tranh món cuối, lặp 20 lần (mỗi lần biến thể mới, tồn 1), mọi đơn tạo cùng lúc (docs/yeu-cau/ban-am.md):
//   - ca 5, hai đơn nhân viên lên → cả hai được, giữ 2, có thể bán −1;
//   - ca 6, một đơn nhân viên và một đơn web → đơn nhân viên luôn được; đơn web được (giữ 2) hoặc hết hàng (giữ 1);
//   - DH08/AT05, hai đơn web → đúng một đơn được, đơn kia OutOfStockError (có thể bán 0), giữ 1.
func TestNegativeStock_LastUnitRace(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	manual, web := order.ChannelManual, order.ChannelWeb
	for _, channels := range [][2]string{{manual, manual}, {manual, web}, {web, web}} {
		for range 20 {
			v := e.variant(180000, 1)
			errs := make([]error, len(channels))
			var wg sync.WaitGroup
			for i, ch := range channels {
				in := e.m2Input(0, ln(v, 1, 0))
				in.Channel = ch
				wg.Go(func() { _, errs[i] = e.createM2(in) })
			}
			wg.Wait()
			ok := int32(0)
			for i, err := range errs {
				oos, short := errors.AsType[*order.OutOfStockError](err)
				switch {
				case err == nil:
					ok++
				case channels[i] == web && short && oos.VariantID == v && oos.Available == 0:
				default:
					t.Fatalf("%v, đơn %d: %v", channels, i, err)
				}
			}
			if channels[1] == manual && ok != 2 || channels[0] == web && ok != 1 {
				t.Fatalf("%v: %d đơn được", channels, ok)
			}
			if b := e.balance(v); b.Held != ok || b.Available != 1-ok {
				t.Fatalf("%v: %d đơn được, số dư %+v", channels, ok, b)
			}
		}
	}
}
