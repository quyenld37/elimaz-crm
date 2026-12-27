package identity

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
	"golang.org/x/text/unicode/norm"

	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// Lỗi của mật khẩu (ADR-53). Lỗi không mang mật khẩu hay tên đăng nhập.
var (
	// ErrPasswordPolicy: mật khẩu muốn đặt không đạt luật (độ dài, chứa tên đăng nhập, dễ đoán).
	ErrPasswordPolicy = errors.New("identity: mật khẩu không đạt yêu cầu")
	// ErrHashBusy: mọi chỗ băm đang bận quá thời gian chờ.
	ErrHashBusy = errors.New("identity: máy chủ đang bận băm mật khẩu")

	errBadHash = errors.New("identity: chuỗi băm mật khẩu không đọc được")
)

// Thông số argon2id của mật khẩu mới (OWASP Password Storage Cheat Sheet, đọc 26/12/2026) và khoảng chấp nhận khi đọc
// chuỗi đã lưu: ngoài khoảng là chuỗi hỏng, không đem đi băm (thư viện panic khi t hoặc p bằng 0, và m lớn là xin nhiều
// bộ nhớ).
const (
	argonMemory  = 19456 // KiB
	argonTime    = 2
	argonThreads = 1
	saltLen      = 16
	hashLen      = 32

	maxArgonMemory  = 65536
	maxArgonTime    = 10
	maxArgonThreads = 4
	maxHashField    = 64

	minPassword = 12
	maxPassword = 128

	defaultHashSlots = 4
	defaultHashWait  = 2 * time.Second
)

// HasherOptions cấu hình Hasher; trường bằng 0 lấy mặc định (4 chỗ, chờ 2 giây). OnHash chạy mỗi lần băm (test đếm).
type HasherOptions struct {
	Slots  int
	Wait   time.Duration
	OnHash func()
}

// Hasher băm và so mật khẩu, tối đa Slots lần cùng lúc trong cả tiến trình (mỗi lần 19 MiB). Một tiến trình dùng chung
// một Hasher cho đăng nhập và đặt mật khẩu.
type Hasher struct {
	slots  chan struct{}
	wait   time.Duration
	onHash func()
	dummy  phc
}

// NewHasher dựng Hasher và chuỗi giả (cùng thông số với mật khẩu thật) để tên lạ cũng tốn đúng một lần băm.
func NewHasher(o HasherOptions) *Hasher {
	if o.Slots <= 0 {
		o.Slots = defaultHashSlots
	}
	if o.Wait <= 0 {
		o.Wait = defaultHashWait
	}
	if o.OnHash == nil {
		o.OnHash = func() {}
	}
	return &Hasher{
		slots: make(chan struct{}, o.Slots), wait: o.Wait, onHash: o.OnHash,
		dummy: phc{memory: argonMemory, time: argonTime, threads: argonThreads, salt: randomBytes(saltLen), sum: randomBytes(hashLen)},
	}
}

// HashPassword kiểm luật rồi trả chuỗi PHC để lưu. Lỗi: ErrPasswordPolicy, ErrHashBusy, lỗi của ctx.
func (h *Hasher) HashPassword(ctx context.Context, username, password string) (string, error) {
	pw := normalizePassword(password)
	if err := checkPassword(username, pw); err != nil {
		return "", err
	}
	release, err := h.acquire(ctx)
	if err != nil {
		return "", err
	}
	defer release()
	return h.hash(pw), nil
}

// acquire lấy một chỗ băm; hàm trả về trả lại chỗ (gọi nhiều lần cũng chỉ trả một).
func (h *Hasher) acquire(ctx context.Context) (func(), error) {
	t := time.NewTimer(h.wait)
	defer t.Stop()
	select {
	case h.slots <- struct{}{}:
		return sync.OnceFunc(func() { <-h.slots }), nil
	case <-t.C:
		return nil, ErrHashBusy
	case <-ctx.Done():
		return nil, fmt.Errorf("chờ chỗ băm: %w", ctx.Err())
	}
}

// hash băm pw đã chuẩn hóa bằng thông số hiện tại; bên gọi đang giữ một chỗ băm.
func (h *Hasher) hash(pw string) string {
	h.onHash()
	p := phc{memory: argonMemory, time: argonTime, threads: argonThreads, salt: randomBytes(saltLen)}
	p.sum = p.derive(pw, hashLen)
	return p.String()
}

// verify băm pw đúng một lần rồi so với stored. stored rỗng hay hỏng: băm với chuỗi giả và trả false.
func (h *Hasher) verify(stored, pw string) (ok, outdated bool) {
	h.onHash()
	p, err := parsePHC(stored)
	if err != nil {
		h.dummy.matches(pw)
		return false, false
	}
	return p.matches(pw), p.outdated()
}

