package identity

import (
	"context"
	"errors"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/text/unicode/norm"

	"elimaz.com.vn/crm/internal/platform/logging"
)

// Luật đặt mật khẩu (ADR-53 quyết định 3): độ dài, không chứa tên đăng nhập, không dễ đoán.
func TestPassword_Policy(t *testing.T) {
	t.Parallel()
	const good11, good12 = "Mưa2chiều#x", "Mưa2chiều#xk"
	long := strings.Repeat("Mưa2chiều#xk7Gió", 8) + "z" // 129 ký tự, không phải một đoạn lặp
	for name, c := range map[string]struct {
		username, password string
		ok                 bool
	}{
		"11 ký tự":                   {"lan.kho", good11, false},
		"12 ký tự":                   {"lan.kho", good12, true},
		"128 ký tự":                  {"lan.kho", long[1:], true},
		"129 ký tự":                  {"lan.kho", long, false},
		"chứa tên, khác hoa thường":  {"lan.kho", "xeLAN.KHO#47vui", false},
		"toàn số":                    {"lan.kho", "150819922408", false},
		"số điện thoại có gạch":      {"lan.kho", "0912-345-6789", false},
		"ít ký tự khác nhau":         {"lan.kho", "zkzkkzzkkkzz", false},
		"một đoạn lặp":               {"lan.kho", "bxe7kbxe7kbxe7k", false},
		"dãy số và chữ":              {"lan.kho", "abcdef123456", false},
		"dãy ngược":                  {"lan.kho", "fedcba987654", false},
		"hàng phím ghép":             {"lan.kho", "qwertyasdfgh", false},
		"đường chéo 1q2w":            {"lan.kho", "1q2w3e4r5t6y", false},
		"đường chéo 1qaz":            {"lan.kho", "1qaz2wsx3edc", false},
		"đường chéo giữ Shift":       {"lan.kho", "!QAZ@WSX3edc", false},
		"đường chéo q1w2":            {"lan.kho", "q1w2e3r4t5y6", false},
		"đường chéo ngược zaq1":      {"lan.kho", "zaq12wsxcde3", false},
		"đổi ký tự rồi thêm số":      {"lan.kho", "P@ssw0rd1234", false},
		"đổi 1 thành l":              {"lan.kho", "1an-e1imaz-2026", false},
		"ghép từ quen":               {"lan.kho", "matkhauelimaz", false},
		"ghép từ quen có dấu":        {"lan.kho", "Mật khẩu Elimaz", false},
		"ghép từ quen kèm năm":       {"lan.kho", "elimazshop2026", false},
		"iloveyou đổi số":            {"lan.kho", "1l0vey0u1234", false},
		"tên người kèm ngày sinh":    {"kho.hn", "NguyenThiLan1992", false},
		"tốt: cụm từ thường":         {"lan.kho", "xe đạp màu xanh cũ", true},
		"tốt: có một từ quen":        {"lan.kho", "shop-ban-diều-giấy", true},
		"tốt: tiếng Anh":             {"lan.kho", "correct horse battery", true},
		"tốt: ngẫu nhiên":            {"lan.kho", "k9#Vt2!qLm7z", true},
		"tốt: có đoạn 123 ở giữa":    {"lan.kho", "diềuhâu123bayxa", true},
		"tốt: có dãy phím trong câu": {"lan.kho", "bàn phím qwerty hỏng", true},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			err := checkPassword(c.username, normalizePassword(c.password))
			if c.ok && err != nil {
				t.Fatalf("mật khẩu tốt bị chặn: %v", err)
			}
			if !c.ok && !errors.Is(err, ErrPasswordPolicy) {
				t.Fatalf("phải là ErrPasswordPolicy, có %v", err)
			}
		})
	}
}

// Hai dạng Unicode của cùng một chữ là cùng một mật khẩu.
func TestPassword_NFC(t *testing.T) {
	t.Parallel()
	h := NewHasher(HasherOptions{})
	hash, err := h.HashPassword(t.Context(), "lan.kho", "xe đa\u0323p ma\u0300u xanh cu\u0303")
	if err != nil {
		t.Fatal(err)
	}
	p, err := parsePHC(hash)
	if err != nil {
		t.Fatal(err)
	}
	if !p.matches(normalizePassword("xe đ\u1ea1p m\u00e0u xanh c\u0169")) {
		t.Fatal("mật khẩu gõ dạng dựng sẵn phải khớp mật khẩu đặt bằng dạng tổ hợp")
	}
	if p.matches(normalizePassword("xe đạp màu xanh cu")) {
		t.Fatal("mật khẩu khác không được khớp")
	}
}

