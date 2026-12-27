package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"golang.org/x/term"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/metrics"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// identityCommand là nhóm lệnh `crm identity …`; hiện chỉ có `set-password` (PQ-8, ADR-53): đặt mật khẩu cho chủ shop và
// nhân viên ngay trên máy chủ, khi chưa ai đăng nhập được hoặc chủ quên mật khẩu.
const identityCommand = "identity"

var (
	errSetPasswordUsage = errors.New("cách gọi (CRM_ROLE=migrate): `crm identity set-password --username <tên> [--email <email>]`; " +
		"--email khi người đó chưa có tên đăng nhập. Mật khẩu gõ ở bàn phím, không nhận qua tham số hay biến môi trường")
	errNoTerminal       = errors.New("mật khẩu chỉ đọc từ bàn phím: chạy lệnh trong một terminal (docker compose run -it, ssh -t)")
	errPasswordMismatch = errors.New("hai lần gõ không giống nhau, chưa đổi gì")
	errNotConfirmed     = errors.New("tên đăng nhập gõ lại không khớp, chưa đổi gì")
)

// askLine hiện prompt rồi đọc một dòng từ bàn phím.
type askLine func(prompt string) (string, error)

// keyboard là hai cách đọc bàn phím: secret không hiện chữ, line hiện chữ.
type keyboard struct{ secret, line askLine }

func isIdentityCommand(args []string) bool { return len(args) >= 1 && args[0] == identityCommand }

// terminal đọc từ bàn phím của in; in không phải terminal (đường ống, tệp) → errNoTerminal.
func terminal(in *os.File, out io.Writer) keyboard {
	secret := func(prompt string) (string, error) {
		fd := int(in.Fd()) //nolint:gosec // số hiệu tệp nhỏ, không tràn
		if !term.IsTerminal(fd) {
			return "", errNoTerminal
		}
		_, _ = fmt.Fprint(out, prompt)
		b, err := term.ReadPassword(fd)
		_, _ = fmt.Fprintln(out)
		if err != nil {
			return "", fmt.Errorf("đọc mật khẩu: %w", err)
		}
		return string(b), nil
	}
	line := func(prompt string) (string, error) {
		_, _ = fmt.Fprint(out, prompt)
		s, err := bufio.NewReader(in).ReadString('\n')
		if err != nil {
			return "", fmt.Errorf("đọc bàn phím: %w", err)
		}
		return s, nil
	}
	return keyboard{secret: secret, line: line}
}

// confirmTarget in người sẽ bị đổi rồi đòi gõ lại đúng tên đăng nhập; khác → errNotConfirmed. Tên hiển thị in bằng %q: nhân
// viên tự đặt được tên này, ký tự điều khiển trong đó không được vẽ lại màn hình.
func confirmTarget(t identity.ServerTarget, ask askLine, out io.Writer) error {
	note := ""
	if !t.HasUsername {
		note = " (gán mới, sau này không đổi được)"
	}
	_, _ = fmt.Fprintf(out, "Sẽ đặt mật khẩu cho %q, tên đăng nhập %s%s\n", t.DisplayName, t.Username, note)
	typed, err := ask("Gõ lại tên đăng nhập để xác nhận: ")
	if err != nil {
		return err
	}
	if strings.TrimSpace(typed) != t.Username {
		return errNotConfirmed
	}
	return nil
}

func setPasswordExit(err error, stderr io.Writer) int {
	return oneOffExit(identityCommand+" set-password", []error{
		errSetPasswordUsage, errNoTerminal, errPasswordMismatch, errNotConfirmed, identity.ErrPasswordPolicy, identity.ErrStaffNotFound,
		identity.ErrUsernameTaken, identity.ErrUsernameFixed,
	}, err, stderr)
}

