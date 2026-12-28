package locations_test

import (
	"cmp"
	"encoding/csv"
	"fmt"
	"os"
	"strings"
	"testing"

	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/locations"
)

// Tên của hai bên khớp sau khi bỏ dấu, chữ thường, bỏ dấu câu và tiền tố cấp hành chính (kế hoạch M3, Task M3-18).
func TestNormalize(t *testing.T) {
	cases := []struct{ a, b, want string }{
		{"TP. Hồ Chí Minh", "Thành phố Hồ Chí Minh", "ho chi minh"},
		{"TP Hồ Chí Minh", "Thành  phố  Hồ Chí Minh", "ho chi minh"},
		{"Hà Nội", "Thành phố Hà Nội", "ha noi"},
		{"Tỉnh Gia Lai", "Gia Lai", "gia lai"},
		{"Phuong Ba Dinh", "Phường Ba Đình", "ba dinh"},
		{"P. Ba Đình", "phường ba đình", "ba dinh"},
		{"Xã Ea H'Leo", "xa ea h'leo", "ea h'leo"},
		{"Xã Ea H’Leo", "Xã Ea H'Leo", "ea h'leo"},
		{"Đặc khu Phú Quốc", "Phú Quốc", "phu quoc"},
		{"Phường 1", "phuong 1", "1"},
		{"Xã Tân Phú, ", "Tân Phú", "tan phu"},
	}
	for _, c := range cases {
		if got := locations.Normalize(c.a); got != c.want {
			t.Errorf("Normalize(%q) = %q, muốn %q", c.a, got, c.want)
		}
		if got := locations.Normalize(c.b); got != c.want {
			t.Errorf("Normalize(%q) = %q, muốn %q", c.b, got, c.want)
		}
	}
	// Chỉ bỏ tiền tố là một từ trọn: "Tpx" không phải "TP", "Xã" một mình thành rỗng (không khớp với gì).
	for in, want := range map[string]string{"Tphcm": "tphcm", "Xã": "", "Phường Xã Đàn": "xa dan", "Thành phố": ""} {
		if got := locations.Normalize(in); got != want {
			t.Errorf("Normalize(%q) = %q, muốn %q", in, got, want)
		}
	}
}

// Ghép theo tên đã chuẩn hóa: tên rỗng không ghép; tên trùng không ghép (không đoán), trừ khi hai bên cùng số đơn vị trùng
// tên ("Xã Sơn Hà", "Xã Sơn Hạ") và tên đầy đủ (cả dấu, cả cấp) giống hệt; kết quả theo mã CRM.
func TestMatch(t *testing.T) {
	cases := []struct{ name, ours, theirs, want string }{
		{
			"tên trùng lệch số lượng, tên rỗng",
			"79:Thành phố Hồ Chí Minh;01:Thành phố Hà Nội;64:Tỉnh Gia Lai;50:Tỉnh Trùng Tên;51:Trùng Tên;60:Tỉnh Hai Bên;70:Xã",
			"HCM:TP. Hồ Chí Minh;HN:Hà Nội;GL:Tỉnh Gia Lai;TT:Trùng Tên;HB1:Hai Bên;HB2:Tỉnh Hai Ben;X:Phường",
			"01=HN:Hà Nội;64=GL:Tỉnh Gia Lai;79=HCM:TP. Hồ Chí Minh",
		},
		{
			"tên trùng, tên đầy đủ giống hệt",
			"1:Xã Sơn Hà;2:Xã Sơn Hạ;3:Xã Đồng Tiến;4:Phường Đông Tiến;5:Xã Ba Tơ;6:Xã Ba Tô;7:Xã Tân Phú",
			"A:xã  Sơn Hạ;B:Xã Sơn Hà;C:Phường Đông Tiến;C2:Đồng Tiến;D:Xa Ba To;E:Xã Tân Phú;F:Xã Tân Phú",
			"1=B:Xã Sơn Hà;2=A:xã  Sơn Hạ;4=C:Phường Đông Tiến",
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var ours []locations.Unit
			for u := range strings.SplitSeq(c.ours, ";") {
				code, name, _ := strings.Cut(u, ":")
				ours = append(ours, locations.Unit{Code: code, Name: name})
			}
			var theirs []locations.Remote
			for r := range strings.SplitSeq(c.theirs, ";") {
				code, name, _ := strings.Cut(r, ":")
				theirs = append(theirs, locations.Remote{Code: code, Name: name})
			}
			pairs, unmatched := locations.Match(ours, theirs)
			got := make([]string, len(pairs))
			for i, p := range pairs {
				got[i] = p.OurCode + "=" + p.CarrierCode + ":" + p.CarrierName
			}
			if strings.Join(got, ";") != c.want || unmatched != len(ours)-len(got) {
				t.Fatalf("Match = %q, chưa khớp %d; muốn %q", got, unmatched, c.want)
			}
		})
	}
}

