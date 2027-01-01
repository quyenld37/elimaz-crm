package deploy_test

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// xetRepo là repo git tạm có một nhánh main; ci ghi kết quả lượt CI giả của từng commit.
type xetRepo struct {
	dir string
	ci  string // thư mục: <sha> chứa các dòng "<job>\t<kết quả>", dòng đầu là trạng thái của lượt
}

func newXetRepo(t *testing.T) xetRepo {
	t.Helper()
	return xetRepo{dir: newRepo(t), ci: t.TempDir()}
}

// commit ghi các tệp (đường dẫn → nội dung) thành một commit trên main, kèm kết quả CI. ciState: "xanh", "đỏ", "đang chạy",
// "không có". Nhóm chạy suy từ tệp như pr-changes: console/ là màn hình, docs/ và .md không gì cả, còn lại là máy chủ.
func (r xetRepo) commit(t *testing.T, ciState string, files map[string]string) string {
	t.Helper()
	backend, console, migration := false, false, false
	for path, body := range files {
		full := filepath.Join(r.dir, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		migration = migration || strings.HasPrefix(path, "migrations/")
		switch {
		case strings.HasPrefix(path, "console/"):
			console = true
		case !strings.HasPrefix(path, "docs/") && !strings.HasSuffix(path, ".md"):
			backend = true
		}
	}
	git(t, r.dir, "add", "-A")
	git(t, r.dir, "commit", "-q", "-m", fmt.Sprintf("đổi %d tệp", len(files)))
	sha := strings.TrimSpace(git(t, r.dir, "rev-parse", "HEAD"))
	if ciState == "không có" {
		return sha
	}
	result := map[string]string{"xanh": "success", "đỏ": "failure", "đang chạy": ""}[ciState]
	group := func(on bool) string {
		if on {
			return result
		}
		return "skipped"
	}
	status := "completed"
	if ciState == "đang chạy" {
		status = "in_progress"
	}
	out := status + "\npr-changes\tsuccess\npr-secrets\tsuccess\npr-static\t" + group(backend) + "\npr-test (1/8)\t" + group(backend) +
		"\npr-console\t" + group(console) +
		"\npr-migration-cu (1)\t" + group(migration) + "\nimager-vips\tsuccess\nci\tskipped\n" // imager-vips chạy ở mọi lượt, kể cả chỉ đổi màn hình
	if err := os.WriteFile(filepath.Join(r.ci, sha), []byte(out), 0o600); err != nil {
		t.Fatal(err)
	}
	return sha
}

// fakeGH trả lời hai lệnh mà xet-len-ban.sh gọi, đọc từ thư mục ci; mã lượt chạy chính là sha.
const fakeGH = `[ -z "$GH_HONG" ] || { echo "HTTP 403: rate limit" >&2; exit 1; }
case "$1 $2" in
"run list") while [ $# -gt 0 ]; do [ "$1" = --commit ] && s=$2; shift; done
  [ ! -f "$CI_GIA/$s" ] || echo "$s $(head -1 "$CI_GIA/$s")" ;;
"run view") tail -n +2 "$CI_GIA/$3" ;;
*) exit 9 ;;
esac`

// xet chạy scripts/ops/xet-len-ban.sh trong repo tạm; trả các dòng khóa=giá trị.
func (r xetRepo) xet(t *testing.T, tip, server, console string) (code int, kv map[string]string) {
	t.Helper()
	bin, _ := fakeCommands(t, map[string]string{"gh": fakeGH})
	code, out := runScript(t, bin, []string{"CI_GIA=" + r.ci, "XET_REPO=" + r.dir}, "scripts/ops/xet-len-ban.sh", tip, server, console)
	kv = map[string]string{}
	for line := range strings.SplitSeq(out, "\n") {
		if k, v, ok := strings.Cut(line, "="); ok {
			kv[k] = v
		}
	}
	t.Logf("thoát %d\n%s", code, out)
	return code, kv
}

func wantXet(t *testing.T, kv map[string]string, sha, server, console string) {
	t.Helper()
	if kv["sha"] != sha || kv["may_chu"] != server || kv["man_hinh"] != console {
		t.Errorf("sha=%q may_chu=%q man_hinh=%q; mong %q %q %q", kv["sha"], kv["may_chu"], kv["man_hinh"], sha, server, console)
	}
}

const goFile = "internal/a.go"

func TestXet_DocsOnly(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	tip := r.commit(t, "xanh", map[string]string{"docs/a.md": "x", "CLAUDE.md": "y"})
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, "", "false", "false")
	if kv["bao"] != "false" {
		t.Error("không có gì mới mà vẫn báo Telegram")
	}
}

