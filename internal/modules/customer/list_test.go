package customer

import (
	"testing"

	"github.com/google/uuid"
)

// Chọn địa chỉ của dòng danh sách; rows theo thứ tự thêm (cũ trước).
func TestPickAddress(t *testing.T) {
	t.Parallel()
	root, child := uuid.New(), uuid.New()
	a := func(owner uuid.UUID, line string, isDefault bool) Address {
		return Address{CustomerID: owner, ProvinceName: line, IsDefault: isDefault}
	}
	for name, c := range map[string]struct {
		rows []Address
		want string
	}{
		"mặc định của gốc":       {[]Address{a(root, "gốc", true), a(child, "con", true), a(root, "mới", false)}, "gốc"},
		"gốc không có mặc định":  {[]Address{a(child, "con", true), a(root, "mới", false)}, "con"},
		"không có mặc định":      {[]Address{a(root, "cũ", false), a(child, "mới", false)}, "mới"},
		"hai mặc định của hồ sơ": {[]Address{a(child, "cũ", true), a(uuid.New(), "mới", true)}, "mới"},
		"không địa chỉ":          {nil, ""},
	} {
		got := pickAddress(root, c.rows)
		if (got == nil) != (c.want == "") || got != nil && got.ProvinceName != c.want {
			t.Errorf("%s: %+v, muốn %q", name, got, c.want)
		}
	}
}
