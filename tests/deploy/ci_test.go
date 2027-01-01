package deploy_test

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/go-faster/yaml"
)

// CI trên máy chủ git (kế hoạch M0 bản 5, Task 23): chạy đúng `make ci` như máy dev, với PostgreSQL 18 và SeaweedFS
// của compose dev; dựng image chính một lần, gắn nhãn theo mã commit; chạy test trình duyệt của màn hình (Task 48).
// Tệp ci.yml chưa chạy trên GitHub (cần chủ shop OK tạo repo), nên test này là chỗ duy nhất giữ các luật của nó.

const ciWorkflow = "../../.github/workflows/ci.yml"

type workflow struct {
	On          map[string]any `yaml:"on"`
	Concurrency struct {
		Group string `yaml:"group"`
	} `yaml:"concurrency"`
	Permissions map[string]string `yaml:"permissions"`
	Env         map[string]string `yaml:"env"`
	Jobs        map[string]job    `yaml:"jobs"`
}

type job struct {
	If          string            `yaml:"if"`
	RunsOn      any               `yaml:"runs-on"`
	Timeout     int               `yaml:"timeout-minutes"`
	Strategy    map[string]any    `yaml:"strategy"`
	Outputs     map[string]string `yaml:"outputs"`
	Needs       any               `yaml:"needs"`
	Permissions map[string]string `yaml:"permissions"`
	Env         map[string]string `yaml:"env"`
	Steps       []step            `yaml:"steps"`
}

type step struct {
	Name string            `yaml:"name"`
	If   string            `yaml:"if"`
	Uses string            `yaml:"uses"`
	Run  string            `yaml:"run"`
	With map[string]any    `yaml:"with"`
	Env  map[string]string `yaml:"env"`
}

func readWorkflow(t *testing.T) workflow {
	t.Helper()
	return readWorkflowFile(t, ciWorkflow)
}

func readWorkflowFile(t *testing.T, path string) workflow {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("đọc %s: %v", path, err)
	}
	var w workflow
	if err := yaml.Unmarshal(b, &w); err != nil {
		t.Fatalf("%s không phải YAML hợp lệ: %v", path, err)
	}
	return w
}

func needJob(t *testing.T, w workflow, name string) job {
	t.Helper()
	j, ok := w.Jobs[name]
	if !ok {
		t.Fatalf("ci.yml thiếu job %q", name)
	}
	return j
}

// runs trả các bước có dòng lệnh khớp re (theo từng dòng của run).
func runs(j job, re *regexp.Regexp) []step {
	var out []step
	for _, s := range j.Steps {
		for line := range strings.SplitSeq(s.Run, "\n") {
			if re.MatchString(strings.TrimSpace(line)) {
				out = append(out, s)
				break
			}
		}
	}
	return out
}

// indexOf trả vị trí bước đầu tiên khớp re, -1 nếu không có.
func indexOf(j job, re *regexp.Regexp) int {
	for i, s := range j.Steps {
		for line := range strings.SplitSeq(s.Run, "\n") {
			if re.MatchString(strings.TrimSpace(line)) {
				return i
			}
		}
	}
	return -1
}

func checkedOutFullHistory(t *testing.T, name string, j job) {
	t.Helper()
	for _, s := range j.Steps {
		if strings.HasPrefix(s.Uses, "actions/checkout@") {
			if d, _ := s.With["fetch-depth"].(int); d != 0 || s.With["fetch-depth"] == nil {
				t.Errorf("job %s: checkout phải có fetch-depth: 0 (gitleaks quét cả lịch sử, oasdiff và test-guard so với main)", name)
			}
			return
		}
	}
	t.Errorf("job %s không checkout mã", name)
}

func TestCI_TriggersAndLeastPermission(t *testing.T) {
	w := readWorkflow(t)
	for _, ev := range []string{"push", "pull_request"} {
		if _, ok := w.On[ev]; !ok {
			t.Errorf("ci.yml không chạy khi %s", ev)
		}
	}
	if len(w.Permissions) != 1 || w.Permissions["contents"] != "read" {
		t.Errorf("quyền mặc định của workflow phải chỉ là contents: read, đang là %v", w.Permissions)
	}
	for name, j := range w.Jobs {
		for k, v := range j.Permissions {
			if v == "write" {
				t.Errorf("job %s xin quyền ghi %s: CI chưa được push image hay ghi gì lên GitHub (cần chủ shop OK)", name, k)
			}
		}
	}
}

// Lượt mutation (tới 6 giờ, chạy bằng tay) trên main: nếu chung nhóm concurrency với lượt push lên main thì push phải
// chờ hay bị hủy (review Task 23). Nhóm phải tách theo loại sự kiện.
func TestCI_ConcurrencySeparatesScheduleFromPush(t *testing.T) {
	w := readWorkflow(t)
	if !strings.Contains(w.Concurrency.Group, "github.event_name") || !strings.Contains(w.Concurrency.Group, "github.ref") {
		t.Errorf("concurrency.group phải chứa github.event_name và github.ref, đang là %q", w.Concurrency.Group)
	}
}

// CI chưa được cấp secret nào (chưa có repo, registry): không bước nào đọc secrets.
func TestCI_NoSecrets(t *testing.T) {
	b, err := os.ReadFile(ciWorkflow)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), "secrets.") {
		t.Error("ci.yml dùng secrets: cần chủ shop OK (repo, registry) trước")
	}
}

// Mọi action bên thứ ba ghim theo mã commit 40 ký tự: thẻ phiên bản (v7) có thể bị dời sang mã khác.
func TestCI_ActionsPinnedBySHA(t *testing.T) {
	w := readWorkflow(t)
	pinned := regexp.MustCompile(`^[\w.-]+/[\w.-]+(/[\w.-]+)*@[0-9a-f]{40}$`) // có thể kèm thư mục con: actions/cache/restore
	n := 0
	for name, j := range w.Jobs {
		for _, s := range j.Steps {
			if s.Uses == "" {
				continue
			}
			n++
			if !pinned.MatchString(s.Uses) {
				t.Errorf("job %s: %q chưa ghim mã commit", name, s.Uses)
			}
		}
	}
	if n == 0 {
		t.Error("ci.yml không dùng action nào (thiếu checkout?)")
	}
}

