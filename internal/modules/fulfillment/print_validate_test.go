package fulfillment_test

import (
	"encoding/base64"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// defaultBody đọc mẫu gốc của kind, chép nguyên từ printTemplates.ts của console.
func defaultBody(t testing.TB, kind string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", "print", kind+".html"))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// Cả 7 mẫu gốc phải lưu được, và mỗi loại phiếu có bộ từ khóa.
func TestValidateBody_Accepts(t *testing.T) {
	t.Parallel()
	kinds := fulfillment.PrintKinds()
	if len(kinds) != 7 {
		t.Fatalf("mong 7 loại phiếu, có %v", kinds)
	}
	for _, kind := range kinds {
		if err := fulfillment.ValidateBody(kind, defaultBody(t, kind)); err != nil {
			t.Errorf("mẫu gốc %s: %v", kind, err)
		}
		if kws, err := fulfillment.PrintKeywords(kind); err != nil || len(kws) == 0 {
			t.Errorf("từ khóa của %s: %d, %v", kind, len(kws), err)
		}
	}
	png := base64.StdEncoding.EncodeToString(make([]byte, 50*1024))
	for name, body := range map[string]string{
		"kiểu chữ của ô soạn":     `<p style="font-family: &quot;Be Vietnam Pro&quot;, Arial; color: rgb(255, 0, 0); text-align: center;">Chào</p>`,
		"viền, khoảng cách":       `<div style="border:.3mm solid black;padding:2mm 3mm;margin-top:-1mm;width:50%">x</div>`,
		"ảnh nhúng đúng 50 KB":    `<img src="data:image/png;base64,` + png + `" alt="Logo A&amp;B" width="40" height="20">`,
		"ô gộp, viết hoa":         `<TABLE><tr><TD colspan=2 rowspan='1'>x</td></tr></TABLE>`,
		"thẻ rỗng tự đóng":        `<hr/><br />a`,
		"chữ mã hóa thành <":      `<p>&lt;script&gt; &#123;&#123;ten&#125;&#125; 5 > 3 & 2</p>`,
		"hình trong khối ẩn":      `{{#maQR}}<div class="qr">{{{maQR}}}</div>{{/maQR}}`,
		"khối hiện trong lặp":     `{{#sanPham}}{{#ma}}[{{ma}}] {{/ma}}{{ten}} {{maDon}}{{/sanPham}}`,
		"javascript: là chữ in":   `<p>javascript:alert(1)</p>`,
		"khoảng trắng trong bảng": "<table>\n <tbody>\r\n\t<tr> <td>x</td> </tr></tbody></table>",
	} {
		if err := fulfillment.ValidateBody("a5", body); err != nil {
			t.Errorf("%s phải nhận: %v", name, err)
		}
	}
}

// unsafeTags là mẫu có thẻ, chú thích, ký tự không được phép hoặc HTML không đóng đủ.
func unsafeTags() map[string]string {
	return map[string]string{
		"script":                   `<p>a</p><script>alert(1)</script>`,
		"script hoa thường":        `<ScRiPt>alert(1)</sCrIpT>`,
		"script không đóng":        `<script`,
		"iframe":                   `<iframe src="https://evil.test"></iframe>`,
		"svg":                      `<svg><circle/></svg>`,
		"math":                     `<math><mi>x</mi></math>`,
		"thẻ style":                `<style>*{display:none}</style>`,
		"link":                     `<link rel="stylesheet" href="//evil.test">`,
		"meta":                     `<meta http-equiv="refresh" content="0;url=//evil.test">`,
		"base":                     `<base href="//evil.test">`,
		"form":                     `<form action="//evil.test"><input name="a"></form>`,
		"a":                        `<a href="//evil.test">x</a>`,
		"body":                     `<body background="//evil.test">`,
		"textarea":                 `<textarea><img></textarea>`,
		"noscript":                 `<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>`,
		"template":                 `<template><p>a</p></template>`,
		"chú thích":                `<!-- a -->`,
		"chú thích hỏng":           `<!--><img src=x onerror=alert(1)>-->`,
		"chú thích điều kiện":      `<!--[if IE]><p>a</p><![endif]-->`,
		"doctype":                  `<!DOCTYPE html><p>a</p>`,
		"cdata":                    `<![CDATA[<p>a</p>]]>`,
		"lệnh xử lý":               `<?xml version="1.0"?><p>a</p>`,
		"thẻ đóng rỗng":            `<p>a</p></>`,
		"thẻ dở cuối mẫu":          `<p>a</p><img src="https://evil.test/`,
		"thẻ đóng dở":              `<p>a</p`,
		"dấu < lẻ":                 `<p>a < b</p>`,
		"dấu < cuối mẫu":           `<p>a</p><`,
		"thẻ ghép sau khi bỏ khối": `<{{#ghiChu}}a{{/ghiChu}}script>alert(1)</p>`,
		"thẻ chưa đóng":            `<div><b>a</div>`,
		"thẻ mở tới hết mẫu":       `<div>a`,
		"thẻ đóng thừa":            `a</section>`,
		"thẻ thường tự đóng":       `<div/>a`,
		"br đóng":                  `a</br>`,
		"khối cắt ngang thẻ":       `{{#ghiChu}}<div>{{/ghiChu}}a</div>`,
		"chữ nằm thẳng trong bảng": `<table>chào<tbody></tbody></table>`,
		"từ khóa thẳng trong hàng": `<table><tr>{{tenKhach}}</tr></table>`,
		"ký tự NUL":                "<p>a\x00</p>",
		"ký tự điều khiển":         "<img\x0conerror=alert(1)>",
		"UTF-8 hỏng":               "<p>\xff</p>",
		"mẫu trống":                " \n ",
	}
}

// unsafeAttrs là mẫu có thuộc tính, kiểu chữ, địa chỉ ảnh không được phép, hay từ khóa đặt trong thẻ.
func unsafeAttrs() map[string]string {
	big := base64.StdEncoding.EncodeToString(make([]byte, 50*1024+1))
	return map[string]string{
		"onerror":                   `<img src="data:image/png;base64,AAAA" onerror="alert(1)">`,
		"onclick hoa":               `<div ONCLICK="x()">a</div>`,
		"thuộc tính dính nhau":      `<img alt="a"onerror="alert(1)">`,
		"dấu gạch thay cách":        `<img/onerror=alert(1)>`,
		"javascript trong src":      `<img src="javascript:alert(1)">`,
		"javascript mã hóa":         `<img src="&#106;ava&#x73;cript&colon;alert(1)">`,
		"ảnh ngoài":                 `<img src="https://evil.test/a.png">`,
		"ảnh ngoài không giao thức": `<img src="//evil.test/a.png">`,
		"ảnh svg":                   `<img src="data:image/svg+xml;base64,AAAA">`,
		"ảnh html":                  `<img src="data:text/html;base64,AAAA">`,
		"ảnh không base64":          `<img src="data:image/png,AAAA">`,
		"ảnh base64 hỏng":           `<img src="data:image/png;base64,AAAAA">`,
		"ảnh quá 50 KB":             `<img src="data:image/png;base64,` + big + `">`,
		"src lặp, cái sau xấu":      `<img src="data:image/png;base64,AAAA" src="https://evil.test/">`,
		"srcset":                    `<img srcset="https://evil.test/a.png 1x">`,
		"style url":                 `<div style="background:url(https://evil.test/a)">a</div>`,
		"style url ở thuộc tính được phép": `<div style="color:url(https://evil.test/a)">a</div>`,
		"style url escape CSS":             `<div style="color:\75rl(https://evil.test/a)">a</div>`,
		"style url mã hóa HTML":            `<div style="color:&#117;rl&lpar;//evil.test&rpar;">a</div>`,
		"style url chèn chú thích":         `<div style="color:u/**/rl(//evil.test)">a</div>`,
		"style url bọc màu":                `<div style="color:urgb(1,2,3)rl(//evil.test)">a</div>`,
		"style image-set":                  `<div style="color:image-set('//evil.test' 1x)">a</div>`,
		"style @import":                    `<div style="@import '//evil.test'">a</div>`,
		"style expression":                 `<div style="width:expression(alert(1))">a</div>`,
		"style position":                   `<div style="position:fixed">a</div>`,
		"style biến":                       `<div style="--a:1px">a</div>`,
		"style ngoặc nhọn":                 `<div style="color:red}body{color:blue">a</div>`,
		"nền bảng":                         `<table background="//evil.test"></table>`,
		"id":                               `<p id="a">x</p>`,
		"thẻ đóng có thuộc tính":           `<p>a</p class="x">`,
		"từ khóa trong style":              `<div style="color:{{tenKhach}}">a</div>`,
		"từ khóa trong style mã hóa":       `<div style="color:&#123;&#123;tenKhach}}">a</div>`,
		"từ khóa trong src":                `<img src="{{maDon}}">`,
		"từ khóa trong class":              `<div class="{{maDon}}">a</div>`,
		"từ khóa trong class trần":         `<div class={{tenKhach}}>a</div>`,
		"từ khóa trong alt":                `<img alt="{{tenKhach}}">`,
		"từ khóa ở thuộc tính lặp":         `<b class="x" class={{tenKhach}}>a</b>`,
		"từ khóa làm thuộc tính":           `<div {{tenKhach}}>a</div>`,
		"từ khóa ở thẻ đóng":               `<div>a</div {{tenKhach}}>`,
		"colspan chữ":                      `<table><tr><td colspan="x">a</td></tr></table>`,
		"width lạ":                         `<img width="calc(1px)">`,
	}
}

func TestValidateBody_Rejects(t *testing.T) {
	t.Parallel()
	cases := unsafeTags()
	maps.Copy(cases, unsafeAttrs())
	if len(cases) < 80 {
		t.Fatalf("chỉ có %d ca từ chối; trùng tên hay mất ca?", len(cases))
	}
	for name, body := range cases {
		err := fulfillment.ValidateBody("a5", body)
		if !errors.Is(err, fulfillment.ErrTemplateUnsafe) {
			t.Errorf("%s phải bị từ chối bằng ErrTemplateUnsafe, có %v", name, err)
			continue
		}
		if e, ok := errors.AsType[*fulfillment.TemplateError](err); !ok || e.Detail == "" {
			t.Errorf("%s: lỗi không nêu lý do: %v", name, err)
		}
	}
	for _, body := range []string{strings.Repeat("a", 100*1024+1), "<script>" + strings.Repeat("ộ", 50*1024)} {
		if err := fulfillment.ValidateBody("a5", body); !errors.Is(err, fulfillment.ErrTemplateTooLong) {
			t.Errorf("mẫu %d byte: %v", len(body), err)
		}
	}
	if err := fulfillment.ValidateBody("a5", strings.Repeat("a", 100*1024)); err != nil {
		t.Errorf("mẫu đúng 100 KB phải nhận: %v", err)
	}
	if err := fulfillment.ValidateBody("la", "a"); !errors.Is(err, fulfillment.ErrSettingOutOfRange) {
		t.Errorf("loại phiếu lạ: %v", err)
	}
}

func TestValidateBody_Keyword(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ kind, body, word string }{
		{"a5", `<p>{{tenn}}</p>`, "tenn"},
		{"a5", `<p>{{#sanPham}}{{ten}}</p>`, "sanPham"},
		{"a5", `{{#sanPham}}{{ten}}`, "sanPham"},
		{"a5", `{{ten}}{{/sanPham}}`, "ten"},
		{"a5", `{{/sanPham}}`, "sanPham"},
		{"a5", `{{#ghiChu}}{{#maDon}}a{{/ghiChu}}{{/maDon}}`, "maDon"},
		{"a5", `{{#ghiChu}}{{#ghiChu}}a{{/ghiChu}}{{/ghiChu}}`, "ghiChu"},
		// Chữ của khách không được chèn kiểu hình (không lọc HTML).
		{"a5", `{{{tenKhach}}}`, "tenKhach"},
		{"a5", `{{#sanPham}}{{{ten}}}{{/sanPham}}`, "ten"},
		// Bỏ khối ghiChu đi thì hai dấu ngoặc còn lại ghép thành {{{tenKhach}}}.
		{"a5", `{{{#ghiChu}}a{{/ghiChu}}{{tenKhach}}}`, "{{{"},
		{"a5", `{{{{maQR}}}}`, "{{{{"},
		{"a5", `{{tenKhach}}}`, "}"},
		{"a5", `{{ tenKhach }}`, "{{"},
		{"a5", `{`, "{"},
		{"a5", `{{maQR}}`, "maQR"},
		{"a5", `{{sanPham}}`, "sanPham"},
		{"a5", `{{ten}}`, "ten"}, // từ khóa của dòng hàng, đứng ngoài phần lặp
		{"a5", `{{maPhieu}}`, "maPhieu"},
		{"tra", `{{maVanDon}}`, "maVanDon"},
	} {
		err := fulfillment.ValidateBody(c.kind, c.body)
		e, ok := errors.AsType[*fulfillment.TemplateError](err)
		if !ok || !errors.Is(err, fulfillment.ErrTemplateKeyword) || e.Detail != c.word {
			t.Errorf("%s %q: mong ErrTemplateKeyword nêu %q, có %v", c.kind, c.body, c.word, err)
		}
	}
}

var (
	fillSection = regexp.MustCompile(`\{\{#(\w+)\}\}`)
	fillKeyword = regexp.MustCompile(`\{\{\{(\w+)\}\}\}|\{\{(\w+)\}\}`)
)

// fillTemplate làm như hàm fill của màn (printTemplates.ts), với mọi từ khóa chữ là value, mọi hình là svg, danh sách
// lặp rows lần: thứ thật sự đem in, dùng để thử giá trị xấu khách nhập.
func fillTemplate(tpl, value string, rows int, isList func(string) bool) string {
	escaped := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;", "'", "&#39;", "{", "&#123;").Replace(value)
	var out strings.Builder
	for {
		m := fillSection.FindStringSubmatchIndex(tpl)
		if m == nil {
			break
		}
		name := tpl[m[2]:m[3]]
		inner, rest, ok := strings.Cut(tpl[m[1]:], "{{/"+name+"}}")
		if !ok { // không đóng: màn để nguyên
			out.WriteString(tpl[:m[1]])
			tpl = tpl[m[1]:]
			continue
		}
		out.WriteString(tpl[:m[0]])
		n := rows
		if !isList(name) {
			n = min(len(value), 1)
		}
		for range n {
			out.WriteString(fillTemplate(inner, value, rows, isList))
		}
		tpl = rest
	}
	out.WriteString(tpl)
	return fillKeyword.ReplaceAllStringFunc(out.String(), func(k string) string {
		if strings.HasPrefix(k, "{{{") {
			if slices.Contains([]string{"{{{maVach}}}", "{{{maVachDon}}}", "{{{maQR}}}"}, k) {
				return "<svg></svg>"
			}
			return value // chèn không lọc
		}
		return escaped
	})
}

// checkPrinted phân tích s như trình duyệt làm với thân trang và đòi chỉ có thẻ, thuộc tính được phép (thêm svg của mã
// vạch, mã QR), không chú thích, không đường dẫn ngoài.
func checkPrinted(t *testing.T, s string) {
	t.Helper()
	nodes, err := html.ParseFragment(strings.NewReader(s), &html.Node{Type: html.ElementNode, DataAtom: atom.Body, Data: "body"})
	if err != nil {
		return // lồng quá 512 tầng: không có cây để kiểm
	}
	tags := strings.Fields("section div span p br hr b strong i em u s h1 h2 h3 h4 ul ol li table thead tbody tr th td img svg")
	attrs := strings.Fields("class style colspan rowspan src alt width height")
	var walk func(n *html.Node)
	walk = func(n *html.Node) {
		switch {
		case n.Type == html.ElementNode && !slices.Contains(tags, n.Data):
			t.Fatalf("còn thẻ %q trong %q", n.Data, s)
		case n.Type != html.ElementNode && n.Type != html.TextNode:
			t.Fatalf("còn nút loại %d trong %q", n.Type, s)
		}
		for _, a := range n.Attr {
			switch {
			case !slices.Contains(attrs, a.Key):
				t.Fatalf("còn thuộc tính %q trong %q", a.Key, s)
			case a.Key == "src" && !strings.HasPrefix(a.Val, "data:image/"):
				t.Fatalf("còn src %q", a.Val)
			case a.Key == "style" && (strings.ContainsAny(a.Val, `\@{}<>*/`) || strings.Contains(strings.ToLower(a.Val), "url")):
				t.Fatalf("còn style %q", a.Val)
			}
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
	}
	for _, n := range nodes {
		walk(n)
	}
}

// FuzzValidateBody kiểm: không hoảng; mẫu đã nhận thì sau khi điền giá trị xấu nhất (kể cả khối bị bỏ, lặp nhiều lần) vẫn
// chỉ có thẻ và thuộc tính trong danh sách.
func FuzzValidateBody(f *testing.F) {
	for _, kind := range fulfillment.PrintKinds() {
		f.Add(defaultBody(f, kind))
	}
	for _, s := range []string{
		`<img src="data:image/png;base64,AAAA" alt="a">`, `<div style="color:rgb(1,2,3);font-size:3mm">{{tenKhach}}</div>`,
		`<{{#ghiChu}}a{{/ghiChu}}script>`, `{{{#ghiChu}}a{{/ghiChu}}{{tenKhach}}}`, `<b class={{tenKhach}}>a</b>`,
		`<table><tr><td>{{#sanPham}}{{ten}}{{/sanPham}}</td></tr></table>`, `<!--><p>-->`, `&{{sdt}};`,
	} {
		f.Add(s)
	}
	isList := func(k string) bool { return k == "sanPham" }
	f.Fuzz(func(t *testing.T, body string) {
		if len(body) > 4096 || fulfillment.ValidateBody("a5", body) != nil {
			return
		}
		checkPrinted(t, body)
		for _, value := range []string{
			"", `<script>alert(1)</script>`, `" onerror="alert(1)`, `x onerror=alert(1)`, `red;background:url(//evil.test)`,
			`{{{tenKhach}}}`, `lt;script`, `-->`,
		} {
			for _, rows := range []int{0, 2} {
				checkPrinted(t, fillTemplate(body, value, rows, isList))
			}
		}
	})
}
