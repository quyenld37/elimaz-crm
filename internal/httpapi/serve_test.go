package httpapi

import (
	"bytes"
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/testkit"
)

// testServer: máy chủ thật (NewServer, bảng Routes) trên database của staff, kiểm thẻ bằng máy chủ khóa keys.
// lockTimeout > 0 thay lock_timeout của WriteTx.
func testServer(t *testing.T, staff *testkit.Staff, keys *cfaccesstest.AccessKeys, lockTimeout time.Duration) http.Handler {
	t.Helper()
	return NewServer(testServerDeps(t, staff, keys, lockTimeout))
}

// testServerDeps là Deps mà testServer dùng (database của staff, kiểm thẻ bằng keys), cho test dựng chain riêng.
func testServerDeps(t *testing.T, staff *testkit.Staff, keys *cfaccesstest.AccessKeys, lockTimeout time.Duration) Deps {
	t.Helper()
	authE := &authEnv{t: t, keys: keys}
	return Deps{
		Config: config.Config{ConsoleOrigins: []string{testOrigin}}, DB: staff.App,
		Logger: slog.New(slog.NewJSONHandler(&lockedBuffer{buf: &bytes.Buffer{}}, nil)), Access: authE.verifier(),
		WriteLockTimeout: lockTimeout,
	}
}

// serveAs gửi yêu cầu tới srv với thẻ Access hợp lệ của email (có bước hai); yêu cầu ghi có Origin, Content-Type
// JSON; key khác rỗng thì đặt Idempotency-Key.
func serveAs(srv http.Handler, keys *cfaccesstest.AccessKeys, method, path, email, key, body string) *httptest.ResponseRecorder {
	return serveTyped(srv, keys, method, path, email, key, "application/json", body)
}

// serveTyped như serveAs, thân ghi mang kiểu ctype (writeContentType của route).
func serveTyped(srv http.Handler, keys *cfaccesstest.AccessKeys, method, path, email, key, ctype, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequestWithContext(context.Background(), method, path, strings.NewReader(body))
	req.Header.Set("Cf-Access-Jwt-Assertion", keys.Sign(cfaccesstest.AccessClaims{Email: email, AUD: testAUD, MFA: []string{"mfa"}}))
	if method != http.MethodGet {
		req.Header.Set("Origin", testOrigin)
		req.Header.Set("Content-Type", ctype)
	}
	if key != "" {
		req.Header.Set("Idempotency-Key", key)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

// putAs trả hàm gửi PUT tới path dưới tên email, mỗi lần một khóa chống trùng mới (prefix-1, prefix-2…); trả mã và thân JSON.
func putAs(t *testing.T, srv http.Handler, keys *cfaccesstest.AccessKeys, path, prefix string) func(email, body string) (int, map[string]any) {
	t.Helper()
	n := 0
	return func(email, body string) (int, map[string]any) {
		t.Helper()
		n++
		rec := serveAs(srv, keys, http.MethodPut, path, email, fmt.Sprintf("%s-%d", prefix, n), body)
		return rec.Code, decodeJSON(t, rec)
	}
}

// auditCount trả hàm đếm dòng audit của action trên chính tenant (entity_id là mã tenant) khớp thêm điều kiện where.
func auditCount(t *testing.T, staff *testkit.Staff, tenant uuid.UUID, action string) func(where string) int {
	t.Helper()
	return func(where string) int {
		t.Helper()
		return staff.CountIn(t, tenant, `SELECT count(*) FROM identity.audit_logs
			WHERE action = $1 AND entity_id = $2 AND `+where, action, tenant.String())
	}
}