// phc là chuỗi "$argon2id$v=19$m=…,t=…,p=…$<muối>$<băm>" đã đọc và kiểm khoảng.
type phc struct {
	memory, time uint32
	threads      uint8
	salt, sum    []byte
}

func (p phc) String() string {
	e := base64.RawStdEncoding
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s", argon2.Version, p.memory, p.time, p.threads,
		e.EncodeToString(p.salt), e.EncodeToString(p.sum))
}

func (p phc) derive(pw string, n uint32) []byte {
	return argon2.IDKey([]byte(pw), p.salt, p.time, p.memory, p.threads, n)
}

func (p phc) matches(pw string) bool {
	return subtle.ConstantTimeCompare(p.derive(pw, uint32(len(p.sum))), p.sum) == 1 //nolint:gosec // độ dài đã kiểm trong [hashLen, maxHashField]
}

func (p phc) outdated() bool {
	return p.memory != argonMemory || p.time != argonTime || p.threads != argonThreads ||
		len(p.salt) != saltLen || len(p.sum) != hashLen
}

func parsePHC(s string) (phc, error) {
	parts := strings.Split(s, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" || parts[2] != "v="+strconv.Itoa(argon2.Version) {
		return phc{}, errBadHash
	}
	params := strings.Split(parts[3], ",")
	if len(params) != 3 {
		return phc{}, errBadHash
	}
	var n [3]uint64
	for i, limit := range []struct {
		name   string
		lo, hi uint64
	}{{"m=", 8 * maxArgonThreads, maxArgonMemory}, {"t=", 1, maxArgonTime}, {"p=", 1, maxArgonThreads}} {
		digits, ok := strings.CutPrefix(params[i], limit.name)
		v, err := strconv.ParseUint(digits, 10, 32)
		if !ok || err != nil || v < limit.lo || v > limit.hi {
			return phc{}, errBadHash
		}
		n[i] = v
	}
	salt, err1 := base64.RawStdEncoding.Strict().DecodeString(parts[4])
	sum, err2 := base64.RawStdEncoding.Strict().DecodeString(parts[5])
	if err1 != nil || err2 != nil || len(salt) < saltLen || len(salt) > maxHashField || len(sum) < hashLen || len(sum) > maxHashField {
		return phc{}, errBadHash
	}
	return phc{memory: uint32(n[0]), time: uint32(n[1]), threads: uint8(n[2]), salt: salt, sum: sum}, nil //nolint:gosec // n đã kiểm khoảng ở trên
}

func randomBytes(n int) []byte {
	b := make([]byte, n)
	_, _ = rand.Read(b) // crypto/rand.Read không trả lỗi (Go ≥ 1.24)
	return b
}

// normalizePassword đưa về NFC: bộ gõ tiếng Việt ra hai dạng của cùng một chữ.
func normalizePassword(pw string) string { return norm.NFC.String(pw) }

// checkPassword áp luật lúc đặt mật khẩu (pw đã chuẩn hóa); không dùng lúc đăng nhập.
func checkPassword(username, pw string) error {
	low := strings.ToLower(pw)
	name := strings.ToLower(strings.TrimSpace(username))
	switch n := utf8.RuneCountInString(pw); {
	case n < minPassword, n > maxPassword:
		return fmt.Errorf("%w: phải có %d đến %d ký tự", ErrPasswordPolicy, minPassword, maxPassword)
	case name != "" && strings.Contains(low, name):
		return fmt.Errorf("%w: chứa tên đăng nhập", ErrPasswordPolicy)
	case onlyDigits(low), fewDistinct(low), repeatedBlock(low), onlyKeyRuns([]rune(low)), onlyCommonWords(textnorm.Fold(low)):
		return fmt.Errorf("%w: quá dễ đoán", ErrPasswordPolicy)
	}
	return nil
}

// onlyDigits: toàn chữ số, kể cả khi chen dấu của ngày sinh, số điện thoại.
func onlyDigits(s string) bool {
	return strings.TrimLeft(s, "0123456789 .,/-_+()") == ""
}

func fewDistinct(s string) bool {
	seen := map[rune]bool{}
	for _, r := range s {
		seen[r] = true
	}
	return len(seen) < 5
}

// repeatedBlock: cả chuỗi là một đoạn lặp lại.
func repeatedBlock(s string) bool { return strings.Contains((s + s)[1:len(s)*2-1], s) }

// keyRuns là các dãy liền nhau của bảng chữ, số và bàn phím (hàng, đường chéo, chữ chi); chiều ngược lại tự xét.
func keyRuns() []string {
	return []string{
		"abcdefghijklmnopqrstuvwxyz", "01234567890",
		"qwertyuiop[]\\", "asdfghjkl;'", "zxcvbnm,./",
		"1qaz", "2wsx", "3edc", "4rfv", "5tgb", "6yhn", "7ujm", "8ik,", "9ol.", "0p;/",
		"1q2w3e4r5t6y7u8i9o0p", "q1w2e3r4t5y6u7i8o9p0", "qawsedrftgyhujikolp", "azsxdcfvgbhnjmk,l.;/",
	}
}

