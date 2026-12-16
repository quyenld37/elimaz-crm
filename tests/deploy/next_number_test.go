package deploy_test

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// scripts/so/next-task.sh, next-migration.sh (chủ shop 17/12/2026): số kế tiếp lấy max trên mọi nhánh cục bộ, mọi
// worktree, git log và sổ, để hai nhánh không tự chọn trùng số như Task 693, 701, migration 0754 ngày 16/12.

type soRepo struct {
	t    *testing.T
	main string // thư mục repo chính
	wt   string // worktree thứ hai, đường dẫn có dấu cách như "Thời trang"
}

func newSoRepo(t *testing.T) *soRepo {
	t.Helper()
	base := filepath.Join(t.TempDir(), "Thời trang")
	r := &soRepo{t: t, main: filepath.Join(base, "crm"), wt: filepath.Join(base, "crm wt")}
	if err := os.MkdirAll(r.main, 0o750); err != nil {
		t.Fatal(err)
	}
	r.git(r.main, "init", "-q", "-b", "main")
	r.commitFile(r.main, "docs/tasks/task-05.md", "Task 05: đầu")
	r.commitFile(r.main, "migrations/0003_a.sql", "thêm 0003")
	return r
}

func (r *soRepo) git(dir string, args ...string) string {
	r.t.Helper()
	cmd := exec.CommandContext(r.t.Context(), "git", append([]string{"-c", "core.hooksPath=/dev/null", "-c", "user.name=t", "-c", "user.email=t@t"}, args...)...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		r.t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return string(out)
}

func (r *soRepo) write(dir, rel string) {
	r.t.Helper()
	p := filepath.Join(dir, rel)
	if err := os.MkdirAll(filepath.Dir(p), 0o750); err != nil {
		r.t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte("x\n"), 0o600); err != nil {
		r.t.Fatal(err)
	}
}

func (r *soRepo) commitFile(dir, rel, msg string) {
	r.t.Helper()
	r.write(dir, rel)
	r.git(dir, "add", rel)
	r.git(dir, "commit", "-q", "-m", msg)
}

// run chạy script trong dir; trả stdout đã cắt và mã thoát.
func (r *soRepo) run(dir, script string, env []string, args ...string) (string, int) {
	r.t.Helper()
	abs, err := filepath.Abs(filepath.Join("../..", "scripts/so", script))
	if err != nil {
		r.t.Fatal(err)
	}
	cmd := exec.CommandContext(r.t.Context(), abs, args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), env...)
	out, err := cmd.Output()
	code := 0
	var ee *exec.ExitError
	if errors.As(err, &ee) {
		code = ee.ExitCode()
	} else if err != nil {
		r.t.Fatal(err)
	}
	return strings.TrimSpace(string(out)), code
}

func TestNextTaskTakesMaxOfEverySource(t *testing.T) {
	t.Parallel()
	r := newSoRepo(t)
	noLedger := []string{"SO_TASK_LEDGER=" + filepath.Join(r.main, "không có")}
	next := func(want string, env []string) {
		t.Helper()
		if got, code := r.run(r.main, "next-task.sh", env); got != want || code != 0 {
			t.Fatalf("next-task.sh = %q (mã %d), muốn %q", got, code, want)
		}
	}
	next("6", noLedger) // ca 1: chỉ tệp task của main

	r.git(r.main, "worktree", "add", "-q", "-b", "nhanh-b", r.wt)
	r.commitFile(r.wt, "docs/tasks/task-09.md", "thêm task 9")
	next("10", noLedger) // ca 2: tệp task trên nhánh khác

	r.git(r.main, "commit", "-q", "--allow-empty", "-m", "Task 12: chỉ có trong log")
	next("13", noLedger) // ca 3: "Task NN" trong git log

	ledger := filepath.Join(t.TempDir(), "so.md")
	row := "| Mốc | Nội bộ | Số | Tên |\n|---|---|---|---|\n| Chung | — | 20 | việc |\n"
	if err := os.WriteFile(ledger, []byte(row), 0o600); err != nil {
		t.Fatal(err)
	}
	withLedger := []string{"SO_TASK_LEDGER=" + ledger}
	next("21", withLedger) // ca 4: số trong sổ

	r.write(r.wt, "docs/tasks/task-30.md") // chưa commit, worktree có dấu cách
	next("31", withLedger)                 // ca 5: tệp chưa commit ở worktree khác
}

func TestNextTaskCheckRejectsNumberUsedElsewhere(t *testing.T) {
	t.Parallel()
	r := newSoRepo(t)
	r.git(r.main, "worktree", "add", "-q", "-b", "nhanh-b", r.wt)
	r.commitFile(r.wt, "docs/tasks/task-09.md", "thêm task 9")
	env := []string{"SO_TASK_LEDGER=/không-có"}

	if _, code := r.run(r.main, "next-task.sh", env, "--check", "9"); code != 1 {
		t.Fatalf("ca 6: số 9 có ở nhánh khác, --check thoát %d, muốn 1", code)
	}
	if _, code := r.run(r.wt, "next-task.sh", env, "--check", "05"); code != 1 {
		t.Fatalf("ca 7: số 5 có trên main mà nhánh này tách ra, --check thoát %d, muốn 1", code)
	}
	if _, code := r.run(r.main, "next-task.sh", env, "--check", "40"); code != 0 {
		t.Fatalf("ca 8: số 40 chưa dùng, --check thoát %d, muốn 0", code)
	}
	gitDir := strings.TrimSpace(r.git(r.wt, "rev-parse", "--absolute-git-dir"))
	if err := os.WriteFile(filepath.Join(gitDir, "crm-task-state"), []byte("Task: 09\nTrạng thái: đang làm\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, code := r.run(r.wt, "next-task.sh", env, "--check", "9"); code != 0 {
		t.Fatalf("ca 9: số 9 là task đang làm ở worktree này, --check thoát %d, muốn 0", code)
	}
}

func TestNextMigrationTakesMaxOfBranchesAndWorktrees(t *testing.T) {
	t.Parallel()
	r := newSoRepo(t)
	next := func(want string) {
		t.Helper()
		if got, code := r.run(r.main, "next-migration.sh", nil); got != want || code != 0 {
			t.Fatalf("next-migration.sh = %q (mã %d), muốn %q", got, code, want)
		}
	}
	next("0004") // ca 10: chỉ main

	r.git(r.main, "worktree", "add", "-q", "-b", "nhanh-b", r.wt)
	r.commitFile(r.wt, "migrations/0007_b.sql", "thêm 0007")
	next("0008") // ca 11: migration trên nhánh khác

	r.write(r.wt, "migrations/0010_c.sql")
	next("0011") // ca 12: migration chưa commit ở worktree khác
}
