package cash

import (
	"fmt"
	"regexp"
	"strconv"
)

// Chuỗi mã VietQR (plan thanh-toan-truc-tuyen-may-chu, TT-4) theo đặc tả NAPAS "QR Format T&C" v1.5.2 (EMVCo): chuyển
// khoản tới số tài khoản (QRIBFTTA), QR động có số tiền. Màn hình và website chỉ vẽ ảnh từ chuỗi này.

// maxQRAmount là số tiền lớn nhất trường 54 chứa được (13 chữ số).
const maxQRAmount = 9_999_999_999_999

// qrMemoRe: nội dung (trường 62-08) tối đa 25 ký tự, chỉ chữ không dấu, chữ số, dấu cách.
var qrMemoRe = regexp.MustCompile(`^[A-Za-z0-9 ]{1,25}$`)

// BuildVietQR dựng chuỗi VietQR chuyển amount đồng tới tài khoản account của ngân hàng bin, nội dung memo. Đầu vào sai →
// ErrInvalidInput (nội dung lỗi chỉ có tên ô).
func BuildVietQR(bin, account string, amount int64, memo string) (string, error) {
	switch {
	case !bankBinRe.MatchString(bin):
		return "", fmt.Errorf("%w: mã ngân hàng của QR", ErrInvalidInput)
	case !accountNumberRe.MatchString(account):
		return "", fmt.Errorf("%w: số tài khoản của QR", ErrInvalidInput)
	case amount <= 0 || amount > maxQRAmount:
		return "", fmt.Errorf("%w: số tiền của QR", ErrInvalidInput)
	case !qrMemoRe.MatchString(memo):
		return "", fmt.Errorf("%w: nội dung của QR", ErrInvalidInput)
	}
	receiver := tlv("00", "A000000727") + tlv("01", tlv("00", bin)+tlv("01", account)) + tlv("02", "QRIBFTTA")
	s := tlv("00", "01") + // phiên bản
		tlv("01", "12") + // QR động: dùng một lần
		tlv("38", receiver) +
		tlv("53", "704") + // VND
		tlv("54", strconv.FormatInt(amount, 10)) +
		tlv("58", "VN") +
		tlv("62", tlv("08", memo)) +
		"6304" // CRC tính cả mã và độ dài của chính nó
	return s + crc16(s), nil
}

// tlv là một trường EMVCo: mã, độ dài hai chữ số, giá trị (mọi giá trị ở đây dưới 100 ký tự ASCII).
func tlv(id, value string) string { return fmt.Sprintf("%s%02d%s", id, len(value), value) }

// crc16 là CRC-16/CCITT-FALSE (đa thức 0x1021, khởi đầu 0xFFFF) viết bốn chữ số hex hoa.
func crc16(s string) string {
	crc := uint16(0xFFFF)
	for _, b := range []byte(s) {
		crc ^= uint16(b) << 8
		for range 8 {
			if crc&0x8000 != 0 {
				crc = crc<<1 ^ 0x1021
			} else {
				crc <<= 1
			}
		}
	}
	return fmt.Sprintf("%04X", crc)
}
