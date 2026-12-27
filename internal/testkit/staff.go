package testkit

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/websites"
)

// Staff là database thử đã migrate kèm hai pool: App (crm_app, như tiến trình api) và Owner (chủ bảng, để dựng dữ
// liệu nhân viên, vai trò, phạm vi mà crm_app không được ghi). Mọi dòng của bảng có RLS được ghi trong
// tenancy.WithTenant (FORCE RLS áp cả cho chủ bảng).
type Staff struct {
	App   *db.DB
	Owner *db.DB
}

// OpenStaff tạo database thử và mở hai pool; đóng khi test xong.
func OpenStaff(t testing.TB) *Staff {
	t.Helper()
	_, ownerURL, appURL := StartPostgres(t)
	return openStaff(t, ownerURL, appURL)
}

// openStaff mở hai pool tới database thử đã có (chủ bảng ownerURL, crm_app appURL); đóng khi test xong.
func openStaff(t testing.TB, ownerURL, appURL string) *Staff {
	t.Helper()
	s := &Staff{}
	for _, p := range []struct {
		dst **db.DB
		url string
	}{{&s.App, appURL}, {&s.Owner, ownerURL}} {
		d, err := db.Open(t.Context(), p.url, db.PoolOptions{MaxConns: 4})
		if err != nil {
			t.Fatalf("testkit: mở pool thử: %v", err)
		}
		t.Cleanup(d.Pool.Close)
		*p.dst = d
	}
	return s
}

// Tenant chèn một tenant có website mặc định (như tenancy.SeedTenant) và trả mã của nó.
func (s *Staff) Tenant(t testing.TB, name string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	if err := s.Owner.Pool.QueryRow(t.Context(), "INSERT INTO platform.tenants (name) VALUES ($1) RETURNING id", name).Scan(&id); err != nil {
		t.Fatalf("testkit: chèn tenant: %v", err)
	}
	s.Exec(t, id, func(tx pgx.Tx) error { return websites.EnsureDefault(t.Context(), tx, id) })
	return id
}

// Site trả mã website mặc định của tenant.
func (s *Staff) Site(t testing.TB, tenant uuid.UUID) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		w, err := websites.Default(t.Context(), tx)
		id = w.ID
		return err //nolint:wrapcheck // test
	})
	return id
}

// AddSite thêm website phụ code cho tenant và trả mã của nó.
func (s *Staff) AddSite(t testing.TB, tenant uuid.UUID, code string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `INSERT INTO platform.websites (tenant_id, code, name, domain)
			VALUES ($1, $2, 'Phụ', $2 || '.test') RETURNING id`, tenant, code).Scan(&id)
	})
	return id
}

// User chèn nhân viên (status active hoặc locked) và dòng định tuyến staff_email → tenant; trả mã user.
func (s *Staff) User(t testing.TB, tenantID uuid.UUID, email, status string) uuid.UUID {
	t.Helper()
	ctx := t.Context()
	if _, err := s.Owner.Pool.Exec(ctx,
		"INSERT INTO platform.tenant_routes (kind, external_key, tenant_id) VALUES ('staff_email', $1, $2)",
		strings.ToLower(email), tenantID); err != nil {
		t.Fatalf("testkit: chèn định tuyến email: %v", err)
	}
	var id uuid.UUID
	s.Exec(t, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx,
			"INSERT INTO identity.users (tenant_id, email, display_name, status) VALUES ($1, $2, $3, $4) RETURNING id",
			tenantID, email, email, status).Scan(&id)
	})
	return id
}

// Login đặt tên đăng nhập (kèm dòng định tuyến staff_username) và chuỗi băm mật khẩu cho user (ADR-53). hash rỗng: có tên
// mà chưa đặt mật khẩu.
func (s *Staff) Login(t testing.TB, tenantID, userID uuid.UUID, username, hash string) {
	t.Helper()
	ctx := t.Context()
	s.Exec(t, tenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT platform.put_tenant_route('staff_username', $1)", username); err != nil {
			return fmt.Errorf("ghi tuyến tên đăng nhập: %w", err)
		}
		if _, err := tx.Exec(ctx, "UPDATE identity.users SET username = $2 WHERE id = $1", userID, username); err != nil {
			return fmt.Errorf("đặt tên đăng nhập: %w", err)
		}
		if hash == "" {
			return nil
		}
		_, err := tx.Exec(ctx, "INSERT INTO identity.user_credentials (tenant_id, user_id, password_hash) VALUES ($1, $2, $3)",
			tenantID, userID, hash)
		return err //nolint:wrapcheck // Exec báo lỗi kèm ngữ cảnh
	})
}