// Job ci chạy đúng `make ci` (cổng kiểm của máy dev) sau khi cài công cụ đã ghim và dựng PostgreSQL 18 + SeaweedFS
// của compose dev (test `files` cần kho S3, Task 41).
func TestCI_GateJobRunsMakeCI(t *testing.T) {
	w := readWorkflow(t)
	j := needJob(t, w, "ci")
	checkedOutFullHistory(t, "ci", j)
	tools := indexOf(j, regexp.MustCompile(`^make ci-tools\b`))
	dbUp := indexOf(j, regexp.MustCompile(`^make db-up\b`))
	gate := indexOf(j, regexp.MustCompile(`^make ci$`))
	if tools < 0 || dbUp < 0 || gate < 0 {
		t.Fatalf("job ci phải có các bước make ci-tools (%d), make db-up (%d), make ci (%d)", tools, dbUp, gate)
	}
	if tools > gate || dbUp > gate {
		t.Error("make ci-tools và make db-up phải chạy trước make ci")
	}
	if indexOf(j, regexp.MustCompile(`git (fetch|branch).*\bmain\b`)) < 0 {
		t.Error("job ci phải có nhánh main cục bộ (oasdiff -base-ref=main, test-guard.sh main)")
	}
	if indexOf(j, regexp.MustCompile(`make db-reset\b`)) < 0 {
		t.Error("job ci phải dọn compose sau khi chạy (make db-reset)")
	}
}

// Image chính dựng đúng một lần trong cả workflow, gắn nhãn theo mã commit, và qua image-check (Task 21 Step 1).
func TestCI_ImageBuiltOnceTaggedByCommit(t *testing.T) {
	w := readWorkflow(t)
	build := regexp.MustCompile(`(^|\s)(docker build|make image\b|make image-check\b)`)
	var builds []string
	for name, j := range w.Jobs {
		for _, s := range runs(j, build) {
			builds = append(builds, name+"/"+s.Name)
		}
	}
	if len(builds) != 1 {
		t.Fatalf("image chính phải dựng đúng một lần trong workflow, đang có %d bước: %v", len(builds), builds)
	}
	j := needJob(t, w, "image")
	steps := runs(j, regexp.MustCompile(`^make image-check\b`))
	if len(steps) != 1 {
		t.Fatal("job image phải chạy make image-check (dựng và kiểm image)")
	}
	tag := steps[0].Env["CRM_IMAGE"]
	if tag == "" {
		tag = j.Env["CRM_IMAGE"]
	}
	if !strings.Contains(tag, "${{ github.sha }}") {
		t.Errorf("image phải gắn nhãn theo mã commit (CRM_IMAGE chứa ${{ github.sha }}), đang là %q", tag)
	}
	for _, gate := range []string{"pr-changes", "pr-static", "pr-lint", "pr-test"} {
		if !needs(j, gate) {
			t.Errorf("job image phải chờ %s xanh (needs)", gate)
		}
	}
	if !strings.Contains(j.If, "github.event_name == 'push'") || !strings.Contains(j.If, backendChanged) {
		t.Errorf("job image chỉ chạy trên main khi có đổi backend, if đang là %q", j.If)
	}
}

const backendChanged = "needs.pr-changes.outputs.backend == 'true'"

// Chủ shop 24/12/2026: lượt `make ci` nối tiếp sau mỗi lần gộp mất 30–40 phút. Main chạy như pull request: xếp nhóm
// theo phần đổi (pr-changes chạy cả ở push), job backend chỉ chạy khi nhóm backend bị chạm; `make ci` đầy đủ chỉ
// chạy khi bấm tay với luot=toan-bo.
func TestCI_MainRunsOnlyTouchedGroups(t *testing.T) {
	w := readWorkflow(t)
	for _, name := range []string{"pr-changes", "pr-secrets"} {
		if j := needJob(t, w, name); strings.Contains(j.If, "pull_request") {
			t.Errorf("job %s phải chạy cả khi push lên main, if đang là %q", name, j.If)
		}
	}
	for _, name := range []string{"pr-static", "pr-lint", "pr-test", "e2e", "image"} {
		j := needJob(t, w, name)
		if !strings.Contains(j.If, backendChanged) || !needs(j, "pr-changes") {
			t.Errorf("job %s chỉ chạy khi có đổi backend (needs pr-changes, if chứa %s), if đang là %q", name, backendChanged, j.If)
		}
	}
	if j := needJob(t, w, "e2e"); !strings.Contains(j.If, "github.event_name == 'push'") {
		t.Errorf("job e2e chỉ chạy trên main, if đang là %q", j.If)
	}
	changes := needJob(t, w, "pr-changes")
	if indexOf(changes, regexp.MustCompile(`base=\$BEFORE\b`)) < 0 || changes.Steps[len(changes.Steps)-1].Env["BEFORE"] != "${{ github.event.before }}" {
		t.Error("pr-changes khi push phải so với commit đứng đầu main trước lần đẩy (BEFORE: github.event.before)")
	}
	full := needJob(t, w, "ci")
	if !strings.Contains(full.If, "github.event_name == 'workflow_dispatch'") || !strings.Contains(full.If, "inputs.luot == 'toan-bo'") {
		t.Errorf("job ci (make ci đầy đủ) chỉ chạy khi bấm tay với luot=toan-bo, if đang là %q", full.If)
	}
	if len(runs(full, regexp.MustCompile(`test-part RACE=\./tests/e2e/`))) != 1 {
		t.Error("lượt toàn bộ bấm tay phải chạy cả bộ e2e")
	}
}

