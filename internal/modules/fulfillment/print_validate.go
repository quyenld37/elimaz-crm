package fulfillment

import (
	_ "embed" // print_keywords.json
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
)

// Kiểm mẫu in shop tự soạn (plan cai-dat-may-chu, CD-3). Mẫu được điền dữ liệu khách rồi in, nên không được chứa mã
// chạy được hay thứ gì tải từ ngoài (địa chỉ ảnh kèm SĐT khách là lộ ra ngoài). Luật là danh sách được phép; sai thì từ
// chối kèm lý do, không tự sửa. Màn điền từ khóa bằng thay chuỗi (hàm fill của console), nên mẫu phải đúng cả trước và
// sau khi điền: từ khóa chỉ đứng ở chỗ chữ thường, thẻ đóng đủ, khối ẩn hiện bọc trọn thẻ, không dấu < hay ngoặc nhọn
// lẻ nào có thể ghép thành thẻ hoặc từ khóa mới khi một khối bị bỏ đi.

// Lỗi của mẫu in; chi tiết nằm trong *TemplateError.
var (
	// ErrTemplateUnsafe: mẫu có thẻ, thuộc tính, kiểu chữ ngoài danh sách được phép, hoặc HTML không đóng đủ.
	ErrTemplateUnsafe = errors.New("fulfillment: mẫu in có phần không được phép")
	// ErrTemplateKeyword: từ khóa lạ, sai kiểu, sai chỗ, hoặc khối không đóng.
	ErrTemplateKeyword = errors.New("fulfillment: mẫu in có từ khóa sai")
	// ErrTemplateTooLong: mẫu quá 100 KB.
	ErrTemplateTooLong = errors.New("fulfillment: mẫu in quá dài")
)

// TemplateError nêu chỗ sai của mẫu in: Kind là ErrTemplateUnsafe hoặc ErrTemplateKeyword; Detail là thẻ, thuộc tính hay
// đúng từ khóa sai.
type TemplateError struct {
	Kind   error
	Detail string
}

func (e *TemplateError) Error() string { return e.Kind.Error() + ": " + e.Detail }

// Unwrap cho errors.Is với Kind.
func (e *TemplateError) Unwrap() error { return e.Kind }

const (
	maxTemplateBytes = 100 * 1024
	maxImageBytes    = 50 * 1024
	maxDetailRunes   = 60
)

// Kiểu của từ khóa.
const (
	KeywordText  = "text"  // {{ten}}
	KeywordImage = "image" // {{{ten}}}, hình CRM tự vẽ
	KeywordList  = "list"  // {{#ten}}…{{/ten}}, lặp theo dòng
)

// Keyword là một từ khóa dùng được trên một loại phiếu. List khác rỗng: chỉ dùng được bên trong phần lặp đó.
type Keyword struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Group string `json:"group"`
	Type  string `json:"type"`
	List  string `json:"list"`
}

//go:embed print_keywords.json
var printKeywordsJSON []byte

// PrintKinds trả các loại phiếu sửa được mẫu, theo thứ tự của nút In đơn, rồi phiếu trả hàng, hóa đơn bán lẻ.
func PrintKinds() []string { return []string{"a4", "a5", "k80", "a4x4", "nhan", "tra", "hoadon"} }

// PrintKeywords trả từ khóa của loại phiếu kind (đúng bộ printData.ts của console đang cấp). Loại lạ →
// ErrSettingOutOfRange.
func PrintKeywords(kind string) ([]Keyword, error) {
	var sets []struct {
		Kinds    []string  `json:"kinds"`
		Keywords []Keyword `json:"keywords"`
	}
	if err := json.Unmarshal(printKeywordsJSON, &sets); err != nil {
		return nil, fmt.Errorf("đọc từ khóa mẫu in: %w", err)
	}
	for _, s := range sets {
		if slices.Contains(s.Kinds, kind) {
			return s.Keywords, nil
		}
	}
	return nil, &SettingOutOfRangeError{Field: "kind"}
}