// onlyKeyRuns: cả chuỗi ghép từ các đoạn ≥ 3 ký tự, mỗi đoạn là một dãy của keyRuns, dãy ngược, hay một ký tự lặp.
func onlyKeyRuns(s []rune) bool {
	const minRun = 3
	unshift := strings.NewReplacer("!", "1", "@", "2", "#", "3", "$", "4", "%", "5", "^", "6", "&", "7", "*", "8", "(", "9", ")", "0")
	s = []rune(unshift.Replace(string(s)))
	var runs []string
	for _, r := range keyRuns() {
		runs = append(runs, r, reversed(r))
	}
	isRun := func(seg string) bool {
		if strings.Count(seg, seg[:1]) == len(seg) {
			return true
		}
		for _, r := range runs {
			if strings.Contains(r, seg) {
				return true
			}
		}
		return false
	}
	reach := make([]bool, len(s)+1) // reach[i]: s[:i] ghép được từ các đoạn
	reach[0] = true
	for i := minRun; i <= len(s); i++ {
		for j := 0; j <= i-minRun && !reach[i]; j++ {
			reach[i] = reach[j] && isRun(string(s[j:i]))
		}
	}
	return reach[len(s)]
}

func reversed(s string) string {
	b := []byte(s)
	for i, j := 0, len(b)-1; i < j; i, j = i+1, j-1 {
		b[i], b[j] = b[j], b[i]
	}
	return string(b)
}

// commonWords là các từ hay gặp trong mật khẩu của shop (không dấu): từ chung, tên shop, họ và tên người.
func commonWords() []string {
	return strings.Fields(`
		matkhau password passwd pass admin administrator root user login welcome hello test demo abc qwerty secret
		shop store sale online fashion elimaz thoitrang quanao vaydam banhang khachhang nhanvien chushop quanly ketoan
		khohang kho crm dangnhap taikhoan facebook zalo gmail nhanh pancake vietnam hanoi saigon
		iloveyou love you baby anhyeuem emyeuanh yeuem yeuanh yeu em anh toi minh vo chong con me bo ba
		nguyen tran le pham hoang huynh phan vu dang bui do ho ngo duong ly dinh truong
		lan linh huong hoa mai trang thao ngoc hung dung tuan nam long quang phuong thu ha yen nhung hanh hang van thi
		quyen hieu hai son tung duc thanh thang tam vy my nga oanh hien hoai nhi tien bich chau dao diep giang
		thang nam ngay sinh nhat`)
}

// onlyCommonWords: bỏ số và dấu thì cả chuỗi (đã bỏ dấu tiếng Việt, chữ thường) ghép hoàn toàn từ commonWords. Mỗi ký
// tự @ 0 1 3 $ được thử cả hai cách: đứng thay chữ (a, o, i hoặc l, e, s) và là ký tự bỏ đi. Không có chữ nào thì không
// tính.
func onlyCommonWords(folded string) bool {
	s := []rune(folded)
	words := commonWords()
	reach := make([]bool, len(s)+1) // reach[i]: s[:i] là các từ ghép lại, có thể chen ký tự bỏ đi
	reach[0] = true
	word := make([]bool, len(s)+1) // như reach và đã có ít nhất một từ
	for i := range s {
		if !reach[i] {
			continue
		}
		if !unicode.IsLetter(s[i]) {
			reach[i+1] = true
			word[i+1] = word[i+1] || word[i]
		}
		for _, w := range words {
			for _, end := range wordEnds(s, i, w) {
				reach[end], word[end] = true, true
			}
		}
	}
	return word[len(s)]
}

// wordEnds trả các vị trí mà w có thể kết thúc khi bắt đầu đúng tại s[i] (giữa từ được chen ký tự không phải chữ).
func wordEnds(s []rune, i int, w string) []int {
	at := []int{i}
	for k, c := range w {
		var next []int
		for _, p := range at {
			for q := p; q < len(s); q++ {
				if standsFor(s[q], c) {
					next = append(next, q+1)
				}
				if unicode.IsLetter(s[q]) || k == 0 {
					break
				}
			}
		}
		if len(next) == 0 {
			return nil
		}
		at = slices.Compact(slices.Sorted(slices.Values(next)))
	}
	return at
}

// standsFor: ký tự r đứng được cho chữ c.
func standsFor(r, c rune) bool {
	switch r {
	case '@':
		return c == 'a'
	case '0':
		return c == 'o'
	case '1':
		return c == 'i' || c == 'l'
	case '3':
		return c == 'e'
	case '$':
		return c == 's'
	}
	return r == c
}
