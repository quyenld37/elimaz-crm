package queries_test

import (
	"math"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/queries"
)

// Con trỏ bịa đúng độ dài nhưng thời điểm ngoài khoảng của PostgreSQL phải bị từ chối (400), không tới câu đọc.
func TestParsePurchaseCursor(t *testing.T) {
	t.Parallel()
	for name, tc := range map[string]struct {
		at time.Time
		ok bool
	}{
		"thường":      {time.Date(2026, 12, 25, 1, 2, 3, 4000, time.UTC), true},
		"quá xa":      {time.UnixMicro(math.MaxInt64), false},
		"trước năm 1": {time.UnixMicro(math.MinInt64), false},
	} {
		c := queries.PurchaseCursor{At: tc.at, ID: uuid.New()}
		got, ok := queries.ParsePurchaseCursor(c.String())
		if ok != tc.ok || (ok && (!got.At.Equal(c.At) || got.ID != c.ID)) {
			t.Errorf("%s: %+v, %v", name, got, ok)
		}
	}
}
