package httpapi

import (
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"elimaz.com.vn/crm/internal/platform/logging"
)

// errBadJSON: câu trả lời không phải JSON hợp lệ nên không biết chỗ nào là SĐT.
var errBadJSON = errors.New("httpapi: câu trả lời không phải JSON hợp lệ")

// maskJSON che SĐT trong thân JSON raw: chuỗi ở trường SĐT, và value của danh tính khách ({kind, value}). Chỉ thay đúng các
// chuỗi đó; thứ tự khóa, số, khoảng trắng còn lại giữ nguyên từng byte. Không có gì phải che thì trả chính raw.
func maskJSON(raw []byte) ([]byte, error) {
	if !json.Valid(raw) { // cả dữ liệu thừa sau giá trị đầu
		return nil, errBadJSON
	}
	m := phoneMasker{raw: raw, dec: json.NewDecoder(bytes.NewReader(raw))}
	m.dec.UseNumber()
	if _, err := m.value(nil); err != nil {
		return nil, err
	}
	return m.apply()
}

// jsonString là một chuỗi trong thân: chữ đã giải mã và vị trí byte của nó, kể cả hai dấu nháy.
type jsonString struct {
	text       string
	start, end int
}

// phoneMasker đi qua thân JSON theo token, ghi lại các chuỗi phải thay (text là chữ mới).
type phoneMasker struct {
	raw   []byte
	dec   *json.Decoder
	edits []jsonString
}

// next đọc một token; chuỗi thì trả kèm vị trí, token khác trả nil.
func (m *phoneMasker) next() (json.Token, *jsonString, error) {
	from := int(m.dec.InputOffset())
	tok, err := m.dec.Token()
	if err != nil {
		return nil, nil, fmt.Errorf("đọc JSON: %w", err)
	}
	text, ok := tok.(string)
	if !ok {
		return tok, nil, nil
	}
	end := int(m.dec.InputOffset())
	// Giữa hai token chỉ có khoảng trắng, dấu phẩy, dấu hai chấm.
	start := from + bytes.IndexByte(m.raw[from:end], '"')
	return tok, &jsonString{text: text, start: start, end: end}, nil
}

// value đọc trọn một giá trị; change khác nil thì đổi mọi chuỗi trong đó. Giá trị là chuỗi thì trả lại chuỗi đó.
func (m *phoneMasker) value(change func(string) string) (*jsonString, error) {
	tok, s, err := m.next()
	switch {
	case err != nil:
		return nil, err
	case s != nil:
		if change != nil {
			m.replace(*s, change(s.text))
		}
		return s, nil
	case tok == json.Delim('['):
		return nil, m.array(change)
	case tok == json.Delim('{'):
		return nil, m.object(change)
	}
	return nil, nil // số, true, false, null: không phải chuỗi, không lỗi
}

func (m *phoneMasker) array(change func(string) string) error {
	for m.dec.More() {
		if _, err := m.value(change); err != nil {
			return err
		}
	}
	_, _, err := m.next() // ]
	return err
}

func (m *phoneMasker) object(change func(string) string) error {
	var kind string
	var values []jsonString
	for m.dec.More() {
		_, name, err := m.next()
		if err != nil {
			return err
		}
		s, err := m.value(fieldChange(name.text, change))
		if err != nil {
			return err
		}
		switch {
		case s == nil || change != nil:
		case name.text == "kind":
			kind = s.text
		case name.text == "value":
			values = append(values, *s)
		}
	}
	for _, s := range values {
		if isPhoneIdentity(kind, s.text) {
			m.replace(s, logging.Phone(s.text).Masked())
		}
	}
	_, _, err := m.next() // }
	return err
}

// fieldChange là cách đổi chuỗi trong trường name; outer là cách của đối tượng chứa nó, có thì giữ.
func fieldChange(name string, outer func(string) string) func(string) string {
	if outer != nil || !isPhoneField(name) {
		return outer
	}
	return func(s string) string { return maskField(name, s) }
}

func (m *phoneMasker) replace(s jsonString, text string) {
	if text != s.text {
		m.edits = append(m.edits, jsonString{text: text, start: s.start, end: s.end})
	}
}

// apply chép raw với các chuỗi đã thay.
func (m *phoneMasker) apply() ([]byte, error) {
	if len(m.edits) == 0 {
		return m.raw, nil
	}
	slices.SortFunc(m.edits, func(a, b jsonString) int { return cmp.Compare(a.start, b.start) })
	var out bytes.Buffer
	at := 0
	for _, e := range m.edits {
		var quoted strings.Builder
		enc := json.NewEncoder(&quoted)
		enc.SetEscapeHTML(false)
		if err := enc.Encode(e.text); err != nil {
			return nil, fmt.Errorf("ghi SĐT đã che: %w", err)
		}
		out.Write(m.raw[at:e.start])
		out.WriteString(strings.TrimSuffix(quoted.String(), "\n"))
		at = e.end
	}
	out.Write(m.raw[at:])
	return out.Bytes(), nil
}
