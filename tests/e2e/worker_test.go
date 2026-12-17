package e2e

import (
	"context"
	"fmt"
	"os/exec"
	"syscall"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/testkit"
)

// Vai trò worker của tệp chạy thật chạy hàng đợi (Task 11): một việc chưa có handler được ghi khi worker đang chạy
// → worker nhận (NOTIFY) và đặt dead "no handler"; SIGTERM → thoát mã 0 (Stop tắt êm).
func TestWorkerRoleRunsQueue(t *testing.T) {
	t.Parallel()
	bin := buildBinary(t)
	_, ownerURL, appURL := testkit.StartPostgres(t)
	cmd, done, stdout, stderr := startRole(t, bin, roleEnv("worker", appURL, 0))
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	if err := waitHealthcheck(ctx, bin, roleEnv("worker", appURL, 0)); err != nil {
		t.Fatalf("worker chưa sẵn sàng: %v\n%s\n%s", err, stdout.String(), stderr.String())
	}
	owner, err := pgx.Connect(ctx, ownerURL)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = owner.Close(context.Background()) }()
	var id string
	if err := owner.QueryRow(ctx, `INSERT INTO platform.jobs (kind, mode, dedupe_key, on_lease_expired, max_attempts)
		VALUES ('e2e.unknown', 'transactional', 'k', 'retry', 8) RETURNING id::text`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	var status, lastError string
	for {
		if err := owner.QueryRow(ctx, "SELECT status, coalesce(last_error, '') FROM platform.jobs WHERE id = $1", id).
			Scan(&status, &lastError); err != nil {
			t.Fatalf("worker không xử lý việc: %v (status %q)\n%s", err, status, stdout.String())
		}
		if status != "pending" && status != "running" {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if status != "dead" || lastError != "no handler" {
		t.Fatalf("muốn dead/no handler, nhận %s/%s", status, lastError)
	}
	stopWorker(t, cmd, done, stdout, stderr)
}

// Vai trò worker chạy việc định kỳ (Task 13): khi khởi động, Ticker ghi hai lịch dọn và lịch tra lại lệnh in_doubt
// (Task 12, nối ở lượt 2 Task 14) vào platform.schedules và tạo việc; worker có handler nên việc dọn và việc tra lại
// thành done (không dead "no handler"); việc done và bản nhận webhook quá 30 ngày bị xóa.
func TestWorkerRoleRunsSchedules(t *testing.T) {
	t.Parallel()
	bin := buildBinary(t)
	_, ownerURL, appURL := testkit.StartPostgres(t)
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	owner, err := pgx.Connect(ctx, ownerURL)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = owner.Close(context.Background()) }()
	if _, err := owner.Exec(ctx, `INSERT INTO platform.tenants (name) VALUES ('a');
		INSERT INTO platform.jobs (kind, mode, dedupe_key, on_lease_expired, max_attempts, status, finished_at)
		VALUES ('e2e.old', 'transactional', 'k', 'retry', 8, 'done', now() - interval '31 days');
		INSERT INTO platform.webhook_deliveries (source, body_sha256, headers, body, received_at)
		VALUES ('selftest', repeat('a', 64), '{}', '\x7b7d', now() - interval '31 days')`); err != nil {
		t.Fatal(err)
	}
	seedBusinessData(ctx, t, owner)
	cmd, done, stdout, stderr := startRole(t, bin, roleEnv("worker", appURL, 0))
	for {
		var schedules, finished, resolved, old int
		if err := owner.QueryRow(ctx, `SELECT (SELECT count(*) FROM platform.schedules
				WHERE name IN ('platform.cleanup', 'platform.cleanup_tenant', 'platform.resolve_in_doubt')),
			(SELECT count(*) FROM platform.jobs WHERE kind LIKE 'task.platform.cleanup%' AND status = 'done'),
			(SELECT count(*) FROM platform.jobs WHERE kind = 'task.platform.resolve_in_doubt' AND status = 'done'),
			(SELECT count(*) FROM platform.jobs WHERE kind = 'e2e.old') +
			(SELECT count(*) FROM platform.webhook_deliveries)`).Scan(&schedules, &finished, &resolved, &old); err != nil {
			t.Fatalf("worker không chạy lịch dọn: %v\n%s\n%s", err, stdout.String(), stderr.String())
		}
		if schedules == 3 && finished == 2 && resolved >= 1 && old == 0 {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	stopWorker(t, cmd, done, stdout, stderr)
	checkBusinessDataKept(ctx, t, owner)
}

// seedBusinessData ghi vào tenant 'a' (Task 713, docs/yeu-cau/2026-12-17-bo-don-du-lieu.md ca 1–4): khách và nhà cung
// cấp xóa mềm 31 ngày, lượt bấm link CTV 91 ngày (dữ liệu kinh doanh: lịch dọn không được xóa hay ẩn danh), khóa chống
// bấm trùng hết hạn 1 giờ (rác máy: vẫn bị xóa).
func seedBusinessData(ctx context.Context, t *testing.T, owner *pgx.Conn) {
	t.Helper()
	inTenantA(ctx, t, owner, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `INSERT INTO customer.customers (tenant_id, full_name, name_search, birthday, deleted_at)
			VALUES (current_setting('app.tenant_id')::uuid, 'Chị Lan', 'chi lan', '1990-05-01', now() - interval '31 days');
			INSERT INTO inventory.suppliers (tenant_id, name, name_search, phone, note, deleted_at)
			VALUES (current_setting('app.tenant_id')::uuid, 'Xưởng May', 'xuong may', '0912345678', 'giao thứ 2',
				now() - interval '31 days');
			INSERT INTO affiliate.affiliates (tenant_id, full_name, phone, applied_via)
			VALUES (current_setting('app.tenant_id')::uuid, 'CTV Hoa', '0987654321', 'staff');
			INSERT INTO affiliate.affiliate_clicks (id, tenant_id, affiliate_id, code_used, session_key, landing_path,
				ua_class, clicked_at, received_at)
			SELECT uuidv7(), tenant_id, id, 'HOA1', decode(repeat('ab', 32), 'hex'), '/', 'browser',
				now() - interval '91 days', now() - interval '91 days' FROM affiliate.affiliates;
			INSERT INTO platform.idempotency_keys (tenant_id, actor, route, key, request_hash, status, response_status,
				expires_at)
			VALUES (current_setting('app.tenant_id')::uuid, 'u', 'POST /x', 'k1', '\x00', 'done', 200,
				now() - interval '1 hour')`)
		return err //nolint:wrapcheck // test
	})
}

// checkBusinessDataKept: sau lượt dọn theo tenant đã xong, dữ liệu của seedBusinessData còn nguyên, khóa chống trùng hết
// hạn đã bị xóa, không có audit dọn khách.
func checkBusinessDataKept(ctx context.Context, t *testing.T, owner *pgx.Conn) {
	t.Helper()
	inTenantA(ctx, t, owner, func(tx pgx.Tx) error {
		for q, want := range map[string]int{
			`SELECT count(*) FROM customer.customers WHERE full_name = 'Chị Lan' AND birthday = '1990-05-01'
				AND purged_at IS NULL`: 1,
			`SELECT count(*) FROM inventory.suppliers WHERE phone = '0912345678' AND note = 'giao thứ 2'
				AND purged_at IS NULL`: 1,
			`SELECT count(*) FROM affiliate.affiliate_clicks`:                                               1,
			`SELECT count(*) FROM platform.idempotency_keys`:                                                0,
			`SELECT count(*) FROM identity.audit_logs WHERE action IN ('customer.purge', 'customer.erase')`: 0,
		} {
			var n int
			if err := tx.QueryRow(ctx, q).Scan(&n); err != nil {
				return fmt.Errorf("%s: %w", q, err)
			}
			if n != want {
				t.Errorf("%s = %d, muốn %d", q, n, want)
			}
		}
		return nil
	})
}

// inTenantA chạy fn bằng chủ bảng trong một transaction đặt tenant 'a' (RLS áp cả cho chủ bảng), commit khi fn xong.
func inTenantA(ctx context.Context, t *testing.T, owner *pgx.Conn, fn func(tx pgx.Tx) error) {
	t.Helper()
	tx, err := owner.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }()
	if _, err := tx.Exec(ctx, `SELECT set_config('app.tenant_id', (SELECT id::text FROM platform.tenants WHERE name = 'a'), true)`); err != nil {
		t.Fatal(err)
	}
	if err := fn(tx); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
}

// stopWorker gửi SIGTERM, đòi worker thoát mã 0 trong 30 s và mọi dòng log là JSON.
func stopWorker(t *testing.T, cmd *exec.Cmd, done <-chan error, stdout, stderr *lineBuffer) {
	t.Helper()
	if err := cmd.Process.Signal(syscall.SIGTERM); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("worker thoát lỗi: %v\n%s\n%s", err, stdout.String(), stderr.String())
		}
	case <-time.After(30 * time.Second):
		t.Fatal("worker không thoát sau SIGTERM")
	}
	assertJSONLines(t, stdout.String())
}
