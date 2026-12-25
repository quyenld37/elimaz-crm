package order_test

import (
	"errors"
	"sync"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/order"
)

// raceLastUnit: mỗi kênh trong channels lên một đơn món v (tồn 1) cùng lúc; trả số đơn được. Lỗi khác "đơn web hết hàng,
// có thể bán 0" → test dừng.
func (e *orderEnv) raceLastUnit(v uuid.UUID, channels []string) int32 {
	e.t.Helper()
	errs := make([]error, len(channels))
	var wg sync.WaitGroup
	for i, ch := range channels {
		in := e.m2Input(0, ln(v, 1, 0))
		in.Channel = ch
		wg.Go(func() { _, errs[i] = e.createM2(in) })
	}
	wg.Wait()
	made := int32(0)
	for i, err := range errs {
		if err == nil {
			made++
			continue
		}
		oos, ok := errors.AsType[*order.OutOfStockError](err)
		if !ok || channels[i] != order.ChannelWeb || oos.VariantID != v || oos.Available != 0 {
			e.t.Fatalf("%v, đơn %d: %v", channels, i, err)
		}
	}
	return made
}

// Tranh món cuối, lặp 20 lần (mỗi lần biến thể mới, tồn 1), mọi đơn tạo cùng lúc (docs/yeu-cau/ban-am.md): ca 5, hai đơn
// nhân viên lên → cả hai được; ca 6, một đơn nhân viên, một đơn web → đơn nhân viên luôn được, đơn web được hoặc hết
// hàng; DH08/AT05, hai đơn web → đúng một đơn được. Giữ = số đơn được, có thể bán = 1 − số đơn được.
func TestNegativeStock_LastUnitRace(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	manual, web := order.ChannelManual, order.ChannelWeb
	for _, c := range []struct {
		channels []string
		min, max int32
	}{{[]string{manual, manual}, 2, 2}, {[]string{manual, web}, 1, 2}, {[]string{web, web}, 1, 1}} {
		for range 20 {
			v := e.variant(180000, 1)
			made := e.raceLastUnit(v, c.channels)
			if b := e.balance(v); made < c.min || made > c.max || b.Held != made || b.Available != 1-made {
				t.Fatalf("%v: %d đơn được, số dư %+v", c.channels, made, b)
			}
		}
	}
}