// Mutation testing vùng cao chỉ chạy bằng tay (workflow_dispatch), không theo lịch: một lượt tới 6 giờ tiêu hết 2.000
// phút miễn phí mỗi tháng của gói Free (Task 493, chủ shop 26/11). Không chạy ở push hay pull request.
func TestCI_MutationManualOnly(t *testing.T) {
	w := readWorkflow(t)
	if _, ok := w.On["schedule"]; ok {
		t.Error("ci.yml không được chạy theo lịch (schedule): mutation chỉ chạy bằng tay")
	}
	if _, ok := w.On["workflow_dispatch"]; !ok {
		t.Fatal("ci.yml thiếu workflow_dispatch cho mutation testing")
	}
	j := needJob(t, w, "mutation")
	if !strings.Contains(j.If, "github.event_name == 'workflow_dispatch'") || !strings.Contains(j.If, "inputs.luot == 'mutation'") {
		t.Errorf("job mutation chỉ chạy bằng tay với luot=mutation, if đang là %q", j.If)
	}
	if len(runs(j, regexp.MustCompile(`^make mutation\b`))) != 1 {
		t.Error("job mutation phải chạy make mutation")
	}
	for name, other := range w.Jobs {
		// Job ci là lượt bấm tay thứ hai (luot=toan-bo), TestCI_MainRunsOnlyTouchedGroups giữ điều kiện của nó.
		if name != "mutation" && name != "ci" && !strings.Contains(other.If, "github.event_name != 'workflow_dispatch'") {
			t.Errorf("job %s không được chạy lại khi bấm chạy mutation (if: github.event_name != 'workflow_dispatch')", name)
		}
	}
}

func needs(j job, name string) bool {
	switch v := j.Needs.(type) {
	case string:
		return v == name
	case []any:
		return slices.Contains(v, any(name))
	}
	return false
}

// makeDry in các lệnh `make -n <đích>` sẽ chạy (không chạy thật).
func makeDry(t *testing.T, args ...string) string {
	t.Helper()
	cmd := exec.CommandContext(t.Context(), "make", append([]string{"-n", "--no-print-directory"}, args...)...)
	cmd.Dir = "../.."
	// CRM_IMAGE của phiên (hay của job CI) không được đè mặc định mà test kiểm.
	cmd.Env = slices.DeleteFunc(os.Environ(), func(kv string) bool { return strings.HasPrefix(kv, "CRM_IMAGE=") })
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("make -n %v: %v\n%s", args, err, out)
	}
	return string(out)
}

// make ci gồm đủ các cổng; test kiến trúc (tests/arch: boundaries, sqlusage, dynsql…) nằm trong `go test ./...`.
func TestMakeCI_RunsEveryGate(t *testing.T) {
	out := makeDry(t, "ci")
	for _, want := range []string{
		"go build", "go vet ./...", "go vet -tags drill,probe", "golangci-lint run ./...", "sqlc generate", "git diff --exit-code",
		"TestSqlcVet", "go test -race -count=1 -timeout 60m ./...", "govulncheck ./...", "tools/apicheck", "tools/catalog",
		"jscpd", "test-guard.sh main", "bashguard_test.py", "gitleaks git", "gitleaks dir", "npx tsc --noEmit", "npx vitest run",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("make ci thiếu bước %q", want)
		}
	}
}

// make lint chờ lượt khi phiên khác giữ khóa $TMPDIR/golangci-lint.lock thay vì đỏ "parallel golangci-lint is running"
// (Task 481; Task 480 gặp 24/11), như tests/arch/lint_test.go.
func TestMakeLint_WaitsForOtherRunner(t *testing.T) {
	if out := makeDry(t, "lint"); !strings.Contains(out, "golangci-lint run ./... --allow-serial-runners") {
		t.Errorf("make lint phải chạy golangci-lint với --allow-serial-runners, có:\n%s", out)
	}
}

// HIGH_RISK_DIRS của hook (scripts/agent/lib.sh): nguồn duy nhất của danh sách vùng rủi ro cao.
func highRiskDirs(t *testing.T) []string {
	t.Helper()
	lib, err := os.ReadFile("../../scripts/agent/lib.sh")
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`(?m)^HIGH_RISK_DIRS="([^"]+)"`).FindSubmatch(lib)
	if m == nil {
		t.Fatal("không đọc được HIGH_RISK_DIRS trong scripts/agent/lib.sh")
	}
	return strings.Fields(string(m[1]))
}

// Danh sách thư mục của make mutation trùng đúng vùng rủi ro cao của hook (scripts/agent/lib.sh, HIGH_RISK_DIRS).
func TestMakeMutation_CoversHighRiskDirs(t *testing.T) {
	out := makeDry(t, "mutation")
	for _, d := range highRiskDirs(t) {
		dir := d
		if strings.HasSuffix(d, ".go") { // tệp lẻ: đột biến cả gói nhưng loại mọi tệp khác
			dir = d[:strings.LastIndex(d, "/")]
		}
		if !strings.Contains(out, "gremlins unleash") || !strings.Contains(out, dir) {
			t.Errorf("make mutation không đột biến %s", d)
		}
	}
	if !strings.Contains(out, "--config .gremlins.yaml") {
		t.Error("make mutation phải dùng .gremlins.yaml (ngưỡng 80%)")
	}
}

// Một nguồn danh sách (Task 392): Makefile đọc HIGH_RISK_DIRS từ scripts/agent/lib.sh, không chép lại; mục là tệp lẻ
// (internal/httpapi/guard.go) thì loại mọi tệp .go khác cùng gói và mọi thư mục con, kể cả tệp thêm sau này.
func TestMakeMutation_SingleSourceAndFileEntries(t *testing.T) {
	dirs := highRiskDirs(t)
	mk, err := os.ReadFile("../../Makefile")
	if err != nil {
		t.Fatal(err)
	}
	src := mutationSource(string(mk))
	if !strings.Contains(src, "scripts/agent/lib.sh") {
		t.Error("đích mutation phải đọc HIGH_RISK_DIRS từ scripts/agent/lib.sh")
	}
	if d := copiedHighRisk(src, dirs); d != "" {
		t.Errorf("Makefile chép lại mục %s của HIGH_RISK_DIRS cho đích mutation; phải đọc từ scripts/agent/lib.sh", d)
	}
	out := makeDry(t, "mutation")
	for _, f := range dirs {
		if strings.HasSuffix(f, ".go") {
			checkSingleFileMutation(t, out, f)
		}
	}
}

