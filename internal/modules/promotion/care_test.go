package promotion_test

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
)

// Tặng mã: mỗi SĐT một mã TANG dùng một lần, tính là đã trao; SĐT đó còn giữ mã tới khi dùng hay hết hạn; mức giảm sai thì
// không tạo đợt.
func TestGiveCareCodes(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	now := time.Now().UTC()
	w := promotion.Writer{Realtime: &realtimetest.RecordingBus{}}
	phones := []logging.Phone{"+84900000001", "+84900000002"}
	gift := promotion.CareGift{TagID: e.customer(), Group: "VIP", Percent: 10, MaxDiscount: 50000, MinSubtotal: 300000, Days: 30}
	give := func(g promotion.CareGift) (b promotion.Batch, codes []promotion.CareCode, err error) {
		err = e.app(func(tx pgx.Tx) error {
			if err := promotion.LockCareGifts(t.Context(), tx); err != nil {
				return err //nolint:wrapcheck // test
			}
			b, codes, err = w.GiveCareCodes(t.Context(), tx, promotion.Actor{TenantID: e.tenant, UserID: e.user}, g, phones, now)
			return err //nolint:wrapcheck // test
		})
		return b, codes, err //nolint:wrapcheck // test
	}
	held := func(at time.Time) int {
		n := 0
		if err := e.app(func(tx pgx.Tx) error {
			m, err := promotion.OpenCareCodes(t.Context(), tx, at)
			n = len(m)
			return err //nolint:wrapcheck // test
		}); err != nil {
			t.Fatal(err)
		}
		return n
	}
	for name, change := range map[string]func(*promotion.CareGift){
		"quá 50%":              func(g *promotion.CareGift) { g.Percent = 51 },
		"thiếu mức tối đa":     func(g *promotion.CareGift) { g.MaxDiscount = 0 },
		"quá 365 ngày":         func(g *promotion.CareGift) { g.Days = 366 },
		"đơn nhỏ hơn mức giảm": func(g *promotion.CareGift) { g.Percent, g.MaxDiscount, g.Amount, g.MinSubtotal = 0, 0, 50000, 49999 },
	} {
		bad := gift
		change(&bad)
		if _, _, err := give(bad); !errors.Is(err, promotion.ErrInvalidInput) {
			t.Errorf("%s: %v", name, err)
		}
	}
	b, codes, err := give(gift)
	if err != nil {
		t.Fatal(err)
	}
	if b.Quantity != 2 || !strings.HasPrefix(b.Name, "Tặng nhóm VIP ") || len(codes) != 2 || codes[0].Phone == codes[1].Phone ||
		!strings.HasPrefix(codes[0].Code, "TANG") {
		t.Errorf("đợt mã: %+v %v", b, codes)
	}
	last := gift.LastDay(now)
	if n := held(now); n != 2 {
		t.Errorf("còn giữ mã: %d, muốn 2", n)
	}
	if held(last.Add(23*time.Hour)) != 2 || held(last.AddDate(0, 0, 1)) != 0 {
		t.Error("mã phải dùng được tới hết ngày cuối")
	}
	e.staff.ExecSQL(t, e.tenant, `UPDATE promotion.coupons SET used_count = 1 WHERE code = $1`, codes[0].Code)
	if n := held(now); n != 1 {
		t.Errorf("dùng một mã còn %d, muốn 1", n)
	}
}