// Danh mục nhà nước khớp với tên trong tệp SPX tự lập (cùng danh mục, đổi tên theo spx-ten-khac.csv): đủ mọi tỉnh, xã.
func TestMatch_NationalList(t *testing.T) {
	read := func(name string) [][]string {
		f, err := os.Open("../../../../../data/admin-units/" + name)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = f.Close() }()
		rows, err := csv.NewReader(f).ReadAll()
		if err != nil {
			t.Fatal(err)
		}
		return rows[1:]
	}
	spx := map[string]string{}
	for _, r := range read("spx-ten-khac.csv") {
		spx[r[0]] = r[1]
	}
	ours, theirs := map[string][]locations.Unit{}, map[string][]locations.Remote{}
	for _, r := range read("2026-12-27.csv") { // code, level, parent_code, name
		ours[r[2]] = append(ours[r[2]], locations.Unit{Code: r[0], Name: r[3]})
		theirs[r[2]] = append(theirs[r[2]], locations.Remote{Code: r[0], Name: cmp.Or(spx[r[0]], r[3])})
	}
	matched := 0
	for parent := range ours {
		pairs, _ := locations.Match(ours[parent], theirs[parent])
		for _, p := range pairs {
			if p.OurCode != p.CarrierCode {
				t.Errorf("ghép nhầm %+v", p)
			}
		}
		matched += len(pairs)
	}
	if want := 34 + 3321; matched != want {
		t.Fatalf("khớp %d, muốn %d", matched, want)
	}
}

// Quy luật của Match: mỗi mã CRM, mỗi mã hãng ghép tối đa một lần; hai tên của một cặp chuẩn hóa bằng nhau và khác
// rỗng; số cặp + số chưa khớp = số mã CRM.
func TestMatch_Properties(t *testing.T) {
	names := []string{"Ba Đình", "Ba Dinh", "Phường Ba Đình", "Hoàn Kiếm", "TP. Hoàn Kiếm", "Sài Gòn", "Xã", "", "Gia Lai"}
	rapid.Check(t, func(rt *rapid.T) {
		n := rapid.IntRange(0, 8).Draw(rt, "ours")
		ours := make([]locations.Unit, n)
		for i := range ours {
			ours[i] = locations.Unit{Code: fmt.Sprintf("O%02d", i), Name: rapid.SampledFrom(names).Draw(rt, "ourName")}
		}
		m := rapid.IntRange(0, 8).Draw(rt, "theirs")
		theirs := make([]locations.Remote, m)
		for i := range theirs {
			theirs[i] = locations.Remote{Code: fmt.Sprintf("C%02d", i), Name: rapid.SampledFrom(names).Draw(rt, "theirName")}
		}
		pairs, unmatched := locations.Match(ours, theirs)
		if len(pairs)+unmatched != n {
			rt.Fatalf("cặp %d + chưa khớp %d != %d", len(pairs), unmatched, n)
		}
		seenOur, seenTheir := map[string]bool{}, map[string]bool{}
		ourName := map[string]string{}
		for _, u := range ours {
			ourName[u.Code] = u.Name
		}
		for _, p := range pairs {
			if seenOur[p.OurCode] || seenTheir[p.CarrierCode] {
				rt.Fatalf("mã ghép hai lần: %+v", p)
			}
			seenOur[p.OurCode], seenTheir[p.CarrierCode] = true, true
			a, b := locations.Normalize(ourName[p.OurCode]), locations.Normalize(p.CarrierName)
			if a == "" || a != b {
				rt.Fatalf("cặp %+v: %q != %q", p, a, b)
			}
		}
	})
}

// Map tra theo (cấp, mã CRM); cấp khác hay mã không có → false.
func TestMap(t *testing.T) {
	m := locations.NewMap([]locations.Row{
		{Level: "province", OurCode: "79", CarrierCode: "HCM"}, {Level: "ward", OurCode: "26734", CarrierCode: "W9"},
	})
	if c, ok := m.Carrier("province", "79"); !ok || c != "HCM" {
		t.Errorf("tỉnh 79 = %q %v", c, ok)
	}
	if c, ok := m.Carrier("ward", "26734"); !ok || c != "W9" {
		t.Errorf("phường 26734 = %q %v", c, ok)
	}
	for _, k := range [][2]string{{"ward", "79"}, {"province", "26734"}, {"ward", "00000"}, {"", ""}} {
		if c, ok := m.Carrier(k[0], k[1]); ok {
			t.Errorf("Carrier(%q, %q) = %q, muốn không có", k[0], k[1], c)
		}
	}
	if _, ok := (locations.Map{}).Carrier("province", "79"); ok {
		t.Error("Map rỗng phải trả false")
	}
}