var (
	makeRefRe  = regexp.MustCompile(`\$[({](?:call\s+)?([A-Za-z_][A-Za-z0-9_]*)`)
	makeDefRe  = regexp.MustCompile(`^(?:override\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*(?::{1,3}=|\?=|\+=|=)`)
	makeRuleRe = regexp.MustCompile(`^mutation\s*:`)
)

// mutationSource trả phần Makefile quyết định đích mutation chạy gì: dòng khai đích, công thức của nó và định nghĩa mọi
// biến/hàm make được dùng trong đó (bắc cầu). Dòng tiếp nối (\ cuối dòng) được nối lại; chú thích và đích khác bị bỏ.
func mutationSource(mk string) string {
	var lines []string
	cur := ""
	for l := range strings.SplitSeq(mk, "\n") {
		if s, ok := strings.CutSuffix(l, "\\"); ok {
			cur += s + " "
			continue
		}
		lines = append(lines, cur+l)
		cur = ""
	}
	if cur != "" {
		lines = append(lines, cur)
	}
	defs := map[string][]string{}
	var src []string
	inRecipe := false
	for _, l := range lines {
		switch {
		case makeRuleRe.MatchString(l):
			inRecipe = true
			src = append(src, l)
		case inRecipe && strings.HasPrefix(l, "\t"):
			src = append(src, l)
		default:
			inRecipe = false
			if m := makeDefRe.FindStringSubmatch(l); m != nil && !strings.HasPrefix(l, "\t") {
				defs[m[1]] = append(defs[m[1]], l)
			}
		}
	}
	seen := map[string]bool{}
	for i := 0; i < len(src); i++ {
		for _, m := range makeRefRe.FindAllStringSubmatch(src[i], -1) {
			if !seen[m[1]] {
				seen[m[1]] = true
				src = append(src, defs[m[1]]...)
			}
		}
	}
	return strings.Join(src, "\n")
}

// copiedHighRisk trả mục đầu tiên của dirs xuất hiện nguyên văn trong src, hoặc "" nếu không có.
func copiedHighRisk(src string, dirs []string) string {
	for _, d := range dirs {
		if strings.Contains(src, d) {
			return d
		}
	}
	return ""
}

// checkSingleFileMutation: lượt gremlins của gói chứa tệp f loại mọi thứ trong gói (thư mục con, tệp .go khác) trừ f.
func checkSingleFileMutation(t *testing.T, out, f string) {
	t.Helper()
	dir, name := f[:strings.LastIndex(f, "/")], f[strings.LastIndex(f, "/")+1:]
	pkg := regexp.MustCompile(`\./` + regexp.QuoteMeta(dir) + `(\s|;|$)`)
	var line string
	for l := range strings.SplitSeq(out, "\n") {
		if strings.Contains(l, "gremlins unleash") && pkg.MatchString(l) {
			line = l
		}
	}
	if line == "" {
		t.Errorf("make mutation không có lượt gremlins cho gói %s (tệp %s)", dir, f)
		return
	}
	var excludes []*regexp.Regexp
	for _, e := range regexp.MustCompile(`-E '([^']+)'`).FindAllStringSubmatch(line, -1) {
		excludes = append(excludes, regexp.MustCompile(e[1]))
	}
	excluded := func(p string) bool {
		return slices.ContainsFunc(excludes, func(re *regexp.Regexp) bool { return re.MatchString(p) })
	}
	if excluded(name) {
		t.Errorf("make mutation loại chính tệp %s", f)
	}
	entries, err := os.ReadDir("../../" + dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		p := e.Name()
		switch {
		case e.IsDir():
			p += "/x.go"
		case p == name || !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go"):
			continue
		}
		if !excluded(p) {
			t.Errorf("make mutation không loại %s/%s (chỉ được đột biến %s)", dir, p, name)
		}
	}
}

// Image của compose dev theo dự án compose (việc treo Task 395): phiên song song không ghi đè image của nhau.
func TestMakeImage_TagPerComposeProject(t *testing.T) {
	out := makeDry(t, "image", "COMPOSE_PROJECT=crm-t99")
	if !strings.Contains(out, "docker build -t crm:crm-t99 .") {
		t.Errorf("make image phải dựng crm:<dự án compose>, đang là:\n%s", out)
	}
	out = makeDry(t, "image", "CRM_IMAGE=crm:abc123")
	if !strings.Contains(out, "docker build -t crm:abc123 .") {
		t.Errorf("CRM_IMAGE phải đè tên image, đang là:\n%s", out)
	}
}

func TestDevCompose_AppImageFromEnv(t *testing.T) {
	names := append([]string{"crm-migrate"}, appServices...)
	p := configEnv(t, []string{"CRM_IMAGE=crm:crm-t99"},
		"-p", "crm-deploy-test", "-f", "docker/compose.dev.yml", "--profile", "app")
	for _, n := range names {
		if got := p.Services[n].Image; got != "crm:crm-t99" {
			t.Errorf("%s: image %q, muốn crm:crm-t99 (từ CRM_IMAGE)", n, got)
		}
	}
	p = configEnv(t, []string{"CRM_IMAGE="},
		"-p", "crm-deploy-test", "-f", "docker/compose.dev.yml", "--profile", "app")
	for _, n := range names {
		if got := p.Services[n].Image; got != "crm:dev" {
			t.Errorf("%s: không đặt CRM_IMAGE thì image %q, muốn crm:dev", n, got)
		}
	}
}

