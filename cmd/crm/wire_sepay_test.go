package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/metrics"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/webhooks"
	"elimaz.com.vn/crm/internal/testkit"
)

// sepayEnv là vai trò ingest thật (ingestHandler) trên database thử, một shop có tài khoản SePay.
type sepayEnv struct {
	s      *testkit.Staff
	m3     m3Parts
	reg    *metrics.Registry
	url    string
	tenant uuid.UUID
}

const sepayWebhookKey = "khoa-webhook-thu"

func newSepayEnv(t *testing.T) *sepayEnv {
	t.Helper()
	e := &sepayEnv{s: testkit.OpenStaff(t), reg: metrics.NewRegistry()}
	e.tenant = e.s.Tenant(t, "A")
	cfg := config.Config{
		Role: config.RoleIngest, Env: "production", SpoolDir: t.TempDir(), SelftestWebhookSecret: strings.Repeat("s", 32),
		FieldEncKeys: "k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
	}
	m3, err := wireM3(config.RoleWorker, cfg, m3Deps{DB: e.s.App, Metrics: e.reg})
	if err != nil {
		t.Fatal(err)
	}
	e.m3 = m3
	testkit.InTenant(t, e.s.App, e.tenant, func(tx pgx.Tx) error {
		acc, err := m3.Cash.Service.CreateProviderAccount(t.Context(), tx, e.tenant, cash.ProviderAccountInput{
			Provider: cash.ProviderSePay, BankBin: "970422", BankName: "MB", AccountNumber: "0123456789012",
			AccountName: "HKD THU", Status: cash.ProviderAccountActive,
		})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		e.url = acc.WebhookURL
		_, err = m3.Cash.Service.PutProviderKeys(t.Context(), tx, acc.ID, acc.Version, cash.ProviderKeys{Webhook: sepayWebhookKey})
		return err //nolint:wrapcheck // test
	})
	h, err := ingestHandler(cfg, e.s.App, e.reg, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	e.url = srv.URL + e.url
	return e
}

// post gửi body ký bằng key; trả mã và thân câu trả lời.
func (e *sepayEnv) post(t *testing.T, key string, body []byte) (int, string) {
	t.Helper()
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	m := hmac.New(sha256.New, []byte(key))
	m.Write([]byte(ts + "."))
	m.Write(body)
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, e.url, bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("X-SePay-Timestamp", ts)
	req.Header.Set("X-SePay-Signature", "sha256="+hex.EncodeToString(m.Sum(nil)))
	status, _, got := testkit.Do(t, req)
	return status, strings.TrimSpace(string(got))
}

// work chạy mọi việc tách gói và việc vào đang có bằng handler thật của worker, trả lỗi đầu tiên.
func (e *sepayEnv) work(t *testing.T) {
	t.Helper()
	hs, err := newInbound(e.reg, nil, e.m3, m4Parts{})
	if err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{webhooks.SplitKind.Name, webhooks.InboundKind(cash.ProviderSePay).Name} {
		for _, j := range e.jobs(t, kind) {
			for _, h := range hs {
				if h.Kind().Name != kind {
					continue
				}
				tenant := e.tenant // việc tách không có tenant: chạy trong ngữ cảnh nào cũng được
				if err := tenancy.WithTenant(t.Context(), e.s.App, tenant, func(tx pgx.Tx) error {
					_, err := h.Handle(t.Context(), j, tx)
					return err //nolint:wrapcheck // test
				}); err != nil {
					t.Fatalf("%s: %v", kind, err)
				}
			}
		}
	}
}

func (e *sepayEnv) jobs(t *testing.T, kind string) (out []queue.Job) {
	t.Helper()
	testkit.InTenant(t, e.s.App, e.tenant, func(tx pgx.Tx) error {
		rows, err := tx.Query(t.Context(), "SELECT id, tenant_id, payload FROM platform.jobs WHERE kind = $1 ORDER BY id", kind)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		defer rows.Close()
		for rows.Next() {
			var j queue.Job
			var payload []byte
			if err := rows.Scan(&j.ID, &j.TenantID, &payload); err != nil {
				return err //nolint:wrapcheck // test
			}
			j.Payload = json.RawMessage(payload)
			out = append(out, j)
		}
		return rows.Err()
	})
	return out
}

func (e *sepayEnv) count(t *testing.T, sql string) int64 {
	t.Helper()
	return int64(e.s.CountIn(t, e.tenant, sql))
}

// Trọn đường webhook: ingest thật kiểm chữ ký bằng khóa trong database, trả đúng thân SePay đòi; worker tách gói rồi ghi giao dịch.
// Gửi lại cùng giao dịch vẫn trả thành công, không thêm dòng. Ký sai khóa → 401, không lưu gì.
func TestSePayWebhook_EndToEnd(t *testing.T) {
	e := newSepayEnv(t)
	body, err := os.ReadFile("../../internal/adapters/sepay/testdata/webhook_in_testmode.json")
	if err != nil {
		t.Fatal(err)
	}
	if status, got := e.post(t, "khoa-khac", body); status != http.StatusUnauthorized {
		t.Fatalf("ký sai khóa: %d %s", status, got)
	}
	for _, b := range [][]byte{body, append([]byte("\n"), body...)} { // lần hai: cùng giao dịch, thân khác vài byte
		if status, got := e.post(t, sepayWebhookKey, b); status != http.StatusOK || got != `{"success": true}` {
			t.Fatalf("ký đúng: %d %s", status, got)
		}
	}
	e.work(t)
	if n := e.count(t, `SELECT count(*) FROM cash.bank_transactions WHERE provider_txn_id = '69345' AND amount = 1000000
		AND state = 'review' AND review_reason = 'unmatched' AND transfer_code = 'ELZ7K2M9PQR' AND provider_code = 'elz7k2m9pqr'`); n != 1 {
		t.Errorf("%d giao dịch, muốn 1", n)
	}
	if n := e.count(t, "SELECT count(*) FROM cash.payment_provider_accounts WHERE last_webhook_at IS NOT NULL"); n != 1 {
		t.Error("không ghi lúc nhận webhook gần nhất")
	}
}

// Tiền ra: trả thành công cho SePay, không ghi giao dịch hay tiền, có đếm.
func TestIngest_OutgoingIgnored(t *testing.T) {
	e := newSepayEnv(t)
	body := []byte(`{"id":7,"transferType":"out","transferAmount":5000,"transactionDate":"2026-12-31 10:26:41","content":"x"}`)
	if status, got := e.post(t, sepayWebhookKey, body); status != http.StatusOK || got != `{"success": true}` {
		t.Fatalf("tiền ra: %d %s", status, got)
	}
	e.work(t)
	if n := e.count(t, "SELECT (SELECT count(*) FROM cash.bank_transactions) + (SELECT count(*) FROM cash.payments)"); n != 0 {
		t.Errorf("tiền ra mà có %d dòng", n)
	}
	if !slices.ContainsFunc(e.reg.Drain(), func(r metrics.Row) bool { return r.Name == "inbound_skipped" && r.Label == "sepay:out" && r.Count == 1 }) {
		t.Error("không đếm tiền ra")
	}
}
