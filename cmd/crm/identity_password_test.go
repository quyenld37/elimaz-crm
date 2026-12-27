package main

import (
	"bytes"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/testkit"
)

const typedPassword = "con mèo thứ 8 ngủ"

// typing là bàn phím gõ lần lượt các dòng: hai lần mật khẩu rồi tên đăng nhập xác nhận.
func typing(lines ...string) keyboard {
	next := func(string) (string, error) {
		if len(lines) == 0 {
			return "", errNoTerminal
		}
		line := lines[0]
		lines = lines[1:]
		return line, nil
	}
	return keyboard{secret: next, line: next}
}

func TestConfirmTarget(t *testing.T) {
	target := identity.ServerTarget{Username: "lan.kho", DisplayName: "Lan\x1b[2K Kho", HasUsername: true}
	for typed, want := range map[string]error{
		"lan.kho": nil, "lan.kho\r\n": nil, "": errNotConfirmed, "y": errNotConfirmed, "lan.kho2": errNotConfirmed, "Lan": errNotConfirmed,
	} {
		var out bytes.Buffer
		if err := confirmTarget(target, typing(typed).line, &out); !errors.Is(err, want) {
			t.Errorf("gõ %q: %v, mong %v", typed, err, want)
		}
		if s := out.String(); !strings.Contains(s, "tên đăng nhập lan.kho\n") || !strings.Contains(s, "Kho") || strings.Contains(s, "\x1b") {
			t.Errorf("màn hình: %q", s)
		}
	}
	var out bytes.Buffer
	target.HasUsername = false
	if err := confirmTarget(target, typing().line, &out); !errors.Is(err, errNoTerminal) || !strings.Contains(out.String(), "gán mới") {
		t.Errorf("mất bàn phím giữa chừng: %v, %q", err, out.String())
	}
}