// Task 401: chỉ công thức đích mutation và các biến/hàm nó dùng (bắc cầu) không được chép danh sách vùng cao; đích khác
// (perf-test chạy ./internal/platform/queue/) nhắc một gói cụ thể là hợp lệ.
func TestMutationSource_OnlyMutationRecipeAndItsVars(t *testing.T) {
	dirs := []string{"internal/platform/queue", "internal/httpapi/guard.go"}
	const lib = "MUTATION_HIGH_RISK := $(shell sed -n 's/^HIGH_RISK_DIRS=\"\\(.*\\)\"$$/\\1/p' scripts/agent/lib.sh)\n"
	const perf = "perf-test: ## đo\n\tgo test -tags perf ./internal/platform/queue/\n\n"
	cases := []struct {
		name, mk, copied string
	}{
		{"đích khác nhắc gói: hợp lệ", lib + perf +
			"mutation: ## m\n\tfor d in $(MUTATION_HIGH_RISK); do gremlins unleash ./$$d; done\n", ""},
		{"chép danh sách vào công thức mutation", lib + perf +
			"mutation:\n\tfor d in internal/platform/queue; do gremlins unleash ./$$d; done\n", "internal/platform/queue"},
		{"chép danh sách vào biến mutation dùng (bắc cầu)", perf +
			"LIST = internal/httpapi/guard.go\nMUTATION_X := $(filter %.go,$(LIST))\n" +
			"mutation:\n\t$(foreach f,$(MUTATION_X),gremlins unleash $(f);)\n", "internal/httpapi/guard.go"},
		{"chép danh sách vào hàm make mutation gọi", lib +
			"mx = -E '$(1)' internal/platform/queue\nmutation:\n\tgremlins unleash $(call mx,a)\n", "internal/platform/queue"},
		{"chép vào dòng tiếp nối của biến", lib +
			"MUTATION_X := a \\\n\tinternal/platform/queue\nmutation:\n\tgremlins unleash $(MUTATION_X)\n", "internal/platform/queue"},
		{"biến không ai dùng trong mutation: không tính", lib +
			"PERF_PKG := ./internal/platform/queue/\nperf-test:\n\tgo test $(PERF_PKG)\n" +
			"mutation:\n\tgremlins unleash $(MUTATION_HIGH_RISK)\n", ""},
		{"dòng sau công thức mutation không thuộc đích", lib +
			"mutation:\n\tgremlins unleash $(MUTATION_HIGH_RISK)\n\n# chú thích\nother:\n\tgo test ./internal/platform/queue/\n", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := copiedHighRisk(mutationSource(c.mk), dirs); got != c.copied {
				t.Errorf("copiedHighRisk = %q, muốn %q", got, c.copied)
			}
		})
	}
}

// ---- Luật xếp nhóm và chia phần của các job pull request (bản chốt 24/12/2026).

// groupRegexps lấy hai mẫu của bước xếp nhóm trong pr-changes: tài liệu (không mã nào đọc) và tệp mà mã Go đọc.
func groupRegexps(t *testing.T) (docs, cross *regexp.Regexp) {
	t.Helper()
	var run string
	for _, s := range needJob(t, readWorkflow(t), "pr-changes").Steps {
		run += s.Run
	}
	find := func(name string) *regexp.Regexp {
		m := regexp.MustCompile(name + `='([^']+)'`).FindStringSubmatch(run)
		if m == nil {
			t.Fatalf("pr-changes không còn dòng %s='<mẫu>'", name)
		}
		return regexp.MustCompile(m[1])
	}
	return find("docs_re"), find("cross_re")
}

// Tệp nào kích các job backend (cổng tĩnh, lint, test Go). Tệp .md ở đâu cũng là tài liệu (24/12/2026:
// loadtest/README.md từng kích cả bộ test, 11 phút); tệp trong docs/ hay console/ mà mã Go đọc thì vẫn là backend.
func TestCI_PRChangesGroups(t *testing.T) {
	docs, cross := groupRegexps(t)
	backend := func(p string) bool {
		return cross.MatchString(p) || (!docs.MatchString(p) && !strings.HasPrefix(p, "console/"))
	}
	for path, want := range map[string]bool{
		"loadtest/README.md": false, "internal/modules/order/README.md": false, "CLAUDE.md": false,
		"docs/plan/don-hang.md": false, "docs/anh.png": false, "console/src/App.tsx": false,
		".claude/rules/console.md":   false,
		"internal/httpapi/errors.go": true, "Makefile": true, "migrations/0001.sql": true,
		".github/workflows/ci.yml": true, "internal/x.md.go": true, "loadtest/m5_run.sh": true,
		"scripts/agent/bashguard.py": true, "docs/views.md": true, "docs/danh-muc-ghi-chu.yaml": true,
		"console/src/api/client.ts": true, "console/src/shared/khung/index.ts": true,
	} {
		if got := backend(path); got != want {
			t.Errorf("%s: kích job backend = %v, muốn %v", path, got, want)
		}
	}
}

// crossReaders: tệp Go có chuỗi đường dẫn vào docs/ hay console/, kèm các tệp của repo mà nó đọc. Pull request chỉ đổi
// một tệp như vậy vẫn phải chạy như backend, nên từng tệp phải khớp cross_re của pr-changes. nil: nhắc đường dẫn nhưng
// không đọc tệp thật (tệp tạm, bảng ca); phần quét cả console/ của test cấm gọi Nhanh do job pr-cross chạy.
func crossReaders() map[string][]string {
	return map[string][]string{
		"cmd/crm/seed_staging_test.go":                                       {"docs/khoi-dong/t1-kich-ban.md", "docs/khoi-dong/t1-ket-qua.md"},
		"internal/modules/identity/permissions_doc_test.go":                  {"docs/quyen.md"},
		"internal/testkit/staff.go":                                          {"docs/quyen.md"},
		"internal/modules/fulfillment/internal/lists/review_console_test.go": {"console/src/screens/don/incidentRules.ts"},
		"tests/deploy/manual_suites_test.go":                                 {"docs/ca-chay-tay.md"},
		"tests/arch/lockorder_test.go":                                       {"docs/adr/0046-thu-tu-khoa.md"},
		"tests/arch/lockorder_m3_test.go":                                    {"docs/adr/0046-thu-tu-khoa.md"},
		"tests/arch/lockorder_frame_test.go":                                 {"docs/adr/0046-thu-tu-khoa.md"},
		"tests/arch/viewsdoc_test.go":                                        {"docs/views.md"},
		"tests/arch/sqlusage_test.go":                                        {"docs/views.md"},
		"tools/catalog/main.go": {
			"docs/danh-muc-ghi-chu.yaml", "docs/danh-muc-dung-chung.md", "console/src/shared/index.ts",
			"console/src/shared/khung/index.ts",
		},
		// Tên tệp ghép từ hai mẩu: viết liền thì chính test cấm gọi Nhanh (tests/arch) bắt nhầm tệp này.
		"tests/arch/no_nh" + "anh_test.go": nil,
		"tests/arch/skipdirs_test.go":      nil,
		"tests/deploy/commit_gate_test.go": nil,
		"tests/deploy/ci_test.go":          nil,
		"tests/deploy/len_ban_test.go":     nil,
		"tests/deploy/may_cu_test.go":      nil,
	}
}

