package queries_test

import (
	"encoding/base64"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/queries"
)

func TestParseMoveCursor(t *testing.T) {
	t.Parallel()
	c := queries.MoveCursor{At: time.Date(2026, 12, 1, 2, 3, 4, 567891000, time.UTC), Key: "st:0197a000-0000-7000-8000-000000000051:in"}
	got, ok := queries.ParseMoveCursor(c.String())
	if !ok || !got.At.Equal(c.At) || got.Key != c.Key {
		t.Errorf("mã hóa rồi đọc lại: %+v, %v", got, ok)
	}
	enc := func(s string) string { return base64.RawURLEncoding.EncodeToString([]byte(s)) }
	for name, s := range map[string]string{
		"rỗng": "", "không phải base64": "khong phai", "thiếu khóa": enc("123"), "khóa rỗng": enc("123 "),
		"giờ không phải số": enc("abc doc:x"), "giờ ngoài khoảng": enc("9223372036854775807 doc:x"),
		"khóa có byte 0": enc("123 doc:\x00"), "khóa không phải UTF-8": enc("123 doc:\xff"),
	} {
		if got, ok := queries.ParseMoveCursor(s); ok {
			t.Errorf("%s: nhận %+v", name, got)
		}
	}
}