// Test và CI không nằm trong image: đổi chúng không cần lên bản.
func TestXet_TestsAndCIOnly(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	tip := r.commit(t, "xanh", map[string]string{"internal/a_test.go": "x", ".github/workflows/ci.yml": "y", "tests/x.go": "z"})
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, "", "false", "false")
}

func TestXet_ConsoleOnly(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	tip := r.commit(t, "xanh", map[string]string{"console/src/App.tsx": "x"})
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, tip, "false", "true")
}

// 31/12/2026: lượt đỏ 0a78e89cd (máy chủ) rồi lượt xanh 7c69250a6 (chỉ màn hình). Lượt xanh không nói gì về máy chủ.
func TestXet_BackendRedThenConsoleGreen(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	red := r.commit(t, "đỏ", map[string]string{goFile: "2"})
	tip := r.commit(t, "xanh", map[string]string{"console/src/App.tsx": "x"})
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, "", "false", "false")
	if !strings.Contains(kv["ly_do"], red[:9]) || kv["bao"] != "true" {
		t.Errorf("ly_do=%q bao=%q; mong nêu commit đỏ %s và báo", kv["ly_do"], kv["bao"], red[:9])
	}
}

func TestXet_BackendRedThenFixed(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	r.commit(t, "đỏ", map[string]string{goFile: "2"})
	tip := r.commit(t, "xanh", map[string]string{goFile: "3"})
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, tip, "true", "false")
}

// Màn hình CI 5 phút, máy chủ 15 phút: lượt màn hình gộp sau xong trước thì chờ; lượt máy chủ xong thì cả hai cùng lên.
func TestXet_BackendStillRunning(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	mid := r.commit(t, "đang chạy", map[string]string{goFile: "2"})
	tip := r.commit(t, "xanh", map[string]string{"console/src/App.tsx": "x"})
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, "", "false", "false")
	if kv["bao"] != "false" {
		t.Error("CI chưa xong là chuyện thường, không báo Telegram")
	}
	b, err := os.ReadFile(filepath.Join(r.ci, mid))
	if err != nil {
		t.Fatal(err)
	}
	done := strings.NewReplacer("in_progress", "completed", "pr-static\t\n", "pr-static\tsuccess\n", "pr-test (1/8)\t\n", "pr-test (1/8)\tsuccess\n").
		Replace(string(b))
	if err := os.WriteFile(filepath.Join(r.ci, mid), []byte(done), 0o600); err != nil { //nolint:gosec // tệp trong t.TempDir
		t.Fatal(err)
	}
	_, kv = r.xet(t, tip, base, base)
	wantXet(t, kv, tip, "true", "true")
}

// Commit đầu main còn chạy CI thì lên bản xanh ngay trước nó, không chờ.
func TestXet_FallsBackToOlderGreen(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	green := r.commit(t, "xanh", map[string]string{goFile: "2"})
	tip := r.commit(t, "đang chạy", map[string]string{goFile: "3"})
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, green, "true", "false")
}

// Commit không có lượt CI nào (GitHub bỏ sót, hay [skip ci]) chưa được kiểm: không lên qua nó.
func TestXet_CommitWithoutCI(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	r.commit(t, "không có", map[string]string{goFile: "2"})
	tip := r.commit(t, "xanh", map[string]string{"console/src/App.tsx": "x"})
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, "", "false", "false")
}

func TestXet_OlderThanRunning(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	old := r.commit(t, "xanh", map[string]string{goFile: "1"})
	running := r.commit(t, "xanh", map[string]string{goFile: "2"})
	_, kv := r.xet(t, old, running, running)
	wantXet(t, kv, "", "false", "false")
}

// Máy chủ và màn hình đang ở hai bản khác nhau (lần trước chỉ lên màn hình): so từng phần với bản của chính nó.
func TestXet_PartsAtDifferentVersions(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	server := r.commit(t, "xanh", map[string]string{goFile: "1"})
	console := r.commit(t, "xanh", map[string]string{"console/src/App.tsx": "x"})
	tip := r.commit(t, "xanh", map[string]string{goFile: "2"})
	_, kv := r.xet(t, tip, server, console)
	wantXet(t, kv, tip, "true", "false")
}

// Không lên được đầu main thì tìm bản cũ hơn, nhưng không bao giờ cũ hơn bản đang chạy của phần nào.
func TestXet_NeverMovesAPartBack(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	server := r.commit(t, "xanh", map[string]string{goFile: "1"})
	r.commit(t, "xanh", map[string]string{goFile: "2"})
	console := r.commit(t, "đỏ", map[string]string{"console/src/App.tsx": "x", goFile: "3"})
	tip := r.commit(t, "đang chạy", map[string]string{goFile: "4"})
	_, kv := r.xet(t, tip, server, console)
	wantXet(t, kv, "", "false", "false")
}