const templateAttrShape = `[ \t\r\n]+[a-zA-Z]+=(?:"[^"<>{}]*"|'[^'<>{}]*'|[a-zA-Z0-9%.]+)`

var (
	// templateTag là hình dạng duy nhất được nhận của một thẻ mở: chặt hơn HTML để trình duyệt nào cũng đọc như nhau.
	templateTag  = regexp.MustCompile(`^<[a-zA-Z][a-zA-Z0-9]*(?:` + templateAttrShape + `)*[ \t\r\n]*/?>$`)
	templateAttr = regexp.MustCompile(templateAttrShape)
	templateEnd  = regexp.MustCompile(`^</[a-zA-Z][a-zA-Z0-9]*[ \t\r\n]*>$`)
	// templateWord: từ khóa hình, từ khóa chữ và đầu, cuối khối; nhánh cuối bắt mọi ngoặc nhọn còn lẻ.
	templateWord = regexp.MustCompile(`\{\{\{(\w+)\}\}\}|\{\{([#/]?)(\w+)\}\}|[{}]+`)

	attrClass  = regexp.MustCompile(`^[a-zA-Z0-9_ -]*$`)
	attrSpan   = regexp.MustCompile(`^[0-9]{1,2}$`)
	attrSize   = regexp.MustCompile(`^[0-9]{1,4}%?$`)
	attrImage  = regexp.MustCompile(`^data:image/(?:png|jpeg|webp);base64,([a-zA-Z0-9+/]+={0,2})$`)
	styleColor = regexp.MustCompile(`(?i)\b(?:rgb|hsl)a?\([0-9., %/]*\)`)
	// styleValue không có ngoặc tròn, gạch chéo, gạch ngược: không url(), không hàm, không chú thích, không escape CSS.
	styleValue = regexp.MustCompile(`^[a-zA-Z0-9#%.,"' \t\r\n+-]+$`)
)

// ValidateBody kiểm nội dung mẫu của loại phiếu kind. Sai → *TemplateError (ErrTemplateUnsafe, ErrTemplateKeyword) hoặc
// ErrTemplateTooLong; loại lạ → ErrSettingOutOfRange.
func ValidateBody(kind, body string) error {
	words, err := PrintKeywords(kind)
	if err != nil {
		return err
	}
	switch {
	case len(body) > maxTemplateBytes:
		return ErrTemplateTooLong
	case strings.TrimSpace(body) == "":
		return unsafeTemplate("mẫu trống")
	case !utf8.ValidString(body) || strings.ContainsFunc(body, isControl):
		return unsafeTemplate("ký tự điều khiển")
	}
	s := templateScan{words: make(map[string]Keyword, len(words))}
	for _, w := range words {
		s.words[w.Key] = w
	}
	return s.run(body)
}

func unsafeTemplate(detail string) error { return templateError(ErrTemplateUnsafe, detail) }

func templateError(kind error, detail string) error {
	if r := []rune(detail); len(r) > maxDetailRunes {
		detail = string(r[:maxDetailRunes]) + "…"
	}
	return &TemplateError{Kind: kind, Detail: detail}
}

func isControl(r rune) bool { return (r < ' ' && r != '\t' && r != '\n' && r != '\r') || r == 0x7f }

// templateOpen là một thẻ hoặc một khối {{#…}} đang mở.
type templateOpen struct {
	name  string
	block bool
}

// templateScan đi qua mẫu một lượt; thẻ và khối nằm chung một ngăn xếp nên không cắt ngang nhau.
type templateScan struct {
	words map[string]Keyword
	open  []templateOpen
}

