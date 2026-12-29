package httpapi

import (
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Chia khách khi tặng mã: mỗi khách một lý do bỏ qua, theo thứ tự xét; mã gắn SĐT thêm trước nhất.
func TestSplitGift(t *testing.T) {
	t.Parallel()
	held := map[logging.Phone]bool{"2": true}
	ok := uuid.New()
	s := splitGift([]customer.GroupMember{
		{ID: ok, Phones: []logging.Phone{"1", "3"}},
		{ID: uuid.New(), Phones: []logging.Phone{"4", "2"}},
		{ID: uuid.New()},
		{ID: uuid.New(), NoAds: true},
		{ID: uuid.New(), NoAds: true, DoNotContact: true, Phones: []logging.Phone{"2"}},
	}, held)
	if len(s.customers) != 1 || s.customers[0] != ok || s.phones[0] != "1" {
		t.Errorf("được tặng: %v", s)
	}
	out := s.out()
	if out.Give != 1 || len(out.Skipped) != 4 {
		t.Fatalf("kết quả: %+v", out)
	}
	for i, r := range []string{skipDoNotContact, skipNoAds, skipNoPhone, skipHasCode} {
		if string(out.Skipped[i].Reason) != r || out.Skipped[i].Count != 1 {
			t.Errorf("bỏ qua thứ %d: %+v", i, out.Skipped[i])
		}
	}
}

func TestCareGiftNote(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 29, 18, 0, 0, 0, time.UTC) // 01:00 ngày 30/12 giờ Việt Nam
	for want, g := range map[string]promotion.CareGift{
		"Báo mã cho khách: MA1, giảm 10% tối đa 50.000đ, đơn từ 1.300.000đ, dùng tới hết 29/01/2027": {
			Percent: 10, MaxDiscount: 50000, MinSubtotal: 1300000, Days: 30,
		},
		"Báo mã cho khách: MA1, giảm 1.000đ, đơn từ 1.000đ, dùng tới hết 31/12/2026": {Amount: 1000, MinSubtotal: 1000, Days: 1},
	} {
		if got := careGiftNote(g, "MA1", now); got != want {
			t.Errorf("lời nhắc %q, muốn %q", got, want)
		}
	}
}
