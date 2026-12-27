package identity

import (
	"bytes"
	"encoding/base64"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func testTokens(t *testing.T, keys ...byte) *Tokens {
	t.Helper()
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, "k"+string('a'+rune(k))+":"+base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{k}, 32)))
	}
	tk, err := NewTokens(strings.Join(parts, ","))
	if err != nil {
		t.Fatal(err)
	}
	return tk
}

// Cookie rác bị loại trước khi chạm database (ADR-53 quyết định 7): độ dài, dạng, mã shop toàn 0, HMAC, loại cookie.
func TestSession_TokenShape(t *testing.T) {
	t.Parallel()
	tk := testTokens(t, 1)
	tenant := uuid.New()
	tok := tk.newSession(tenant)
	if len(tok) != 127 {
		t.Fatalf("cookie phiên dài %d, mong 127", len(tok))
	}
	got, hash, ok := tk.parseSession(tok)
	if !ok || got != tenant || !bytes.Equal(hash, sum256(tok)) {
		t.Fatal("cookie vừa ký phải đọc được đúng mã shop và băm của cả chuỗi")
	}
	if tk.newSession(tenant) == tok {
		t.Fatal("hai mã phiên phải khác nhau")
	}
	dev, _ := tk.newDevice()
	if len(dev) != 90 {
		t.Fatalf("cookie máy dài %d, mong 90", len(dev))
	}
	other := testTokens(t, 9)
	swapped := "v1." + uuid.NewString() + tok[len("v1.")+36:]
	for name, bad := range map[string]string{
		"rỗng": "", "rác": strings.Repeat("x", 127), "quá dài": tok + "a", "cụt": tok[:126],
		"đổi mã shop": swapped, "khóa khác": other.newSession(tenant), "mã shop toàn 0": tk.newSession(uuid.Nil),
		"cookie máy": dev, "rất dài": strings.Repeat("v1.", 100000), "chữ hoa": strings.ToUpper(tok),
	} {
		if _, _, ok := tk.parseSession(bad); ok {
			t.Errorf("%s: phải bị loại", name)
		}
	}
	if _, _, ok := tk.parseDevice(tok); ok {
		t.Error("cookie phiên không được dùng làm cookie máy")
	}
}

// Xoay khóa: khóa đầu ký, mọi khóa kiểm; cookie máy ký lại bằng khóa mới mà băm trong database không đổi.
func TestSessionKeys_Rotate(t *testing.T) {
	t.Parallel()
	old, both, fresh := testTokens(t, 1), testTokens(t, 2, 1), testTokens(t, 2)
	tok := old.newSession(uuid.New())
	if _, _, ok := both.parseSession(tok); !ok {
		t.Fatal("còn khóa cũ thì phiên cũ phải dùng được")
	}
	if _, _, ok := fresh.parseSession(tok); ok {
		t.Fatal("bỏ khóa cũ thì phiên cũ phải hết hiệu lực")
	}
	dev, hash := old.newDevice()
	body, h2, ok := both.parseDevice(dev)
	if !ok || !bytes.Equal(hash, h2) {
		t.Fatal("cookie máy ký bằng khóa cũ phải đọc được, cùng băm")
	}
	_, h3, ok := fresh.parseDevice(both.signDevice(body))
	if !ok || !bytes.Equal(hash, h3) {
		t.Fatal("ký lại bằng khóa mới: bỏ khóa cũ vẫn dùng được, băm không đổi")
	}
	if _, err := NewTokens("sai"); err == nil {
		t.Fatal("chuỗi khóa hỏng phải lỗi")
	}
}
