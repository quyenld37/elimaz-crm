package deploy_test

import (
	"os/exec"
	"strings"
	"testing"
)

// prPlan chạy scripts/ci/pr-plan.sh với danh sách tệp đổi cho sẵn; trả giá trị của hai dòng packages= và race=.
func prPlan(t *testing.T, files ...string) (packages, race string) {
	t.Helper()
	cmd := exec.CommandContext(t.Context(), "bash", "scripts/ci/pr-plan.sh", "HEAD")
	cmd.Dir = "../.."
	cmd.Env = append(cmd.Environ(), "PR_PLAN_FILES="+strings.Join(files, "\n"))
	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("pr-plan.sh %v: %v\n%s", files, err, out)
	}
	for line := range strings.SplitSeq(string(out), "\n") {
		if v, ok := strings.CutPrefix(line, "packages="); ok {
			packages = v
		}
		if v, ok := strings.CutPrefix(line, "race="); ok {
			race = v
		}
	}
	return packages, race
}

// Pull request chỉ test gói bị phần đổi chạm tới (chủ shop 23/12/2026). Bỏ sót ở đây nghĩa là một thay đổi vào main
// mà không test nào của nó chạy; chạy thừa nghĩa là pull request nhỏ lại chờ cả bộ test.
func TestPRPlan(t *testing.T) {
	// Tài liệu, màn hình: không gói Go nào, job test bị bỏ qua. Tên tệp ghép lúc chạy: affected.py coi tên tệp nằm
	// nguyên trong một chuỗi của tệp _test.go là dữ liệu của test đó, nên viết liền thì chính tệp này bị chọn.
	doc, screen := "docs/plan/tong"+".md", "console/src/main"+".tsx"
	if p, r := prPlan(t, doc, screen); p != "" || r != "" {
		t.Errorf("đổi tài liệu và màn hình: không test gói Go nào, có packages=%q race=%q", p, r)
	}
	// Makefile, script, workflow, hook: test cấu hình (tests/deploy), không -race.
	for _, f := range []string{"Makefile", "scripts/ci/pr-plan.sh", ".github/workflows/ci.yml", ".githooks/pre-commit"} {
		if p, r := prPlan(t, f); p != mod+"tests/deploy" || r != "" {
			t.Errorf("đổi %s: chỉ tests/deploy, không -race; có packages=%q race=%q", f, p, r)
		}
	}
	// go.mod, go.sum, testkit: không khoanh vùng được, chạy hết.
	for _, f := range []string{"go.mod", "go.sum", "internal/testkit/x.go"} {
		if p, r := prPlan(t, f); p != "ALL" || r != "ALL" {
			t.Errorf("đổi %s: phải chạy toàn bộ, có packages=%q race=%q", f, p, r)
		}
	}
	// Mã viết tay của một gói: gói đó chạy -race và nằm trong danh sách test; e2e và arch không chạy ở job test.
	p, r := prPlan(t, "internal/platform/queue/enqueue_test.go")
	if !strings.Contains(" "+r+" ", " "+mod+"internal/platform/queue ") {
		t.Errorf("đổi test của queue: gói queue phải chạy -race, có race=%q", r)
	}
	for _, pkg := range strings.Fields(r) {
		if !strings.Contains(" "+p+" ", " "+pkg+" ") {
			t.Errorf("gói -race %s phải nằm trong packages", pkg)
		}
	}
	for _, bad := range []string{mod + "tests/e2e", mod + "tests/arch"} {
		if strings.Contains(" "+p+" ", " "+bad+" ") {
			t.Errorf("%s không chạy ở job test của pull request", bad)
		}
	}
}
