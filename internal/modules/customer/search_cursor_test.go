package customer_test

import (
	"errors"
	"math"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/customer"
)

// Con trỏ danh sách khách (Task 647): con trỏ mặc định giữ nguyên 24 byte (không đổi khuôn của màn đang cầm); con trỏ
// của mỗi cách xếp quay lại đúng cách xếp, khóa (kể cả -1 và số âm lớn) và id; chuỗi hỏng, mã cách xếp lạ, độ dài lạ →
// ErrInvalidInput.
func TestListCursorRoundTrip(t *testing.T) {
	t.Parallel()
	at := time.UnixMicro(1_764_000_000_123_456).UTC()
	id := uuid.New()
	for _, c := range []customer.ListCursor{
		{CreatedAt: at, ID: id},
		{CreatedAt: at, ID: id, Sort: customer.SortLastOrder, Key: -1},
		{CreatedAt: at, ID: id, Sort: customer.SortLastOrder, Key: 1_764_000_000_123_456},
		{CreatedAt: at, ID: id, Sort: customer.SortTotalSpent, Key: 9_000_000_000},
		{CreatedAt: at, ID: id, Sort: customer.SortOrderCount, Key: 0},
		{CreatedAt: at, ID: id, Sort: customer.SortOrderCount, Key: -1 << 62},
	} {
		got, err := customer.ParseListCursor(c.String())
		if err != nil || got != c {
			t.Errorf("%+v → %q → %+v, %v", c, c.String(), got, err)
		}
	}
	if n := len(customer.ListCursor{CreatedAt: at, ID: id}.String()); n != 32 { // 24 byte → 32 ký tự base64
		t.Errorf("con trỏ mặc định dài %d ký tự, muốn 32", n)
	}
	// Thời điểm ngoài năm 1–9999 (PostgreSQL không nhận): con trỏ bịa.
	for _, bad := range []time.Time{time.Date(10000, 1, 1, 0, 0, 0, 0, time.UTC), time.Date(0, 12, 31, 0, 0, 0, 0, time.UTC), time.UnixMicro(math.MaxInt64), time.UnixMicro(math.MinInt64)} {
		s := customer.ListCursor{CreatedAt: bad, ID: id}.String()
		if _, err := customer.ParseListCursor(s); !errors.Is(err, customer.ErrInvalidInput) {
			t.Errorf("thời điểm %d: %v, muốn ErrInvalidInput", bad.UnixMicro(), err)
		}
	}
	for name, s := range map[string]string{
		"rỗng":           "",
		"không phải b64": "%%%",
		"ngắn":           "AAAA",
		"mã cách xếp 0":  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
	} {
		if _, err := customer.ParseListCursor(s); !errors.Is(err, customer.ErrInvalidInput) {
			t.Errorf("%s: %v, muốn ErrInvalidInput", name, err)
		}
	}
}