func (s *templateScan) run(body string) error {
	z := html.NewTokenizer(strings.NewReader(body))
	read := 0
	for {
		tt := z.Next()
		if tt == html.ErrorToken {
			break
		}
		raw := string(z.Raw())
		read += len(raw)
		var err error
		switch tt {
		case html.TextToken:
			err = s.text(raw)
		case html.StartTagToken, html.SelfClosingTagToken:
			err = s.startTag(z, raw)
		case html.EndTagToken:
			err = s.endTag(z, raw)
		default: // chú thích, doctype, <?…>, </>
			err = unsafeTemplate(raw)
		}
		if err != nil {
			return err
		}
	}
	// Thẻ dở ở cuối mẫu bị bộ đọc bỏ qua mà không báo.
	if !errors.Is(z.Err(), io.EOF) || read != len(body) {
		return unsafeTemplate(body[read:])
	}
	if n := len(s.open); n > 0 {
		return s.open[n-1].notClosed()
	}
	return nil
}

func (o templateOpen) notClosed() error {
	if o.block {
		return templateError(ErrTemplateKeyword, o.name)
	}
	return unsafeTemplate("<" + o.name + "> chưa đóng")
}

func (s *templateScan) startTag(z *html.Tokenizer, raw string) error {
	b, more := z.TagName()
	name := string(b)
	if !templateTagAllowed(name) {
		return unsafeTemplate("<" + name + ">")
	}
	attrs := 0
	for ; more; attrs++ {
		var k, v []byte
		k, v, more = z.TagAttr()
		if err := checkTemplateAttr(string(k), string(v)); err != nil {
			return err
		}
	}
	// Bộ đọc âm thầm bỏ thuộc tính lặp lại nên đếm trên chữ gốc.
	if !templateTag.MatchString(raw) || len(templateAttr.FindAllString(raw, -1)) != attrs {
		return unsafeTemplate(raw)
	}
	switch void := name == "br" || name == "hr" || name == "img"; {
	case void:
		return nil
	case strings.HasSuffix(raw, "/>"): // trình duyệt coi là thẻ mở
		return unsafeTemplate(raw)
	}
	s.open = append(s.open, templateOpen{name: name})
	return nil
}

func (s *templateScan) endTag(z *html.Tokenizer, raw string) error {
	b, _ := z.TagName()
	name, n := string(b), len(s.open)
	switch {
	case !templateEnd.MatchString(raw) || n == 0:
		return unsafeTemplate(raw)
	case s.open[n-1] != templateOpen{name: name}:
		return s.open[n-1].notClosed()
	}
	s.open = s.open[:n-1]
	return nil
}

// text kiểm một đoạn chữ giữa hai thẻ. Đoạn nằm thẳng trong khung bảng chỉ được có khoảng trắng và đầu, cuối khối: chữ
// ở đó bị trình duyệt đẩy ra ngoài bảng.
func (s *templateScan) text(raw string) error {
	if i := strings.IndexByte(raw, '<'); i >= 0 {
		return unsafeTemplate(raw[i:])
	}
	at := 0
	for _, m := range templateWord.FindAllStringSubmatchIndex(raw, -1) {
		if err := s.plain(raw[at:m[0]]); err != nil {
			return err
		}
		at = m[1]
		group := func(i int) string {
			if m[2*i] < 0 {
				return ""
			}
			return raw[m[2*i]:m[2*i+1]]
		}
		var err error
		switch {
		case group(1) != "":
			err = s.word(group(1), KeywordImage, raw[m[0]:m[1]])
		case group(3) == "":
			err = templateError(ErrTemplateKeyword, raw[m[0]:m[1]])
		case group(2) == "":
			err = s.word(group(3), KeywordText, raw[m[0]:m[1]])
		case group(2) == "#":
			err = s.openBlock(group(3))
		default:
			err = s.closeBlock(group(3))
		}
		if err != nil {
			return err
		}
	}
	return s.plain(raw[at:])
}

func (s *templateScan) plain(text string) error {
	if text = strings.TrimSpace(text); text == "" {
		return nil
	}
	for _, o := range slices.Backward(s.open) {
		if o.block {
			continue
		}
		if slices.Contains([]string{"table", "thead", "tbody", "tr"}, o.name) {
			return unsafeTemplate("chữ nằm ngoài ô trong <" + o.name + ">: " + text)
		}
		break
	}
	return nil
}