// Tệp Go mới đọc docs/ hay console/ mà chưa khai thì đỏ ở đây, trước khi một pull request "chỉ tài liệu" làm main đỏ.
// Chỉ xét tệp git theo dõi; tests/e2e không tính: bộ đó chỉ chạy trên main.
func TestCI_CrossFilesDeclared(t *testing.T) {
	root := repoRoot(t)
	_, cross := groupRegexps(t)
	readers := crossReaders()
	const pathLit = `"(\.\./)*(docs|console)/[^"[:space:]]*"|"(docs|console)",[[:space:]]*"`
	found := map[string]bool{}
	for f := range strings.SplitSeq(git(t, root, "grep", "-l", "-E", pathLit, "--", "cmd", "internal", "tests", "tools"), "\n") {
		if !strings.HasSuffix(f, ".go") || strings.HasPrefix(f, "tests/e2e/") || strings.Contains(f, "/testdata/") {
			continue
		}
		found[f] = true
		if _, ok := readers[f]; !ok {
			t.Errorf("%s nhắc đường dẫn docs/ hay console/: khai nó trong crossReaders kèm tệp nó đọc, và thêm tệp đó vào cross_re của pr-changes (.github/workflows/ci.yml)", f)
		}
	}
	for f, reads := range readers {
		if !found[f] {
			t.Errorf("crossReaders còn %s nhưng tệp không còn nhắc docs/ hay console/: bỏ dòng đó", f)
		}
		for _, p := range reads {
			if !cross.MatchString(p) {
				t.Errorf("%s đọc %s nhưng cross_re của pr-changes không khớp: đổi riêng tệp đó sẽ không chạy test", f, p)
			}
			if _, err := os.Stat(filepath.Join(root, p)); err != nil {
				t.Errorf("%s khai đọc %s nhưng tệp không có: %v", f, p, err)
			}
		}
	}
}

// Các phần của pr-test cộng lại phải đúng bằng mọi gói Go (trừ tests/e2e), không sót, không trùng: chạy chính đoạn
// lệnh chia phần của ci.yml cho từng phần của matrix, chỉ thay lệnh chạy test bằng lệnh in danh sách gói.
func TestCI_PRTestShardsCoverEveryPackageOnce(t *testing.T) {
	j := needJob(t, readWorkflow(t), "pr-test")
	matrix, _ := j.Strategy["matrix"].(map[string]any)
	shards, _ := matrix["shard"].([]any)
	const call = `make --no-print-directory test-part RACE="$pkgs"`
	var script string
	for _, s := range j.Steps {
		if strings.Contains(s.Run, call) {
			script = strings.Replace(s.Run, call, `printf '%s\n' $pkgs`, 1)
		}
	}
	if script == "" || len(shards) == 0 {
		t.Fatalf("pr-test phải có matrix.shard (%d phần) và bước gọi %q", len(shards), call)
	}
	root := repoRoot(t)
	seen := map[string]int{}
	for _, sh := range shards {
		cmd := exec.CommandContext(t.Context(), "bash", "-c", script)
		cmd.Dir = root
		cmd.Env = append(os.Environ(), fmt.Sprintf("SHARD=%v", sh))
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("phần %v: %v\n%s", sh, err, out)
		}
		for p := range strings.FieldsSeq(string(out)) {
			seen[p]++
		}
	}
	list := exec.CommandContext(t.Context(), "go", "list", "./...")
	list.Dir = root
	out, err := list.Output()
	if err != nil {
		t.Fatalf("go list ./...: %v", err)
	}
	n := 0
	for p := range strings.FieldsSeq(string(out)) {
		if strings.HasSuffix(p, "/tests/e2e") {
			continue
		}
		n++
		if seen[p] != 1 {
			t.Errorf("gói %s nằm trong %d phần, muốn đúng 1", p, seen[p])
		}
	}
	if len(seen) != n {
		t.Errorf("các phần có %d gói, go list có %d gói (trừ tests/e2e)", len(seen), n)
	}
}

