package spx

import (
	"encoding/json"
	"strings"
	"testing"
)

// Vector của Guide "API authentication guide" (đọc 30/11/2026): app-id 100000, app-secret H25HY53GO4BA2GQ, timestamp
// 1677918414, random-num 926611981, thân đúng từng byte → chữ ký mong đợi.
func TestSignVector(t *testing.T) {
	body := []byte(`{"user_id":239404781503925,"user_secret":"85f0d570-a265-4d9d-857e-b30aa57c4fbe","service_type":1}`) // gitleaks:allow (vector công khai của tài liệu SPX, không phải khóa thật)
	const want = "97e21b23940e4ddc96fb4d2474f02425353d2b0e23aee384f3f94c3d0b9ba17d"
	if got := sign(100000, "H25HY53GO4BA2GQ", 1677918414, 926611981, body); got != want {
		t.Fatalf("sign = %s, muốn %s", got, want)
	}
	// Một byte khác (khoảng trắng) → chữ ký khác: phải ký đúng byte gửi đi.
	if got := sign(100000, "H25HY53GO4BA2GQ", 1677918414, 926611981, []byte(strings.Replace(string(body), ",", ", ", 1))); got == want {
		t.Fatal("thân khác một khoảng trắng mà chữ ký không đổi")
	}
}

// weightKg viết số gam nguyên thành kg thập phân, không qua số thực.
func TestWeightKg(t *testing.T) {
	for g, want := range map[int]string{700: "0.7", 1000: "1", 1: "0.001", 15000: "15", 1250: "1.25", 900: "0.9"} {
		if got := weightKg(g).String(); got != want {
			t.Errorf("weightKg(%d) = %s, muốn %s", g, got, want)
		}
	}
}

// money đổi số JSON của hãng sang đồng: số nguyên giữ nguyên, số lẻ làm tròn gần nhất; rỗng, không phải số → false.
func TestMoney(t *testing.T) {
	for in, want := range map[string]int64{"25000": 25000, "23.2": 23, "23.5": 24, "0": 0, "-5": -5} {
		if got, ok := money(json.Number(in)); !ok || got != want {
			t.Errorf("money(%s) = %d %v, muốn %d", in, got, ok, want)
		}
	}
	for _, in := range []string{"", "abc", "1e400"} {
		if _, ok := money(json.Number(in)); ok {
			t.Errorf("money(%q) phải false", in)
		}
	}
}

// Link tải của 5.1 chỉ được tải khi là https + host spx.vn / *.spx.vn, hoặc cùng host với base (chống SSRF).
func TestDownloadURLAllowed(t *testing.T) {
	for u, want := range map[string]bool{
		"https://uat.spx.vn/downloads/a.xlsx":       true,
		"https://spx.vn/downloads/a.xlsx":           true,
		"http://uat.spx.vn/downloads/a.xlsx":        false,
		"https://spx.vn.evil.com/a.xlsx":            false,
		"https://evilspx.vn/a.xlsx":                 false,
		"https://169.254.169.254/latest/meta-data/": false,
		"http://127.0.0.1:9/x":                      true, // cùng host base của test
		"http://127.0.0.1:10/x":                     false,
		"file:///etc/passwd":                        false,
	} {
		if got := downloadAllowed("http://127.0.0.1:9", u); got != want {
			t.Errorf("DownloadAllowed(%s) = %v, muốn %v", u, got, want)
		}
	}
}
