package textnorm

import (
	"slices"
	"strings"
	"unicode"
)

// areaMarkers là từ (đã bỏ dấu) đứng trước một con số mà con số đó KHÔNG phải số nhà: ngõ, ngách, hẻm, kiệt, tổ, thôn,
// xóm, ấp, khu, khóm, đội, cụm, phường, quận.
func areaMarkers() []string {
	return []string{"ngo", "ngach", "hem", "kiet", "to", "thon", "xom", "ap", "khu", "khom", "doi", "cum", "phuong", "quan"}
}

// IsAreaMarker báo từ t (đã bỏ dấu) là ngõ, ngách, hẻm, tổ, thôn…: con số đứng sau nó không phải số nhà.
func IsAreaMarker(t string) bool { return slices.Contains(areaMarkers(), t) }

// AddressTokens tách dòng địa chỉ đã bỏ dấu thành từ (cách bởi khoảng trắng, dấu phẩy, chấm phẩy, chấm); "ngõ12"
// tách thành "ngo", "12".
func AddressTokens(street string) []string {
	raw := strings.FieldsFunc(Fold(street), func(r rune) bool {
		return r == ' ' || r == ',' || r == ';' || r == '.'
	})
	out := make([]string, 0, len(raw))
	for _, t := range raw {
		split := false
		for _, m := range areaMarkers() {
			if rest, ok := strings.CutPrefix(t, m); ok && rest != "" && rest[0] >= '0' && rest[0] <= '9' {
				out = append(out, m, rest)
				split = true
				break
			}
		}
		if !split {
			out = append(out, t)
		}
	}
	return out
}

// AddressKey là khóa so địa chỉ nhận: mã tỉnh, mã xã và dòng địa chỉ đã bỏ dấu, chỉ giữ chữ, số, "/" và
// "-" nằm giữa chữ số; ký tự vô hình (zero-width, điều khiển) bỏ hẳn, ký tự khác là khoảng trắng.
// Thiếu xã hay dòng địa chỉ → "" (không so).
func AddressKey(provinceCode, wardCode, street string) string {
	words := strings.Fields(strings.Map(func(r rune) rune {
		switch {
		case unicode.IsSpace(r):
			return ' '
		case unicode.In(r, unicode.Cc, unicode.Cf, unicode.Other_Default_Ignorable_Code_Point):
			return -1
		case r == '/', r == '-', unicode.IsLetter(r), unicode.IsDigit(r):
			return r
		}
		return ' '
	}, Fold(street)))
	for i, w := range words {
		words[i] = strings.Trim(w, "/-")
	}
	toks := AddressTokens(strings.Join(words, " "))
	if wardCode == "" || len(toks) == 0 {
		return ""
	}
	return provinceCode + "|" + wardCode + "|" + strings.Join(toks, " ")
}