// Pull request được kiểm trên commit ghép đã chốt lúc sự kiện nổ; main có thể nhận commit mới trong lúc CI chạy. So với
// main mới hơn thì API, test vừa vào main bị coi là nhánh đã xóa (25/12/2026: pull request 40, 51 đỏ oan). Chạy đúng
// lệnh của pr-static trên kho git tạm: main cục bộ phải là bản main nằm trong commit ghép.
func TestCI_PRStaticComparesWithMergedMain(t *testing.T) {
	j := needJob(t, readWorkflow(t), "pr-static")
	steps := runs(j, regexp.MustCompile(`git branch -f main\b`))
	if len(steps) != 1 {
		t.Fatalf("pr-static có %d bước đặt nhánh main cục bộ, mong 1", len(steps))
	}
	dir := t.TempDir()
	run := func(env []string, name string, args ...string) string {
		t.Helper()
		cmd := exec.CommandContext(t.Context(), name, args...)
		cmd.Dir = dir
		cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL=/dev/null", "GIT_CONFIG_SYSTEM=/dev/null",
			"GIT_AUTHOR_NAME=t", "GIT_AUTHOR_EMAIL=t@example.com", "GIT_COMMITTER_NAME=t", "GIT_COMMITTER_EMAIL=t@example.com")
		cmd.Env = append(cmd.Env, env...)
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("%s %v: %v\n%s", name, args, err, out)
		}
		return strings.TrimSpace(string(out))
	}
	git := func(args ...string) string { t.Helper(); return run(nil, "git", args...) }
	commit := func(msg string) string {
		t.Helper()
		git("commit", "-q", "--allow-empty", "-m", msg)
		return git("rev-parse", "HEAD")
	}
	git("init", "-q", "-b", "main")
	commit("gốc")
	git("switch", "-q", "-c", "nhanh")
	commit("nhánh")
	git("switch", "-q", "main")
	merged := commit("main lúc mở pull request")
	git("switch", "-q", "--detach")
	git("merge", "-q", "--no-ff", "-m", "commit ghép", "nhanh")
	merge := git("rev-parse", "HEAD")
	git("switch", "-q", "main")
	newer := commit("API mới vào main trong lúc CI chạy")
	git("update-ref", "refs/remotes/origin/main", newer)

	step := func(event string) string {
		t.Helper()
		run([]string{"EVENT_NAME=" + event}, "bash", "-e", "-c", steps[0].Run)
		return git("rev-parse", "main")
	}
	if got := step("push"); got != newer {
		t.Errorf("push: main cục bộ = %s, mong giữ commit đang chạy %s", got, newer)
	}
	git("switch", "-q", "--detach", merge)
	if got := step("pull_request"); got != merged {
		t.Errorf("pull request: main cục bộ = %s, mong main trong commit ghép %s (main mới hơn: %s)", got, merged, newer)
	}
	if v := steps[0].Env["EVENT_NAME"]; v != "${{ github.event_name }}" {
		t.Errorf("EVENT_NAME = %q, mong ${{ github.event_name }}", v)
	}
}

// pr-xong là kết quả duy nhất của pull request: job pr-* nào không nằm trong needs của nó thì đỏ cũng không ai thấy.
func TestCI_PRDoneNeedsEveryPRJob(t *testing.T) {
	w := readWorkflow(t)
	done := needJob(t, w, "pr-xong")
	for name := range w.Jobs {
		if strings.HasPrefix(name, "pr-") && name != "pr-xong" && !needs(done, name) {
			t.Errorf("pr-xong thiếu %s trong needs", name)
		}
	}
}

// Cache Go và cache công cụ chỉ được ghi ở lượt push lên main. Pull request đọc được cache của main nhưng không đọc được
// của nhau; cache có sẵn của setup-go dùng một khóa chung, job nào xong trước thì quyết định nội dung và không ai ghi
// lại (24/12/2026: bản duy nhất trên main đã 13 ngày tuổi, job nào cũng biên dịch lại gần hết).
func TestCI_GoAndToolCachesWrittenOnlyByMainGate(t *testing.T) {
	for name, j := range readWorkflow(t).Jobs {
		for _, s := range j.Steps {
			switch {
			case strings.HasPrefix(s.Uses, "actions/setup-go@"):
				if on, ok := s.With["cache"].(bool); !ok || on {
					t.Errorf("job %s: setup-go phải có cache: false", name)
				}
			case strings.HasPrefix(s.Uses, "actions/cache@"):
				t.Errorf("job %s dùng %s (đọc rồi tự ghi, kể cả ở pull request): dùng actions/cache/restore", name, s.Uses)
			case strings.HasPrefix(s.Uses, "actions/cache/save@"):
				if !strings.Contains(s.If, "github.event_name == 'push'") {
					t.Errorf("job %s ghi cache ở bước %q: chỉ ghi khi push lên main (if: github.event_name == 'push')", name, s.Name)
				}
			}
		}
	}
}

// pr-test chỉ được bỏ qua test mà một job pull request khác làm đúng việc đó: TestLintCleanOnRealCode chạy
// golangci-lint trên cả repo, trùng job pr-lint. Nới cờ -skip để giấu test khác thì đỏ ở đây. make test (job ci trên
// main) không nhận TEST_FLAGS nên luôn chạy đủ.
func TestCI_PRTestSkipsOnlyDuplicatedLint(t *testing.T) {
	w := readWorkflow(t)
	var flags string
	for _, s := range needJob(t, w, "pr-test").Steps {
		if v, ok := s.Env["TEST_FLAGS"]; ok {
			flags = v
		}
	}
	skipped := regexp.MustCompile(`-skip[= ](\S+)`).FindAllStringSubmatch(flags, -1)
	if len(skipped) != 1 || skipped[0][1] != "^TestLintCleanOnRealCode" {
		t.Fatalf("TEST_FLAGS của pr-test là %q: chỉ được bỏ qua ^TestLintCleanOnRealCode", flags)
	}
	if len(runs(needJob(t, w, "pr-lint"), regexp.MustCompile(`^make lint$`))) == 0 {
		t.Error("pr-test bỏ qua TestLintCleanOnRealCode thì job pr-lint phải chạy make lint")
	}
	if out := makeDry(t, "test", "TEST_FLAGS=-run=X"); strings.Contains(out, "-run=X") {
		t.Errorf("make test không được nhận TEST_FLAGS:\n%s", out)
	}
	if out := makeDry(t, "test-part", "RACE=./x", "TEST_FLAGS=-run=X"); !strings.Contains(out, "-run=X") {
		t.Errorf("make test-part phải chuyển TEST_FLAGS cho go test:\n%s", out)
	}
}