// Một lần gộp nhiều tệp: danh sách dài không được làm script tưởng là không có gì đổi.
func TestXet_ManyFiles(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	files := map[string]string{}
	for i := range 3000 {
		files[fmt.Sprintf("internal/rat/dai/de/day/bo/dem/cua/ong/lenh/tep%04d.go", i)] = "x"
	}
	tip := r.commit(t, "xanh", files)
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, tip, "true", "false")
}

// Job mã cũ đỏ thì lượt Go xanh về sau không xóa được nó: lượt sau không thử lại migration đó.
func TestXet_MigrationRedThenGoGreen(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	red := r.commit(t, "đỏ", map[string]string{"migrations/0002_x.sql": "-- +goose Up\n"})
	tip := r.commit(t, "xanh", map[string]string{goFile: "2"})
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, "", "false", "false")
	if !strings.Contains(kv["ly_do"], red[:9]) || kv["bao"] != "true" {
		t.Errorf("ly_do=%q bao=%q; mong nêu %s và báo", kv["ly_do"], kv["bao"], red[:9])
	}
}

// Lần 1 thêm cột, lần 2 bỏ cột cũ, cả hai cùng chờ: CI thử lần 2 với mã của lần 1, không phải với bản đang chạy. Lên lần 1
// trước, lượt sau mới lên lần 2.
func TestXet_TwoMigrationsPendingGoOneByOne(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	first := r.commit(t, "xanh", map[string]string{"migrations/0002_them.sql": "x", goFile: "2"})
	tip := r.commit(t, "xanh", map[string]string{"migrations/0003_bo.sql": "x", goFile: "3"})
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, first, "true", "false")
	if !strings.Contains(kv["ly_do"], tip[:9]) {
		t.Errorf("ly_do=%q; mong nêu bản còn chờ %s", kv["ly_do"], tip[:9])
	}
	_, kv = r.xet(t, tip, first, base)
	wantXet(t, kv, tip, "true", "false")
}

// GitHub không trả lời thì phải đỏ: coi như "chưa có CI" thì bản không lên mà không ai hay.
func TestXet_GitHubDown(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	tip := r.commit(t, "xanh", map[string]string{goFile: "2"})
	bin, _ := fakeCommands(t, map[string]string{"gh": fakeGH})
	env := []string{"CI_GIA=" + r.ci, "XET_REPO=" + r.dir, "GH_HONG=1"}
	if code, out := runScript(t, bin, env, "scripts/ops/xet-len-ban.sh", tip, base, base); code == 0 {
		t.Errorf("gh lỗi mà thoát 0:\n%s", out)
	}
}

// Màn hình đứng yên nhiều ngày: CI cũ của nó không liên quan tới lần lên máy chủ.
func TestXet_UnchangedPartNotChecked(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	console := r.commit(t, "xanh", map[string]string{goFile: "1"})
	r.commit(t, "không có", map[string]string{goFile: "2"})
	server := r.commit(t, "xanh", map[string]string{goFile: "3"})
	tip := r.commit(t, "xanh", map[string]string{goFile: "4"})
	_, kv := r.xet(t, tip, server, console)
	wantXet(t, kv, tip, "true", "false")
}

func TestXet_MigrationNeedsHand(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	r.commit(t, "xanh", map[string]string{"migrations/0002_x.sql": "-- len-tay: đổi tên cột\n-- +goose Up\n"})
	tip := r.commit(t, "xanh", map[string]string{goFile: "2"})
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, "", "false", "false")
	if !strings.Contains(kv["ly_do"], "0002_x.sql") || kv["bao"] != "true" {
		t.Errorf("ly_do=%q bao=%q; mong nêu tên migration và báo", kv["ly_do"], kv["bao"])
	}
}

func TestXet_InfraChanged(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	base := r.commit(t, "xanh", map[string]string{goFile: "1"})
	tip := r.commit(t, "xanh", map[string]string{goFile: "2", "docker/compose.prod.yml": "x"})
	_, kv := r.xet(t, tip, base, base)
	wantXet(t, kv, tip, "true", "false")
	if kv["nhac_ha_tang"] != "true" {
		t.Error("đổi compose mà không nhắc làm tay phần hạ tầng")
	}
}