// Chuỗi PHC đọc từ database được kiểm khoảng trước khi băm: chuỗi hỏng không làm sập, không xin nhiều bộ nhớ.
func TestPassword_PHC(t *testing.T) {
	t.Parallel()
	const salt, sum = "AAAAAAAAAAAAAAAAAAAAAA", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
	good := "$argon2id$v=19$m=19456,t=2,p=1$" + salt + "$" + sum
	p, err := parsePHC(good)
	if err != nil {
		t.Fatal(err)
	}
	if p.outdated() || p.String() != good {
		t.Fatalf("chuỗi đúng thông số hiện tại: outdated=%v, ghi lại %q", p.outdated(), p.String())
	}
	old, err := parsePHC("$argon2id$v=19$m=8192,t=1,p=1$" + salt + "$" + sum)
	if err != nil || !old.outdated() {
		t.Fatalf("thông số cũ vẫn đọc được và phải báo cũ: %v", err)
	}
	for name, s := range map[string]string{
		"rỗng": "", "loại khác": "$argon2i$v=19$m=19456,t=2,p=1$" + salt + "$" + sum,
		"bản khác": "$argon2id$v=16$m=19456,t=2,p=1$" + salt + "$" + sum,
		"t=0":      "$argon2id$v=19$m=19456,t=0,p=1$" + salt + "$" + sum,
		"p=0":      "$argon2id$v=19$m=19456,t=2,p=0$" + salt + "$" + sum,
		"m lớn":    "$argon2id$v=19$m=4194304,t=2,p=1$" + salt + "$" + sum,
		"t lớn":    "$argon2id$v=19$m=19456,t=99,p=1$" + salt + "$" + sum,
		"muối cụt": "$argon2id$v=19$m=19456,t=2,p=1$AAAA$" + sum,
		"thừa":     good + "$x", "số âm": "$argon2id$v=19$m=-1,t=2,p=1$" + salt + "$" + sum,
		"base64 hỏng": "$argon2id$v=19$m=19456,t=2,p=1$" + salt + "$!!!!",
	} {
		if _, err := parsePHC(s); !errors.Is(err, errBadHash) {
			t.Errorf("%s: phải là errBadHash, có %v", name, err)
		}
	}
}

// Hết chỗ băm: chờ tới hạn rồi ErrHashBusy; chỗ trả lại thì dùng được ngay.
func TestHasher_Slots(t *testing.T) {
	t.Parallel()
	var n atomic.Int64
	h := NewHasher(HasherOptions{Slots: 1, Wait: 10 * time.Millisecond, OnHash: func() { n.Add(1) }})
	release, err := h.acquire(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := h.HashPassword(t.Context(), "lan.kho", "xe đạp màu xanh cũ"); !errors.Is(err, ErrHashBusy) {
		t.Fatalf("hết chỗ phải là ErrHashBusy, có %v", err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := h.acquire(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("yêu cầu đã hủy phải dừng chờ, có %v", err)
	}
	release()
	release() // gọi thừa không trả thêm chỗ
	if _, err := h.HashPassword(t.Context(), "lan.kho", "xe đạp màu xanh cũ"); err != nil {
		t.Fatal(err)
	}
	if n.Load() != 1 {
		t.Fatalf("đếm %d lần băm, mong 1", n.Load())
	}
}

// Mật khẩu mới trùng mật khẩu cũ bị từ chối trước khi đụng tới database hay bộ đếm; gõ hai dạng Unicode vẫn là trùng.
func TestPreparePasswordChange_SamePassword(t *testing.T) {
	a := NewAuthenticator(AuthenticatorOptions{Hasher: NewHasher(HasherOptions{})})
	for _, in := range []PasswordChangeInput{
		{Current: "con mèo thứ 8 ngủ", Next: "con mèo thứ 8 ngủ"},
		{Current: "con mèo thứ 8 ngủ", Next: logging.Secret(norm.NFD.String("con mèo thứ 8 ngủ"))},
	} {
		if _, err := a.PreparePasswordChange(t.Context(), AuthUser{}, in); !errors.Is(err, ErrPasswordPolicy) {
			t.Errorf("mong ErrPasswordPolicy, có %v", err)
		}
	}
}
