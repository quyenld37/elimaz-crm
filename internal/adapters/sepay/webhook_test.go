package sepay_test

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/sepay"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

const (
	keyA   = "khoa-webhook-shop-a"
	keyB   = "khoa-webhook-shop-b"
	routeA = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
	routeB = "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB"
)

var (
	_ webhooks.RoutedVerifier = sepay.Source{}
	_ webhooks.Acker          = sepay.Source{}
)

func sample(t *testing.T) []byte {
	t.Helper()
	b, err := os.ReadFile("testdata/webhook_in_testmode.json")
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// source là nguồn sepay với hai tài khoản giả và đồng hồ đứng ở now.
func source(now time.Time) sepay.Source {
	keys := map[string]logging.Secret{routeA: keyA, routeB: keyB}
	return sepay.Source{
		Verify: func(_ context.Context, routeKey string, check func(logging.Secret) bool) (bool, error) {
			k, ok := keys[routeKey]
			return ok && check(k), nil
		},
		Now: func() time.Time { return now },
	}
}

func headers(sig string, at time.Time) http.Header {
	h := http.Header{}
	h.Set("X-SePay-Signature", sig)
	h.Set("X-SePay-Timestamp", strconv.FormatInt(at.Unix(), 10))
	return h
}

// signed ký thân theo tài liệu SePay, viết riêng với mã thật: HMAC-SHA256(khóa, "<giây>.<thân thô>"), hex.
func signed(key string, body []byte, at time.Time) http.Header {
	m := hmac.New(sha256.New, []byte(key))
	m.Write([]byte(strconv.FormatInt(at.Unix(), 10) + "."))
	m.Write(body)
	return headers("sha256="+hex.EncodeToString(m.Sum(nil)), at)
}

// Thân thật của Test mode: id số nguyên, giờ Việt Nam không kèm múi giờ, mã tự tách từ nội dung, code giữ để tham khảo.
func TestSePay_Parse(t *testing.T) {
	t.Parallel()
	res, err := source(time.Now()).SplitRouted(sample(t), routeA)
	if err != nil || len(res.Events) != 1 || len(res.Skipped) != 0 {
		t.Fatalf("tách thân mẫu: %+v %v", res, err)
	}
	e := res.Events[0]
	at := time.Date(2026, 12, 31, 3, 26, 41, 0, time.UTC)
	if e.Type != cash.BankTxnEventType || e.Route != (webhooks.Route{Kind: cash.RouteKindPaymentAccount, ExternalKey: routeA}) || !e.OccurredAt.Equal(at) {
		t.Errorf("sự kiện: %+v", e)
	}
	var p cash.BankTxnEvent
	if err := json.Unmarshal(e.Payload, &p); err != nil {
		t.Fatal(err)
	}
	if string(p.RouteKey) != routeA || p.Txn.ProviderTxnID != "69345" || p.Txn.Amount != 1000000 || !p.Txn.OccurredAt.Equal(at) ||
		p.Txn.BankRef != "SB9779F30DECF1" || p.Txn.ProviderCode != "elz7k2m9pqr" || p.Txn.PayerAccount != "" || p.Txn.PayerName != "" {
		t.Errorf("giao dịch: %+v", p)
	}
	if code, ok := cash.ExtractTransferCode(string(p.Txn.Content)); !ok || code != "ELZ7K2M9PQR" {
		t.Errorf("mã tách từ nội dung: %q", code)
	}
}

// Tiền ra, số tiền không dương: đếm rồi bỏ qua. Thân không đọc được: lỗi, không trích nội dung thân.
func TestSePay_ParseSkipsAndErrors(t *testing.T) {
	t.Parallel()
	const tail = `"transactionDate":"2026-12-31 10:26:41","content":"BI MAT","id":7}`
	for body, want := range map[string]string{
		`{"transferType":"out","transferAmount":5000,` + tail: "out",
		`{"transferType":"in","transferAmount":0,` + tail:     "invalid_amount",
		`{"transferType":"in","transferAmount":-5,` + tail:    "invalid_amount",
	} {
		res, err := source(time.Now()).SplitRouted([]byte(body), routeA)
		if err != nil || len(res.Events) != 0 || res.Skipped[want] != 1 {
			t.Errorf("%s: %+v %v", want, res, err)
		}
	}
	for name, body := range map[string]string{
		"không phải JSON": `BI MAT`,
		"loại lạ":         `{"transferType":"BI MAT","transferAmount":5,` + tail,
		"giờ sai":         `{"transferType":"in","transferAmount":5,"transactionDate":"BI MAT","id":7}`,
		"thiếu id":        `{"transferType":"in","transferAmount":5,"transactionDate":"2026-12-31 10:26:41","content":"BI MAT"}`,
		"số tiền lẻ":      `{"transferType":"in","transferAmount":5.5,` + tail,
	} {
		_, err := source(time.Now()).SplitRouted([]byte(body), routeA)
		if err == nil || strings.Contains(err.Error(), "BI MAT") {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := source(time.Now()).Split(sample(t)); err == nil {
		t.Error("đường không có khóa tuyến mà vẫn tách")
	}
}

// Chữ ký: vector tính sẵn bằng openssl; đổi một byte thân, khóa, giờ hay lệch quá 300 giây đều bị từ chối.
func TestSePay_VerifyRouted(t *testing.T) {
	t.Parallel()
	at := time.Unix(1798687603, 0)
	check := func(name string, s sepay.Source, body []byte, h http.Header, want bool) {
		t.Helper()
		got, err := s.VerifyRouted(t.Context(), body, h, routeA)
		if err != nil || got != want {
			t.Errorf("%s: %v %v, muốn %v", name, got, err, want)
		}
	}
	// printf '1798687603.{"id":1}' | openssl dgst -sha256 -hmac 'khoa-webhook-shop-a'
	const vector = "sha256=7ad153180f37defbfa65a893fccd7773cd7ff6fb843879faae6353e4b9775a6a"
	check("vector", source(at), []byte(`{"id":1}`), headers(vector, at), true)

	body := sample(t)
	good := signed(keyA, body, at)
	check("đúng", source(at), body, good, true)
	check("trễ 300 giây", source(at.Add(300*time.Second)), body, good, true)
	check("trễ 301 giây", source(at.Add(301*time.Second)), body, good, false)
	check("sớm 301 giây", source(at.Add(-301*time.Second)), body, good, false)
	check("thân bị sửa", source(at), append([]byte(" "), body...), good, false)
	check("khóa shop khác", source(at), body, signed(keyB, body, at), false)
	check("đổi giờ, giữ chữ ký", source(at), body, headers(good.Get("X-SePay-Signature"), at.Add(time.Second)), false)
	check("thiếu chữ ký", source(at), body, http.Header{}, false)
	check("thiếu tiền tố", source(at), body, headers(strings.TrimPrefix(good.Get("X-SePay-Signature"), "sha256="), at), false)
	check("chữ ký không phải hex", source(at), body, headers("sha256=zz", at), false)
	check("khóa rỗng", sepay.Source{
		Now: func() time.Time { return at },
		Verify: func(_ context.Context, _ string, check func(logging.Secret) bool) (bool, error) {
			return check(""), nil
		},
	}, body, signed("", body, at), false)
	bad := signed(keyA, body, at)
	bad.Set("X-SePay-Timestamp", "hom nay")
	check("giờ không phải số", source(at), body, bad, false)
	if source(at).VerifySignature(body, good) {
		t.Error("đường không có khóa tuyến mà chữ ký đúng")
	}

	boom := errors.New("database ngừng")
	broken := sepay.Source{
		Now:    func() time.Time { return at },
		Verify: func(context.Context, string, func(logging.Secret) bool) (bool, error) { return false, boom },
	}
	if ok, err := broken.VerifyRouted(t.Context(), body, good, routeA); ok || !errors.Is(err, boom) {
		t.Errorf("không kiểm được: %v %v", ok, err)
	}
}

// Gói ký bằng khóa của shop A không vào được đường của shop B, và ngược lại.
func TestSePay_OtherTenant(t *testing.T) {
	t.Parallel()
	at := time.Unix(1798687603, 0)
	body := sample(t)
	for _, c := range []struct {
		key, route string
		want       bool
	}{{keyA, routeA, true}, {keyA, routeB, false}, {keyB, routeA, false}, {keyB, routeB, true}, {keyA, strings.Repeat("C", 32), false}} {
		if got, err := source(at).VerifyRouted(t.Context(), body, signed(c.key, body, at), c.route); err != nil || got != c.want {
			t.Errorf("khóa %s, đường %s: %v %v", c.key, c.route[:1], got, err)
		}
	}
}

// SePay chỉ tính là thành công khi thân trả lời là {"success": true}.
func TestSePay_Ack(t *testing.T) {
	t.Parallel()
	var got map[string]bool
	if err := json.Unmarshal(sepay.Source{}.AckBody(), &got); err != nil || !got["success"] || len(got) != 1 {
		t.Errorf("trả lời: %v %v", got, err)
	}
}