// parseSetPassword đọc tham số sau `identity`; tham số lạ (kể cả thử truyền mật khẩu) → errSetPasswordUsage, lỗi không nhắc
// lại giá trị đã gõ.
func parseSetPassword(args []string) (username, email string, err error) {
	if len(args) == 0 || args[0] != "set-password" {
		return "", "", errSetPasswordUsage
	}
	fs := flag.NewFlagSet("set-password", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	name := fs.String("username", "", "tên đăng nhập")
	mail := fs.String("email", "", "email của người chưa có tên đăng nhập")
	if fs.Parse(args[1:]) != nil || fs.NArg() != 0 {
		return "", "", errSetPasswordUsage
	}
	username, ok := identity.NormalizeUsername(*name)
	if !ok {
		return "", "", errSetPasswordUsage
	}
	return username, identity.NormalizeEmail(*mail), nil
}

// runIdentity chạy `crm identity set-password` bằng chủ bảng: hỏi mật khẩu hai lần, kiểm luật, băm, in người sẽ bị đổi và
// đòi gõ lại tên đăng nhập, ghi chỉ số để worker
// gửi cảnh báo gấp, rồi đổi mật khẩu, đóng mọi phiên và xóa mọi máy quen trong một transaction. Không ghi được chỉ số thì
// không đổi gì: việc này không được xảy ra mà không ai biết.
func runIdentity(ctx context.Context, cfg config.Config, args []string, kb keyboard, stdout io.Writer, logger *slog.Logger) error {
	username, email, err := parseSetPassword(args)
	if err != nil {
		return err
	}
	if cfg.Migrate == nil {
		return errSetPasswordUsage
	}
	pw, err := kb.secret("Mật khẩu mới: ")
	if err != nil {
		return err
	}
	again, err := kb.secret("Gõ lại mật khẩu mới: ")
	if err != nil {
		return err
	}
	if pw != again {
		return errPasswordMismatch
	}
	hash, err := identity.NewHasher(identity.HasherOptions{}).HashPassword(ctx, username, pw)
	if err != nil {
		return err //nolint:wrapcheck // identity đã bọc, không mang mật khẩu
	}
	owner, err := openOwner(ctx, cfg)
	if err != nil {
		return err
	}
	defer owner.Pool.Close()
	tenantID, err := tenantOfStaff(ctx, owner, username, email)
	if err != nil {
		return err
	}
	var target identity.ServerTarget
	err = tenancy.WithTenant(ctx, owner, tenantID, func(tx pgx.Tx) (err error) {
		target, err = identity.FindServerTarget(ctx, tx, username, email)
		return err //nolint:wrapcheck // sentinel của identity
	})
	if err != nil {
		return fmt.Errorf("tìm nhân viên: %w", err)
	}
	if err := confirmTarget(target, kb.line, stdout); err != nil {
		return err
	}
	reg := metrics.NewRegistry()
	reg.Inc(identity.MetricPasswordServer, "", 1)
	flusher := &metrics.Flusher{DB: owner, Reg: reg, Process: metrics.ProcessName(cfg.Role), Role: cfg.Role, Log: logger}
	if err := flusher.Flush(ctx, time.Now()); err != nil {
		return fmt.Errorf("ghi chỉ số để cảnh báo, chưa đổi mật khẩu: %w", err)
	}
	err = tenancy.WithTenant(ctx, owner, tenantID, func(tx pgx.Tx) error {
		return identity.SetPasswordFromServer(ctx, tx, tenantID, target, hash)
	})
	if err != nil {
		return fmt.Errorf("đặt mật khẩu: %w", err)
	}
	_, _ = fmt.Fprintf(stdout, "đã đặt mật khẩu cho %q, tên đăng nhập %s; đã đóng mọi phiên và xóa mọi máy quen của người này\n",
		target.DisplayName, target.Username)
	return nil
}

// tenantOfStaff tìm shop theo tên đăng nhập, chưa có tên thì theo email.
func tenantOfStaff(ctx context.Context, d *db.DB, username, email string) (uuid.UUID, error) {
	for _, r := range [][2]string{{identity.RouteKindStaffUsername, username}, {identity.RouteKindStaffEmail, email}} {
		if r[1] == "" {
			continue
		}
		id, ok, err := tenancy.Resolve(ctx, d, r[0], r[1])
		if err != nil {
			return uuid.Nil, fmt.Errorf("tìm shop của nhân viên: %w", err)
		}
		if ok {
			return id, nil
		}
	}
	return uuid.Nil, identity.ErrStaffNotFound
}
