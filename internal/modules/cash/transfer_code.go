package cash

import (
	"fmt"
	"io"
	"regexp"
	"strings"
	"unicode"
)

// Mã chuyển khoản của một lượt thanh toán: ELZ + 8 ký tự, nằm trong nội dung chuyển khoản để nhận ra tiền của đơn nào.

const (
	transferCodePrefix = "ELZ"
	transferCodeRandom = 8
	// transferAlphabet: 32 ký tự, bỏ 0 O 1 I cho khách dễ gõ lại. 256 chia hết cho 32 nên lấy dư không lệch.
	transferAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
)

var transferCodeRe = regexp.MustCompile(transferCodePrefix + `[2-9A-HJ-NP-Z]{8}`)

// NewTransferCode sinh một mã từ nguồn ngẫu nhiên r (chạy thật: crypto/rand.Reader).
func NewTransferCode(r io.Reader) (string, error) {
	b := make([]byte, transferCodeRandom)
	if _, err := io.ReadFull(r, b); err != nil {
		return "", fmt.Errorf("sinh mã chuyển khoản: %w", err)
	}
	for i, v := range b {
		b[i] = transferAlphabet[int(v)%len(transferAlphabet)]
	}
	return transferCodePrefix + string(b), nil
}

// ExtractTransferCode tìm mã trong nội dung chuyển khoản ngân hàng gửi về: bỏ khoảng trắng ngân hàng chèn vào, không phân
// biệt hoa thường; có nhiều mã thì lấy mã đầu.
func ExtractTransferCode(content string) (string, bool) {
	compact := strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return -1
		}
		return r
	}, content)
	code := transferCodeRe.FindString(strings.ToUpper(compact))
	return code, code != ""
}