// Image màn hình và cấu hình Kamal không dựng, không chạy được ở job nào khác: đổi gì làm chúng hỏng thì CI phải đỏ trước
// khi gộp, không đợi tới lúc lên bản.
func TestCI_ConsoleImageAndKamalChecked(t *testing.T) {
	w := readWorkflow(t)
	j := needJob(t, w, "pr-console-image")
	if !needs(j, "pr-changes") || !strings.Contains(j.If, "needs.pr-changes.outputs.image_console == 'true'") {
		t.Errorf("pr-console-image chạy theo nhóm image_console, if đang là %q", j.If)
	}
	for _, want := range []string{`image-check-console\.sh`, `cai-kamal\.sh`, `kamal config -c`} {
		if len(runs(j, regexp.MustCompile(want))) == 0 {
			t.Errorf("pr-console-image thiếu bước %s", want)
		}
	}
	re := changesRegexp(t, "image_re")
	for path, want := range map[string]bool{
		"docker/console/Caddyfile": true, "docker/kamal/crm.yml": true, "docker/kamal/Gemfile.lock": true,
		"scripts/ops/image-check-console.sh": true, "scripts/ops/cai-kamal.sh": true, ".github/actions/kamal/action.yml": true,
		"console/package-lock.json": true, "console/vite.config.ts": true, "console/index.html": true, ".github/workflows/ci.yml": true,
		"console/src/App.tsx": false, "internal/a.go": false, "docker/valkey/a.conf": false,
	} {
		if got := re.MatchString(path); got != want {
			t.Errorf("%s: kích pr-console-image = %v, muốn %v", path, got, want)
		}
	}
}

// Migration chạy lúc bản cũ còn phục vụ (docs/plan/trien-khai-kamal.md): test của mã cũ phải qua trên schema mới.
func TestCI_OldCodeOnNewSchema(t *testing.T) {
	w := readWorkflow(t)
	j := needJob(t, w, "pr-migration-cu")
	if !needs(j, "pr-changes") || !strings.Contains(j.If, "needs.pr-changes.outputs.migration == 'true'") {
		t.Errorf("pr-migration-cu chạy theo nhóm migration, if đang là %q", j.If)
	}
	if !needs(needJob(t, w, "pr-xong"), "pr-migration-cu") {
		t.Error("pr-xong phải chờ pr-migration-cu")
	}
	if len(runs(j, regexp.MustCompile(`scripts/ci/ma-cu-migration-moi\.sh`))) != 1 {
		t.Error("pr-migration-cu phải chạy scripts/ci/ma-cu-migration-moi.sh")
	}
	// Mã đọc bảng platform.* (việc chờ, webhook, phiên) không nằm trong internal/modules.
	for _, pkg := range []string{"./internal/modules/...", "./internal/platform/...", "./internal/httpapi/..."} {
		if len(runs(j, regexp.MustCompile(`go list .*`+regexp.QuoteMeta(pkg)))) != 1 {
			t.Errorf("pr-migration-cu chưa thử %s", pkg)
		}
	}
	re := changesRegexp(t, "migration_re")
	if !re.MatchString("migrations/0920_x.sql") || re.MatchString("migrations/embed.go") || re.MatchString("internal/a.go") {
		t.Errorf("migration_re = %s phải bắt đúng migrations/*.sql", re)
	}
}

// changesRegexp đọc mẫu <name>='…' ở bước xếp nhóm của pr-changes.
func changesRegexp(t *testing.T, name string) *regexp.Regexp {
	t.Helper()
	j := needJob(t, readWorkflow(t), "pr-changes")
	m := regexp.MustCompile(name + `='([^']+)'`).FindStringSubmatch(j.Steps[len(j.Steps)-1].Run)
	if m == nil {
		t.Fatalf("pr-changes không có %s", name)
	}
	return regexp.MustCompile(m[1])
}

// Cây mã cũ phải là commit cũ, riêng migrations/*.sql lấy của commit mới (kể cả tệp cũ không còn).
func TestOldCodeNewSchema_Tree(t *testing.T) {
	dir := newRepo(t)
	write := func(files map[string]string) string {
		for path, body := range files {
			full := filepath.Join(dir, path)
			if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(full, []byte(body), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		git(t, dir, "add", "-A")
		git(t, dir, "commit", "-q", "-m", "x")
		return git(t, dir, "rev-parse", "HEAD")
	}
	old := write(map[string]string{"internal/a.go": "cũ", "migrations/embed.go": "cũ", "migrations/0001_a.sql": "a"})
	next := write(map[string]string{"internal/a.go": "mới", "migrations/embed.go": "mới", "migrations/0002_b.sql": "b"})
	if err := os.Rename(filepath.Join(dir, "migrations/0001_a.sql"), filepath.Join(dir, "migrations/0009_a.sql")); err != nil {
		t.Fatal(err)
	}
	renumbered := write(nil)
	marked := write(map[string]string{"migrations/0003_c.sql": "-- len-tay: đổi tên cột\n"})
	run := func(newer string) (string, string) {
		tree := filepath.Join(t.TempDir(), "cu")
		cmd := exec.CommandContext(t.Context(), "bash", filepath.Join(repoRoot(t), "scripts/ci/ma-cu-migration-moi.sh"), old, newer, tree)
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("%v\n%s", err, out)
		}
		return tree, string(out)
	}
	if tree, _ := run(renumbered); !fileExists(filepath.Join(tree, "migrations/0009_a.sql")) || fileExists(filepath.Join(tree, "migrations/0001_a.sql")) {
		t.Error("migration đổi số phải thay tệp cũ, không để cả hai")
	}
	tree, _ := run(next)
	for path, want := range map[string]string{"internal/a.go": "cũ", "migrations/embed.go": "cũ", "migrations/0001_a.sql": "a", "migrations/0002_b.sql": "b"} {
		b, err := os.ReadFile(filepath.Join(tree, path))
		if err != nil || string(b) != want {
			t.Errorf("%s = %q (%v), mong %q", path, b, err, want)
		}
	}
	if tree, out := run(marked); !strings.Contains(out, "0003_c.sql") {
		t.Errorf("migration ghi len-tay phải được báo bỏ qua:\n%s", out)
	} else if _, err := os.Stat(tree); err == nil {
		t.Error("đã dựng cây mã cũ dù migration ghi len-tay")
	}
}

func fileExists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}
