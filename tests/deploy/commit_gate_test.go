package deploy_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

// Cổng commit (chủ shop 24/12/2026): commit không chờ test, không chờ review, kể cả vùng rủi ro; test và review nằm ở pull request. Xóa test giao diện không cần lý do; xóa test Go cần, lý do lấy từ thông điệp commit hoặc CRM_BO_TEST.
func TestCommitGate(t *testing.T) {
	const orderTest = "internal/modules/order/a_test.go"
	dir := newRepo(t)
	commit(t, dir, "console/src/a.test.tsx")
	commit(t, dir, orderTest)
	if err := os.CopyFS(filepath.Join(dir, "scripts/agent"), os.DirFS(filepath.Join(repoRoot(t), "scripts/agent"))); err != nil {
		t.Fatal(err)
	}
	run := func(want int, env []string, script string, args ...string) string {
		t.Helper()
		cmd := exec.CommandContext(t.Context(), "bash", append([]string{filepath.Join(repoRoot(t), script)}, args...)...)
		cmd.Dir = dir
		cmd.Env = append(os.Environ(), append([]string{"CLAUDE_PROJECT_DIR=" + dir, "CRM_BO_TEST="}, env...)...)
		out, _ := cmd.CombinedOutput()
		if got := cmd.ProcessState.ExitCode(); got != want {
			t.Errorf("%s %v %v: mã %d, muốn %d\n%s", script, args, env, got, want, out)
		}
		return string(out)
	}
	base := git(t, dir, "rev-parse", "HEAD")

	git(t, dir, "rm", "-q", "console/src/a.test.tsx")
	run(0, nil, ".githooks/pre-commit")
	git(t, dir, "commit", "-q", "-m", "giao diện")
	run(0, nil, "scripts/agent/test-guard.sh", base)

	if err := os.MkdirAll(filepath.Join(dir, "internal/platform/x"), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "internal/platform/x/x.go"), []byte("package x\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	git(t, dir, "add", "internal/platform/x/x.go")
	run(0, nil, ".githooks/pre-commit") // backend ngoài vùng rủi ro commit luôn, test chạy trên pull request
	git(t, dir, "commit", "-q", "-m", "x")

	git(t, dir, "rm", "-q", orderTest)
	run(0, nil, ".githooks/pre-commit") // vùng rủi ro cũng commit luôn; reviewer soát cả nhánh trước khi mở pull request
	reason := "Bỏ test: " + orderTest + " — thử"
	run(1, nil, "scripts/agent/test-guard.sh", base)
	run(0, []string{"CRM_BO_TEST=" + reason}, "scripts/agent/test-guard.sh", base)
	git(t, dir, "commit", "-q", "-m", "ci: ảnh chụp", "-m", reason)
	run(0, nil, "scripts/agent/test-guard.sh", base)
}
