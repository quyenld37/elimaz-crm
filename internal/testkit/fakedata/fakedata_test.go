package fakedata_test

import (
	"math/rand/v2"
	"strings"
	"testing"
	"unicode/utf8"

	"elimaz.com.vn/crm/internal/testkit/fakedata"
)

func TestFakePhone_RangeAndUnique(t *testing.T) {
	t.Parallel()
	seen := map[string]bool{}
	for k := range fakedata.PhoneSpace {
		p, ok := fakedata.Phone(k)
		if !ok || len(p) != 10 || !strings.HasPrefix(p, fakedata.PhonePrefix) || seen[p] {
			t.Fatalf("Phone(%d) = %q, %v (trùng hoặc sai dải)", k, p, ok)
		}
		seen[p] = true
	}
	for _, k := range []int{-1, fakedata.PhoneSpace} {
		if p, ok := fakedata.Phone(k); ok || p != "" {
			t.Errorf("Phone(%d) ngoài dải phải ok=false, có %q, %v", k, p, ok)
		}
	}
	if !fakedata.IsStagingPhone("0999900001") || fakedata.IsStagingPhone("0901234567") || fakedata.IsStagingPhone("+849999900001") {
		t.Error("IsStagingPhone nhận sai")
	}
}

func TestFakeNameAddress_Deterministic(t *testing.T) {
	t.Parallel()
	gen := func(seed uint64) (names, addrs []string) {
		r := rand.New(rand.NewPCG(seed, 1)) //nolint:gosec // hạt giống thử
		for range 50 {
			names = append(names, fakedata.PersonName(r))
			addrs = append(addrs, fakedata.AddressLine(r))
		}
		return names, addrs
	}
	n1, a1 := gen(42)
	n2, a2 := gen(42)
	n3, _ := gen(43)
	if strings.Join(n1, "|") != strings.Join(n2, "|") || strings.Join(a1, "|") != strings.Join(a2, "|") {
		t.Fatal("cùng hạt giống phải cùng tên, địa chỉ")
	}
	if strings.Join(n1, "|") == strings.Join(n3, "|") {
		t.Fatal("hạt giống khác phải ra tên khác")
	}
	for i, n := range n1 {
		if f := strings.Fields(n); len(f) != 3 || utf8.RuneCountInString(n) > 40 {
			t.Errorf("tên %q không phải ba chữ ngắn", n)
		}
		if a := a1[i]; a == "" || utf8.RuneCountInString(a) > 100 || !strings.ContainsAny(a, "0123456789") {
			t.Errorf("địa chỉ %q rỗng, quá dài hay thiếu số nhà", a)
		}
	}
}

// Mã mẫu, tên mẫu theo chỉ số: không phụ thuộc rand (cùng chỉ số → cùng mã), tên không trùng trong 200 mẫu.
func TestFakeProduct_StableAndDistinct(t *testing.T) {
	t.Parallel()
	names := map[string]bool{}
	for i := range 200 {
		code, name := fakedata.ProductCode(i), fakedata.ProductName(i)
		if code != fakedata.ProductCode(i) || !strings.HasPrefix(code, "TH") || names[name] {
			t.Fatalf("mẫu %d: mã %q, tên %q (đổi giữa hai lần gọi hay trùng)", i, code, name)
		}
		names[name] = true
	}
	if fakedata.ProductCode(0) == fakedata.ProductCode(1) {
		t.Fatal("hai mẫu trùng mã")
	}
}

func TestFakeVariantAttrs(t *testing.T) {
	t.Parallel()
	seen := map[string]bool{}
	for j := range 4 {
		c, s := fakedata.VariantColor(j), fakedata.VariantSize(j)
		if c == "" || s == "" || seen[c+"/"+s] {
			t.Fatalf("biến thể %d: %q/%q rỗng hoặc trùng", j, c, s)
		}
		seen[c+"/"+s] = true
	}
}