// Không biết bản đang chạy thì không đoán. Bản đang chạy không nằm trên main (ai đó lên tay từ nhánh khác) cũng vậy.
func TestXet_UnknownRunning(t *testing.T) {
	t.Parallel()
	r := newXetRepo(t)
	tip := r.commit(t, "xanh", map[string]string{goFile: "1"})
	if code, _ := r.xet(t, tip, "", tip); code == 0 {
		t.Error("thiếu bản máy chủ đang chạy mà vẫn thoát 0")
	}
	if code, _ := r.xet(t, tip, strings.Repeat("f", 40), tip); code == 0 {
		t.Error("bản đang chạy không có trong repo mà vẫn thoát 0")
	}
	git(t, r.dir, "switch", "-q", "-c", "khac")
	other := r.commit(t, "xanh", map[string]string{goFile: "khác"})
	git(t, r.dir, "switch", "-q", "main")
	tip = r.commit(t, "xanh", map[string]string{goFile: "2"})
	if code, _ := r.xet(t, tip, other, tip); code == 0 {
		t.Error("bản đang chạy không nằm trên main mà vẫn thoát 0")
	}
}

// ---- len-ban-tu-dong.sh: lên từng phần, hỏng phần nào thì đưa phần đó về bản cũ.

const fakeKamalState = `case "$1" in
app) while [ $# -gt 0 ]; do [ "$1" = -c ] && c=$2; shift; done; cat "$MAY/$(basename "$c")" ;;
deploy) for a; do case "$a" in --version=*) v=${a#*=} ;; docker/kamal/*) c=$(basename "$a") ;; esac; done
  echo "$v" >"$MAY/$c"; [ "$c" != "$HONG" ] ;;
rollback) echo "$2" >"$MAY/$(basename "$4")" ;;
esac`

