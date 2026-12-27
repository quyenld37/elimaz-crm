package identity

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/platform/fieldcrypt/keyspec"
)

// Dạng của hai cookie đăng nhập (ADR-53 quyết định 5, 7).
const (
	tokenVersion = "v1"
	tokenRandom  = 32
	// sessionTokenLen: "v1." + uuid + "." + 43 ký tự + "." + 43 ký tự; deviceTokenLen không có uuid.
	sessionTokenLen = 127
	deviceTokenLen  = 90

	labelSession = "session"
	labelDevice  = "device"
)

// Tokens ký và kiểm mã của cookie phiên, cookie máy quen bằng HMAC-SHA256: khóa đầu ký, mọi khóa kiểm. HMAC chỉ để loại
// cookie rác trước khi chạm database; bằng chứng vẫn là sha256 của mã có trong database.
type Tokens struct{ keys [][]byte }

// NewTokens đọc chuỗi khóa SESSION_KEYS (cùng dạng FIELD_ENC_KEYS). Lỗi không mang khóa.
func NewTokens(spec string) (*Tokens, error) {
	keys, err := keyspec.Parse(spec)
	if err != nil {
		return nil, fmt.Errorf("đọc khóa ký phiên: %w", err)
	}
	t := &Tokens{}
	for _, k := range keys {
		t.keys = append(t.keys, k.Secret)
	}
	return t, nil
}

// newSession sinh mã phiên của shop tenantID.
func (t *Tokens) newSession(tenantID uuid.UUID) string {
	return t.sign(labelSession, tokenVersion+"."+tenantID.String()+"."+randomText())
}

// parseSession kiểm độ dài, HMAC, dạng (theo thứ tự đó về giá, không chạm database) và trả mã shop, sha256 cả chuỗi.
func (t *Tokens) parseSession(tok string) (tenantID uuid.UUID, hash []byte, ok bool) {
	if len(tok) != sessionTokenLen {
		return uuid.Nil, nil, false
	}
	body, ok := t.open(labelSession, tok)
	if !ok {
		return uuid.Nil, nil, false
	}
	parts := strings.Split(body, ".")
	if len(parts) != 3 {
		return uuid.Nil, nil, false
	}
	id, err := uuid.Parse(parts[1])
	if err != nil || id == uuid.Nil {
		return uuid.Nil, nil, false
	}
	return id, sum256(tok), true
}

// newDevice sinh mã máy quen; hash là sha256 của phần đứng trước HMAC.
func (t *Tokens) newDevice() (tok string, hash []byte) {
	body := tokenVersion + "." + randomText()
	return t.signDevice(body), sum256(body)
}

// signDevice ký lại phần thân của một mã máy bằng khóa đang dùng.
func (t *Tokens) signDevice(body string) string { return t.sign(labelDevice, body) }

func (t *Tokens) parseDevice(tok string) (body string, hash []byte, ok bool) {
	if len(tok) != deviceTokenLen {
		return "", nil, false
	}
	if body, ok = t.open(labelDevice, tok); !ok {
		return "", nil, false
	}
	return body, sum256(body), true
}

func (t *Tokens) sign(label, body string) string { return body + "." + mac(t.keys[0], label, body) }

// open trả phần đứng trước HMAC khi một trong các khóa kiểm đúng.
func (t *Tokens) open(label, tok string) (body string, ok bool) {
	i := strings.LastIndexByte(tok, '.')
	if i < 0 || !strings.HasPrefix(tok, tokenVersion+".") {
		return "", false
	}
	for _, k := range t.keys {
		if hmac.Equal([]byte(mac(k, label, tok[:i])), []byte(tok[i+1:])) {
			return tok[:i], true
		}
	}
	return "", false
}

// mac: nhãn loại cookie nằm trong phần được ký, nên cookie máy không dùng làm cookie phiên được.
func mac(key []byte, label, body string) string {
	m := hmac.New(sha256.New, key)
	m.Write([]byte(label + ":" + body))
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func randomText() string { return base64.RawURLEncoding.EncodeToString(randomBytes(tokenRandom)) }

func sum256(s string) []byte {
	h := sha256.Sum256([]byte(s))
	return h[:]
}