// Grant cộng các quyền perms vào quyền riêng của user (identity.staff_access, ADR-50). Phạm vi "warehouse", "page" (scopeID)
// thêm một kho, một Page vào danh sách được giao và áp cho mọi quyền theo đích của người đó; quyền không có hiệu lực ở
// phạm vi hẹp đó (keptAt) thì bỏ, như identity.ConvertAccess. Phạm vi "all" không nới danh sách đã có. Vẫn ghi một vai trò
// và dòng user_role_grants của mô hình cũ, cho test của migration và của bước chuyển người.
func (s *Staff) Grant(t testing.TB, tenantID, userID uuid.UUID, perms []string, scopeType, scopeID string) {
	t.Helper()
	s.GrantOld(t, tenantID, userID, perms, scopeType, scopeID)
	own := []string{}
	for _, p := range perms {
		if keptAt(t, p, scopeType) {
			own = append(own, p)
		}
	}
	var warehouses []uuid.UUID
	var pages []string
	switch scopeType {
	case "warehouse":
		id, err := uuid.Parse(scopeID)
		if err != nil {
			t.Fatalf("testkit: mã kho %q không phải uuid", scopeID)
		}
		warehouses = []uuid.UUID{id}
	case "page":
		pages = []string{scopeID}
	}
	s.Exec(t, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO identity.staff_access AS a (tenant_id, user_id, warehouse_ids, page_ids, own_permissions)
			VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (tenant_id, user_id) DO UPDATE SET
				warehouse_ids = a.warehouse_ids || EXCLUDED.warehouse_ids,
				page_ids = a.page_ids || EXCLUDED.page_ids,
				own_permissions = ARRAY(SELECT v.permission FROM identity.staff_permissions_v AS v WHERE v.user_id = a.user_id
					UNION SELECT unnest(EXCLUDED.own_permissions))`,
			tenantID, userID, warehouses, pages, own)
		return err //nolint:wrapcheck // Exec báo lỗi kèm ngữ cảnh
	})
}

// GrantOld chỉ ghi mô hình cũ: một vai trò mới có các quyền perms và một dòng user_role_grants. Người này chưa có quyền
// hiệu lực nào tới khi identity.ConvertAccess chạy.
func (s *Staff) GrantOld(t testing.TB, tenantID, userID uuid.UUID, perms []string, scopeType, scopeID string) {
	t.Helper()
	ctx := t.Context()
	s.Exec(t, tenantID, func(tx pgx.Tx) error {
		var roleID uuid.UUID
		if err := tx.QueryRow(ctx, "INSERT INTO identity.roles (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id",
			tenantID, "role-"+uuid.NewString()).Scan(&roleID); err != nil {
			return fmt.Errorf("chèn vai trò: %w", err)
		}
		for _, p := range perms {
			if _, err := tx.Exec(ctx, "INSERT INTO identity.role_permissions (tenant_id, role_id, permission) VALUES ($1, $2, $3)",
				tenantID, roleID, p); err != nil {
				return fmt.Errorf("chèn quyền: %w", err)
			}
		}
		_, err := tx.Exec(ctx, "INSERT INTO identity.user_role_grants (tenant_id, user_id, role_id, scope_type, scope_id) VALUES ($1, $2, $3, $4, $5)",
			tenantID, userID, roleID, scopeType, scopeID)
		return err //nolint:wrapcheck // Exec báo lỗi kèm ngữ cảnh
	})
}

// RevokeAll bỏ mọi quyền của user: chưa xếp nhóm, không quyền riêng.
func (s *Staff) RevokeAll(t testing.TB, tenantID, userID uuid.UUID) {
	t.Helper()
	s.Exec(t, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE identity.staff_access
			SET role_id = NULL, warehouse_ids = NULL, page_ids = NULL, own_permissions = NULL WHERE user_id = $1`, userID)
		return err //nolint:wrapcheck // Exec báo lỗi kèm ngữ cảnh
	})
}

// permissionScopes: loại phạm vi của từng quyền ("none", "toàn shop", "theo đích: warehouse", "theo đích: page") theo bảng
// của docs/quyen.md. testkit không nhập được identity; TestPermissionsDoc_MatchesCode giữ bảng khớp mã.
var permissionScopes = sync.OnceValues(func() (map[string]string, error) { //nolint:gochecknoglobals // đọc bảng một lần
	_, self, _, _ := runtime.Caller(0)
	raw, err := os.ReadFile(filepath.Join(filepath.Dir(self), "..", "..", "docs", "quyen.md"))
	if err != nil {
		return nil, fmt.Errorf("đọc bảng quyền: %w", err)
	}
	out := map[string]string{}
	for line := range strings.Lines(string(raw)) {
		if c := strings.Split(line, "|"); strings.HasPrefix(line, "| `") && len(c) > 2 {
			out[strings.Trim(c[1], " `")] = strings.TrimSpace(c[2])
		}
	}
	return out, nil
})