func TestLenBanTuDong_FailedPartGoesBack(t *testing.T) {
	old, sha := strings.Repeat("1", 40), strings.Repeat("2", 40)
	for name, c := range map[string]struct{ broken, server, console string }{
		"đạt":           {"", sha, sha},
		"máy chủ hỏng":  {"crm.yml", old, old},
		"màn hình hỏng": {"console.yml", sha, old},
	} {
		t.Run(name, func(t *testing.T) {
			may := t.TempDir()
			for _, f := range []string{"crm.yml", "console.yml"} {
				if err := os.WriteFile(filepath.Join(may, f), []byte(old+"\n"), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			bin, calls := fakeCommands(t, map[string]string{"docker": "exit 0", "kamal": fakeKamalState})
			env := append(kamalScriptEnv(), "MAY="+may, "HONG="+c.broken)
			code, out := runScript(t, bin, env, "scripts/ops/len-ban-tu-dong.sh", sha, "true", "true", old, old)
			if (code == 0) != (c.broken == "") {
				t.Errorf("thoát %d\n%s", code, out)
			}
			for f, want := range map[string]string{"crm.yml": c.server, "console.yml": c.console} {
				b, err := os.ReadFile(filepath.Join(may, f))
				if err != nil || strings.TrimSpace(string(b)) != want {
					t.Errorf("%s đang chạy %.7s (%v), mong %.7s\n%s", f, b, err, want, calls())
				}
			}
		})
	}
}

// Migrate lỗi thì chưa container nào đổi: không lùi, để khỏi khởi động lại bản đang phục vụ.
func TestLenBanTuDong_NothingChangedNoRollback(t *testing.T) {
	old, sha := strings.Repeat("1", 40), strings.Repeat("2", 40)
	bin, calls := fakeCommands(t, map[string]string{"docker": "exit 0", "kamal": `case "$1" in app) echo ` + old + ` ;; deploy) exit 1 ;; esac`})
	if code, _ := runScript(t, bin, kamalScriptEnv(), "scripts/ops/len-ban-tu-dong.sh", sha, "true", "false", old, old); code == 0 {
		t.Error("lên bản lỗi mà thoát 0")
	}
	if strings.Contains(calls(), "kamal rollback") {
		t.Errorf("đã lùi dù chưa đổi gì:\n%s", calls())
	}
}

// ---- Luật của workflow len-ban.yml.

const lenBanWorkflow = "../../.github/workflows/len-ban.yml"

func TestLenBanWorkflow_Rules(t *testing.T) {
	w := readWorkflowFile(t, lenBanWorkflow)
	raw, err := os.ReadFile(lenBanWorkflow)
	if err != nil {
		t.Fatal(err)
	}
	run, _ := w.On["workflow_run"].(map[string]any)
	if got, want := run["workflows"], []any{"ci"}; !slices.Equal(got.([]any), want) {
		t.Errorf("workflow_run theo %v, mong %v", got, want)
	}
	if _, ok := w.On["workflow_dispatch"]; !ok || len(w.On) != 2 {
		t.Errorf("chỉ chạy sau ci và khi bấm tay, đang là %v", w.On)
	}
	if len(w.Permissions) != 1 || w.Permissions["contents"] != "read" {
		t.Errorf("quyền mặc định phải chỉ là contents: read, đang là %v", w.Permissions)
	}
	// Điều kiện của lượt tự động: công tắc bật, ci xanh, từ lần push lên main (không phải pull request, kể cả từ fork).
	for _, want := range []string{"vars.TU_DONG_LEN == 'bat'", "github.event.workflow_run.conclusion == 'success'", "github.event.workflow_run.event == 'push'"} {
		if !strings.Contains(needJob(t, w, "xet").If, want) {
			t.Errorf("job xet thiếu điều kiện %s", want)
		}
		if !strings.Contains(w.Concurrency.Group, want) {
			t.Errorf("concurrency.group thiếu %s: lượt không lên bản sẽ chen mất chỗ chờ của lượt thật", want)
		}
	}
	if !regexp.MustCompile(`(?m)^  cancel-in-progress: false$`).Match(raw) {
		t.Error("không được hủy lượt đang lên bản giữa chừng (cancel-in-progress: false)")
	}
	// Lùi, lên bằng tay phải chạy được cả khi các vai trò đang lệch bản: đó là lúc cần chúng nhất.
	for _, v := range []string{"may_chu_cu", "man_hinh_cu"} {
		if len(runs(needJob(t, w, "xet"), regexp.MustCompile(v+`=\$\(.*\) \|\| \[ "\$VIEC" != tu-dong \]`))) != 1 {
			t.Errorf("job xet: không đọc được %s thì chỉ lượt tự động được dừng", v)
		}
	}
	// Thiếu hàm trạng thái thì GitHub tự thêm success(), tính cả job dung-* bị bỏ qua: lên riêng máy chủ là job tiep không chạy.
	for _, name := range []string{"len", "tiep"} {
		if !strings.Contains(needJob(t, w, name).If, "!cancelled()") {
			t.Errorf("job %s: if thiếu !cancelled()", name)
		}
	}
	checkLenBanJobs(t, w, string(raw))
}

func checkLenBanJobs(t *testing.T, w workflow, raw string) {
	t.Helper()
	for name, j := range w.Jobs {
		// Phần thân của job trong tệp, để tìm secrets. ở mọi chỗ (env, with, run).
		_, body, ok := strings.Cut(raw, "\n  "+name+":\n")
		if !ok {
			t.Fatalf("không tìm thấy job %s", name)
		}
		if end := regexp.MustCompile(`(?m)^  [\w-]+:$`).FindStringIndex(body); end != nil {
			body = body[:end[0]]
		}
		if name == "tiep" { // chỉ gọi lại chính workflow này, không cần khóa
			if strings.Contains(body, "secrets.") || len(j.Permissions) != 1 || j.Permissions["actions"] != "write" {
				t.Errorf("job tiep chỉ được quyền actions: write và không đọc khóa, đang là %v", j.Permissions)
			}
			continue
		}
		build := strings.HasPrefix(name, "dung")
		if strings.Contains(body, "secrets.") == build {
			t.Errorf("job %s: secrets. chỉ và phải ở các job nối máy chủ hay gửi tin; job dựng image chạy mã của gói npm, Go", name)
		}
		if env := regexp.MustCompile(`(?m)^    environment: may-thu$`).MatchString(body); env == build {
			t.Errorf("job %s: environment may-thu = %v (chỉ nhánh main đọc được khóa)", name, env)
		}
		if (j.Permissions["packages"] == "write") != build {
			t.Errorf("job %s: packages = %q, chỉ job dựng image được ghi", name, j.Permissions["packages"])
		}
		checkLenBanSteps(t, name, j.Steps)
	}
}

func checkLenBanSteps(t *testing.T, name string, steps []step) {
	t.Helper()
	pinned := regexp.MustCompile(`^(\./\.github/actions/kamal|[\w.-]+/[\w./-]+@[0-9a-f]{40})$`)
	for _, s := range steps {
		if s.Uses != "" && !pinned.MatchString(s.Uses) {
			t.Errorf("job %s: %q chưa ghim mã commit", name, s.Uses)
		}
		// ${{ }} trong run là chỗ chèn lệnh: giá trị người dùng gõ phải đi qua env.
		if strings.Contains(s.Run, "${{") {
			t.Errorf("job %s, bước %q: dùng ${{ }} trong run", name, s.Name)
		}
	}
}