// Mật khẩu không đi qua tham số, đường ống hay biến môi trường; tham số lạ bị từ chối trước khi hỏi và trước khi mở
// database, và câu lỗi không nhắc lại giá trị đã gõ.
func TestIdentitySetPassword_NotInArgs(t *testing.T) {
	log := slog.New(slog.DiscardHandler)
	cfg := config.Config{Role: config.RoleMigrate, Migrate: &config.MigrateConfig{OwnerURL: "postgres://khong-co:1/x"}}
	asked := false
	note := func(string) (string, error) { asked = true; return typedPassword, nil }
	ask := keyboard{secret: note, line: note}
	for _, args := range [][]string{
		{},
		{"la"},
		{"set-password"},
		{"set-password", "--username", "a"},
		{"set-password", "--username", "lan.kho", typedPassword},
		{"set-password", "--username", "lan.kho", "--password", typedPassword},
		{"set-password", "--username", "lan.kho", "--password=" + typedPassword},
	} {
		var out, errOut bytes.Buffer
		err := runIdentity(t.Context(), cfg, args, ask, &out, log)
		if !errors.Is(err, errSetPasswordUsage) {
			t.Errorf("%d tham số: mong errSetPasswordUsage, có %v", len(args), err)
		}
		if code := setPasswordExit(err, &errOut); code == 0 || strings.Contains(out.String()+errOut.String(), typedPassword) {
			t.Errorf("mã thoát %d, in %q", code, out.String()+errOut.String())
		}
	}
	if asked {
		t.Error("tham số sai mà vẫn hỏi mật khẩu")
	}

	file := filepath.Join(t.TempDir(), "mat-khau")
	if err := os.WriteFile(file, []byte(typedPassword+"\n"+typedPassword+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	piped, err := os.Open(file) //nolint:gosec // tệp tạm của test
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = piped.Close() }()
	args := []string{"set-password", "--username", "lan.kho"}
	var out bytes.Buffer
	if err := runIdentity(t.Context(), cfg, args, terminal(piped, &out), &out, log); !errors.Is(err, errNoTerminal) {
		t.Errorf("đọc từ tệp: %v", err)
	}
	if err := runIdentity(t.Context(), cfg, args, typing(typedPassword, typedPassword+"x"), &out, log); !errors.Is(err, errPasswordMismatch) {
		t.Errorf("hai lần gõ khác nhau: %v", err)
	}
	if err := runIdentity(t.Context(), cfg, args, typing("cây LAN.KHO số 7", "cây LAN.KHO số 7"), &out, log); !errors.Is(err, identity.ErrPasswordPolicy) {
		t.Errorf("mật khẩu chứa tên: %v", err)
	}
}

func TestIdentitySetPassword(t *testing.T) {
	_, ownerURL, appURL := testkit.StartPostgres(t)
	cfg := migrateCfg("production", appURL, ownerURL)
	owner, err := openOwner(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(owner.Pool.Close)
	s := &testkit.Staff{Owner: owner, App: owner}
	s.Tenant(t, "A")
	b := s.Tenant(t, "B")
	lan := s.User(t, b, "chu@elimaz.test", "active")
	s.Login(t, b, s.User(t, b, "khac@elimaz.test", "active"), "da.co", "")

	confirm := "lan.kho"
	run := func(args ...string) (string, error) {
		var out, logs bytes.Buffer
		err := runIdentity(t.Context(), cfg, append([]string{"set-password"}, args...), typing(typedPassword, typedPassword, confirm), &out,
			slog.New(slog.NewTextHandler(&logs, nil)))
		if strings.Contains(out.String()+logs.String(), typedPassword) {
			t.Error("mật khẩu lọt ra màn hình hay log")
		}
		return out.String(), err
	}
	if _, err := run("--username", "lan.kho"); !errors.Is(err, identity.ErrStaffNotFound) {
		t.Fatalf("chưa có tên đăng nhập, thiếu --email: %v", err)
	}
	if _, err := run("--username", "da.co", "--email", "chu@elimaz.test"); !errors.Is(err, identity.ErrUsernameTaken) {
		t.Fatalf("tên của người khác: %v", err)
	}
	confirm = "da.co"
	if _, err := run("--username", "lan.kho", "--email", "chu@elimaz.test"); !errors.Is(err, errNotConfirmed) {
		t.Fatalf("gõ lại sai tên: %v", err)
	}
	if n := s.CountIn(t, b, `SELECT (SELECT count(*) FROM identity.user_credentials)
		+ (SELECT count(*) FROM identity.users WHERE username = 'lan.kho')`) + s.Count(t, "SELECT count(*) FROM platform.metrics_minute"); n != 0 {
		t.Fatalf("gõ lại sai tên mà vẫn ghi %d dòng", n)
	}
	confirm = "lan.kho"
	if out, err := run("--username", "Lan.Kho", "--email", "Chu@elimaz.test"); err != nil || !strings.Contains(out, "đã đặt mật khẩu cho") ||
		!strings.Contains(out, "tên đăng nhập lan.kho; đã đóng") {
		t.Fatalf("lần đầu: %q %v", out, err)
	}
	if _, err := run("--username", "lan.khac", "--email", "chu@elimaz.test"); !errors.Is(err, identity.ErrUsernameFixed) {
		t.Fatalf("đổi tên đăng nhập: %v", err)
	}
	s.Exec(t, b, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), `UPDATE identity.user_credentials SET failed_count = 5, locked_until = now() + interval '15 minutes'
			WHERE user_id = $1`, lan); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), `INSERT INTO identity.user_devices (tenant_id, user_id, code_hash, created_at, last_used_at, expires_at)
			VALUES ($1, $2, sha256('may'), now(), now(), now() + interval '1 day')`, b, lan)
		return err //nolint:wrapcheck // test
	})
	if _, err := run("--username", "lan.kho"); err != nil {
		t.Fatalf("lần hai, không cần --email: %v", err)
	}
	if n := s.CountIn(t, b, `SELECT count(*) FROM identity.user_credentials WHERE user_id = $1 AND failed_count = 0
		AND locked_until IS NULL AND NOT EXISTS (SELECT 1 FROM identity.user_devices WHERE user_id = $1)`, lan); n != 1 {
		t.Error("đặt lại phải xóa khóa tạm và mọi máy quen")
	}
	if n := s.CountIn(t, b, `SELECT count(*) FROM identity.audit_logs WHERE action = 'identity.password.server'
		AND actor_type = 'system' AND entity_id = $1`, lan.String()); n != 2 {
		t.Errorf("%d dòng nhật ký, mong 2", n)
	}
	if n := s.Count(t, "SELECT count(*) FROM platform.metrics_minute WHERE name = $1", identity.MetricPasswordServer); n == 0 {
		t.Error("thiếu chỉ số để worker gửi cảnh báo gấp")
	}
}
