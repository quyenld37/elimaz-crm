package zalo

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
)

// SignatureHeader là header chữ ký webhook của Zalo.
const SignatureHeader = "X-ZEvent-Signature"

// Challenge luôn trả sai: Zalo không có bước GET xác minh webhook (xác thực bằng tên miền, Task 670).
func (*Channel) Challenge(url.Values) (string, bool) { return "", false }

// VerifySignature kiểm X-ZEvent-Signature trên thân gốc raw theo tài liệu webhook của Zalo:
// mac = sha256(appId + data + timeStamp + OAsecretKey), data là chuỗi JSON nhận được (thân gốc), timeStamp là trường
// timestamp của chính thân đó, appId là ZALO_APP_ID. Tài liệu không nói rõ mã hóa đầu ra và tiền tố "mac=": nhận cả
// hex (hoa, thường) lẫn base64 của cùng một băm, có hay không tiền tố (cùng một bí mật, không nới độ an toàn); chốt
// bằng tin thật (tệp task 671). So thời gian hằng. Chưa có OA Secret Key → luôn sai.
func (c *Channel) VerifySignature(raw []byte, h http.Header) bool {
	secret := string(c.o.OASecretKey)
	got := strings.TrimSpace(h.Get(SignatureHeader))
	if secret == "" || c.o.AppID == "" || got == "" {
		return false
	}
	if v, ok := strings.CutPrefix(got, "mac="); ok {
		got = strings.TrimSpace(v)
	} else if v, ok := strings.CutPrefix(got, "mac ="); ok {
		got = strings.TrimSpace(v)
	}
	var head struct {
		Timestamp json.Number `json:"timestamp"`
	}
	if json.Unmarshal(raw, &head) != nil || head.Timestamp == "" {
		return false
	}
	sum := sha256.Sum256([]byte(c.o.AppID + string(raw) + head.Timestamp.String() + secret))
	want := []string{
		hex.EncodeToString(sum[:]), base64.StdEncoding.EncodeToString(sum[:]), base64.RawStdEncoding.EncodeToString(sum[:]),
		base64.URLEncoding.EncodeToString(sum[:]), base64.RawURLEncoding.EncodeToString(sum[:]),
	}
	ok := 0
	for i, w := range want {
		g := got
		if i == 0 {
			g = strings.ToLower(got)
		}
		ok |= subtle.ConstantTimeCompare([]byte(g), []byte(w))
	}
	return ok == 1
}

// Sign trả giá trị X-ZEvent-Signature (hex) cho raw — chỉ để test và máy chủ Zalo giả.
func Sign(raw []byte, appID, secret, timestamp string) string {
	sum := sha256.Sum256([]byte(appID + string(raw) + timestamp + secret))
	return hex.EncodeToString(sum[:])
}
