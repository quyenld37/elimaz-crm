package nhanh_test

import (
	"encoding/json"
	"regexp"
	"strings"
	"testing"
	"unicode/utf8"

	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/adapters/nhanh"
)

// Quy luật cho các lỗi nhập Nhanh đã sửa 15–16/12 (mô tả còn HTML, câu bị ngắt ở thẻ trong dòng, SKU có dấu thành "-"):
// với mọi mô tả HTML sinh ngẫu nhiên từ khối và thẻ trong dòng, mô tả nhập vào không còn thẻ, không còn &amp;, không
// có dòng trống hay khoảng trắng đầu cuối, tối đa 1.000 ký tự, và mỗi khối là đúng một dòng (thẻ trong dòng không cắt câu).
func TestBuildDrafts_DescriptionProperties(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(t *rapid.T) {
		blocks := rapid.SliceOfN(htmlBlock(), 1, 8).Draw(t, "blocks")
		wrapper := rapid.SampledFrom([]string{"p", "li", "h3", "div"}).Draw(t, "block")
		var src strings.Builder
		for _, b := range blocks {
			src.WriteString("<" + wrapper + ">" + b + "</" + wrapper + ">\n")
		}
		desc, _ := json.Marshal(src.String())
		got := nhanh.BuildDrafts([]nhanh.Product{{
			ID:     1,
			List:   json.RawMessage(`{"id":1,"code":"M1","name":"Mẫu"}`),
			Detail: json.RawMessage(`{"id":1,"name":"Mẫu","description":` + string(desc) + `}`),
		}})[0].Description
		checkDescription(t, got, len(blocks))
	})
}

// htmlBlock: nội dung một khối, 1–6 từ, mỗi từ có thể bọc trong một thẻ trong dòng.
func htmlBlock() *rapid.Generator[string] {
	words := []string{"Chất", "liệu", "tơ", "Hàn", "&amp;", "mềm", "Đứng", "form", "100%", "co giãn"}
	inline := []string{"span", "strong", "em", "b", "i"}
	return rapid.Custom(func(t *rapid.T) string {
		n := rapid.IntRange(1, 6).Draw(t, "n")
		var b strings.Builder
		for i := range n {
			w := rapid.SampledFrom(words).Draw(t, "w")
			if rapid.Bool().Draw(t, "wrap") {
				tag := rapid.SampledFrom(inline).Draw(t, "tag")
				w = "<" + tag + ">" + w + "</" + tag + ">"
			}
			if i > 0 {
				b.WriteString(" ")
			}
			b.WriteString(w)
		}
		return b.String()
	})
}

// checkDescription: các quy luật của mô tả nhập vào (xem chú thích TestBuildDrafts_DescriptionProperties).
func checkDescription(t *rapid.T, got string, blocks int) {
	if strings.ContainsAny(got, "<>") || strings.Contains(got, "&amp;") {
		t.Fatalf("còn thẻ hay ký tự mã hóa: %q", got)
	}
	if utf8.RuneCountInString(got) > 1000 {
		t.Fatalf("quá 1.000 ký tự: %d", utf8.RuneCountInString(got))
	}
	lines := strings.Split(got, "\n")
	for _, l := range lines {
		if l == "" || strings.TrimSpace(l) != l {
			t.Fatalf("dòng trống hay thừa khoảng trắng: %q", got)
		}
	}
	if utf8.RuneCountInString(got) < 1000 && len(lines) != blocks {
		t.Fatalf("%d khối thành %d dòng (thẻ trong dòng cắt câu?): %q", blocks, len(lines), got)
	}
}

var codeShape = regexp.MustCompile(`^[A-Z0-9][A-Z0-9._-]{0,63}$`)

// Mã mẫu từ Nhanh, có dấu, khoảng trắng, ký tự lạ: luôn hợp khuôn mã của CRM (chữ hoa không dấu, số, . _ -, ≤ 64), và
// chữ có dấu thành chữ không dấu (Đ → D), không bao giờ mất thành "-" (lỗi …--EN-S ngày 15/12).
func TestBuildDrafts_CodeProperties(t *testing.T) {
	t.Parallel()
	pieces := []string{"ECV26.001", "Đen", "Xám Nhạt", "Đỏ đô", "áo", "S", "XL", " ", "-", "_", "#", "/", "Ơ", "ư"}
	rapid.Check(t, func(t *rapid.T) {
		parts := rapid.SliceOfN(rapid.SampledFrom(pieces), 1, 6).Draw(t, "parts")
		raw := strings.Join(parts, "")
		if strings.Trim(raw, " -_#/") == "" {
			return // chỉ ký tự lạ: mã lấy từ mã Nhanh, ca riêng ở TestBuildDrafts_CodeShape
		}
		code, _ := json.Marshal(raw)
		got := nhanh.BuildDrafts([]nhanh.Product{{ID: 7, List: json.RawMessage(`{"id":7,"code":` + string(code) + `}`)}})[0].Code
		if !codeShape.MatchString(got) {
			t.Fatalf("mã %q từ %q không hợp khuôn", got, raw)
		}
		for _, w := range []string{"Đen", "Đỏ"} {
			if strings.Contains(raw, w) && !strings.Contains(got, "D") {
				t.Fatalf("chữ Đ mất: %q → %q", raw, got)
			}
		}
	})
}