// known trả từ khóa name khi loại phiếu có nó và chỗ đang đứng dùng được.
func (s *templateScan) known(name string) (Keyword, error) {
	w, ok := s.words[name]
	if !ok || w.List != "" && !slices.Contains(s.open, templateOpen{name: w.List, block: true}) {
		return Keyword{}, templateError(ErrTemplateKeyword, name)
	}
	return w, nil
}

func (s *templateScan) word(name, kind, raw string) error {
	w, err := s.known(name)
	if err != nil {
		return err
	}
	if w.Type != kind {
		return templateError(ErrTemplateKeyword, name)
	}
	return s.plain(raw)
}

func (s *templateScan) openBlock(name string) error {
	if _, err := s.known(name); err != nil {
		return err
	}
	o := templateOpen{name: name, block: true}
	if slices.Contains(s.open, o) { // màn đóng khối ở {{/ten}} đầu tiên: lồng cùng tên là vỡ
		return templateError(ErrTemplateKeyword, name)
	}
	s.open = append(s.open, o)
	return nil
}

func (s *templateScan) closeBlock(name string) error {
	n := len(s.open)
	switch {
	case n == 0:
		return templateError(ErrTemplateKeyword, name)
	case s.open[n-1] != templateOpen{name: name, block: true}:
		return s.open[n-1].notClosed()
	}
	s.open = s.open[:n-1]
	return nil
}

func templateTagAllowed(name string) bool {
	switch name {
	case "section", "div", "span", "p", "br", "hr", "b", "strong", "i", "em", "u", "s", "h1", "h2", "h3", "h4",
		"ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td", "img":
		return true
	}
	return false
}

// checkTemplateAttr kiểm một thuộc tính; val đã giải mã thực thể HTML.
func checkTemplateAttr(name, val string) error {
	ok := false
	switch name {
	case "style":
		return checkTemplateStyle(val)
	case "alt":
		ok = true
	case "class":
		ok = attrClass.MatchString(val)
	case "colspan", "rowspan":
		ok = attrSpan.MatchString(val)
	case "width", "height":
		ok = attrSize.MatchString(val)
	case "src":
		m := attrImage.FindStringSubmatch(val)
		if m == nil {
			break
		}
		img, err := base64.StdEncoding.DecodeString(m[1])
		if err == nil && len(img) > maxImageBytes {
			return unsafeTemplate("ảnh quá 50 KB")
		}
		ok = err == nil
	default:
		return unsafeTemplate(name)
	}
	if !ok || strings.ContainsAny(val, "{}") {
		return unsafeTemplate(name + "=" + val)
	}
	return nil
}

func checkTemplateStyle(style string) error {
	for decl := range strings.SplitSeq(style, ";") {
		if strings.TrimSpace(decl) == "" {
			continue
		}
		prop, val, _ := strings.Cut(decl, ":")
		prop = strings.ToLower(strings.TrimSpace(prop))
		// Màu bỏ ra thay bằng khoảng trắng để phần hai bên không ghép thành tên hàm.
		if !templateStyleAllowed(prop) || !styleValue.MatchString(styleColor.ReplaceAllString(val, " ")) {
			return unsafeTemplate("style " + strings.TrimSpace(decl))
		}
	}
	return nil
}

// templateStyleAllowed: chữ, màu, canh lề, viền, khoảng cách, kích thước.
func templateStyleAllowed(prop string) bool {
	switch prop {
	case "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "white-space",
		"word-break", "overflow-wrap", "text-transform", "text-indent", "text-decoration", "text-decoration-line",
		"color", "background-color", "text-align", "vertical-align",
		"border", "border-top", "border-right", "border-bottom", "border-left", "border-width", "border-style",
		"border-color", "border-radius", "border-collapse", "border-spacing",
		"margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
		"padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
		"width", "height", "min-width", "min-height", "max-width", "max-height":
		return true
	}
	return false
}
