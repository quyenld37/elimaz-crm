package deploy_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// Cổng commit (chủ shop 22/12/2026): giao diện commit luôn; mã backend commit không chờ test (test chạy trên pull request), riêng vùng rủi ro bị chặn khi chưa có reviewer ĐẠT. Xóa test giao diện không cần lý do; xóa test Go cần, lý do lấy từ thông điệp commit hoặc CRM_BO_TEST.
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
	if out := run(1, nil, ".githooks/pre-commit"); !strings.Contains(out, "chạm vùng rủi ro") {
		t.Errorf("phải nói cần reviewer cho vùng rủi ro:\n%s", out)
	}
	reason := "Bỏ test: " + orderTest + " — thử"
	run(1, nil, "scripts/agent/test-guard.sh", base)
	run(0, []string{"CRM_BO_TEST=" + reason}, "scripts/agent/test-guard.sh", base)
	git(t, dir, "commit", "-q", "-m", "ci: ảnh chụp", "-m", reason)
	run(0, nil, "scripts/agent/test-guard.sh", base)
}

// Hook Stop chỉ giữ agent một lần mỗi lượt, để agent dừng hỏi chủ shop được khi build đang hỏng.
func TestStopHookLetsAgentAsk(t *testing.T) {
	dir := newRepo(t)
	if err := os.CopyFS(filepath.Join(dir, "scripts/agent"), os.DirFS(filepath.Join(repoRoot(t), "scripts/agent"))); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "go.mod"), []byte("hỏng"), 0o600); err != nil {
		t.Fatal(err)
	}
	for input, want := range map[string]int{`{"stop_hook_active":false}`: 2, `{"stop_hook_active":true}`: 0} {
		cmd := exec.CommandContext(t.Context(), "bash", "scripts/agent/stop-check.sh")
		cmd.Dir = dir
		cmd.Env = append(os.Environ(), "CLAUDE_PROJECT_DIR="+dir)
		cmd.Stdin = strings.NewReader(input)
		out, _ := cmd.CombinedOutput()
		if got := cmd.ProcessState.ExitCode(); got != want {
			t.Errorf("%s: mã %d, muốn %d\n%s", input, got, want, out)
		}
	}
}