// keptAt cho biết quyền p gán ở phạm vi scopeType có hiệu lực ở đâu đó không, như identity.keptAt.
func keptAt(t testing.TB, p, scopeType string) bool {
	t.Helper()
	scopes, err := permissionScopes()
	if err != nil {
		t.Fatalf("testkit: %v", err)
	}
	target, byTarget := strings.CutPrefix(scopes[p], "theo đích: ")
	switch {
	case scopeType == "all":
		return true
	case scopes[p] == "toàn shop":
		return false
	case byTarget:
		return target == scopeType
	}
	return scopeType != "page" || p != "order.create"
}

// SetStatus đổi trạng thái user (active, locked).
func (s *Staff) SetStatus(t testing.TB, tenantID, userID uuid.UUID, status string) {
	t.Helper()
	s.Exec(t, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE identity.users SET status = $2 WHERE id = $1", userID, status)
		return err //nolint:wrapcheck // Exec báo lỗi kèm ngữ cảnh
	})
}

// SessionSeen trả last_seen_at của phiên đăng nhập duy nhất trong tenant.
func (s *Staff) SessionSeen(t testing.TB, tenantID uuid.UUID) (at time.Time) {
	t.Helper()
	s.Exec(t, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT last_seen_at FROM identity.user_sessions").Scan(&at)
	})
	return at.UTC()
}

// Exec chạy fn bằng chủ bảng trong ngữ cảnh tenant; lỗi làm test đỏ.
func (s *Staff) Exec(t testing.TB, tenantID uuid.UUID, fn func(pgx.Tx) error) {
	t.Helper()
	if err := s.TryExec(t.Context(), tenantID, fn); err != nil {
		t.Fatalf("testkit: ghi dữ liệu thử: %v", err)
	}
}

// TryExec như Exec nhưng trả lỗi (test mong lỗi, ví dụ vi phạm CHECK).
func (s *Staff) TryExec(ctx context.Context, tenantID uuid.UUID, fn func(pgx.Tx) error) error {
	return tenancy.WithTenant(ctx, s.Owner, tenantID, fn) //nolint:wrapcheck // trả nguyên cho test
}

// ProbeCounter tạo bảng thử probe.counter(tenant_id, key, n) không RLS mà crm_app đọc, chèn, sửa được: "nghiệp vụ"
// giả của test chống trùng (Task 9) và test đường ống, đếm số lần một thao tác ghi thật sự chạy.
func (s *Staff) ProbeCounter(t testing.TB) {
	t.Helper()
	for _, q := range []string{
		"CREATE SCHEMA probe",
		"CREATE TABLE probe.counter (tenant_id uuid NOT NULL, key text NOT NULL, n int NOT NULL, PRIMARY KEY (tenant_id, key))",
		"GRANT USAGE ON SCHEMA probe TO crm_app",
		"GRANT SELECT, INSERT, UPDATE ON probe.counter TO crm_app",
	} {
		if _, err := s.Owner.Pool.Exec(t.Context(), q); err != nil {
			t.Fatalf("testkit: dựng bảng thử probe.counter: %v", err)
		}
	}
}

// Count chạy câu đếm q bằng chủ bảng (ngoài ngữ cảnh tenant: bảng có RLS trả 0) và trả kết quả; lỗi làm test đỏ.
func (s *Staff) Count(t testing.TB, q string, args ...any) int {
	t.Helper()
	var n int
	if err := s.Owner.Pool.QueryRow(context.Background(), q, args...).Scan(&n); err != nil {
		t.Fatalf("testkit: %s: %v", q, err)
	}
	return n
}

// CountIn chạy câu đếm q bằng chủ bảng trong ngữ cảnh tenantID (đọc được bảng crm_app không đọc, như domain_events,
// audit_logs; RLS vẫn giới hạn trong tenant); lỗi làm test đỏ.
func (s *Staff) CountIn(t testing.TB, tenantID uuid.UUID, q string, args ...any) int {
	t.Helper()
	var n int
	if err := s.TryExec(t.Context(), tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), q, args...).Scan(&n)
	}); err != nil {
		t.Fatalf("testkit: đếm %q: %v", q, err)
	}
	return n
}
