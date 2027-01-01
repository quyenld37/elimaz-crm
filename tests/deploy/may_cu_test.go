package deploy_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// mayCu là thư mục giả của máy thử cũ: src đang chạy và src.new-<mã> đã dựng, khác nhau đúng các tệp trong change.
func mayCu(t *testing.T, change map[string]string) (dir string) {
	t.Helper()
	dir = t.TempDir()
	write := func(path, body string) { t.Helper(); ghiTep(t, dir, path, body) }
	for _, src := range []string{"src", "src.new-bbbbbbb"} {
		write(src+"/internal/a.go", "một")
		write(src+"/migrations/0001.sql", "một")
		write(src+"/docker/compose.dev.yml", "một")
	}
	write("src/console/dist/index.html", "trang cũ")
	write("src/console/dist/assets/cu.js", "cũ")
	write("src.new-bbbbbbb/console/dist/index.html", "trang mới")
	write("src.new-bbbbbbb/console/dist/assets/moi.js", "mới")
	for path, body := range change {
		write("src.new-bbbbbbb/"+path, body)
	}
	if err := os.Mkdir(filepath.Join(dir, "sao-luu"), 0o700); err != nil {
		t.Fatal(err)
	}
	dc := "#!/bin/sh\nexec docker compose \"$@\"\n"
	if err := os.WriteFile(filepath.Join(dir, "dc.sh"), []byte(dc), 0o700); err != nil { //nolint:gosec // lệnh giả phải chạy được
		t.Fatal(err)
	}
	return dir
}

func chayMayCu(t *testing.T, dir, health, viec string) (code int, out, calls string) {
	t.Helper()
	bin, log := fakeCommands(t, map[string]string{
		"flock": "exit 0",
		"docker": `case "$*" in
*Health.Status*) echo ` + health + ` ;;
"inspect "*) echo sha256:dangchay ;;
"build "*) exit "${IMAGE_HONG:-0}" ;;
*pg_dump*) ls -l "$MAY_CU_DIR"/sao-luu/*.dump | cut -c1-10 >"$MAY_CU_DIR/quyen-luc-ghi" ;;
esac`,
	})
	code, out = runScript(t, bin, []string{"MAY_CU_DIR=" + dir, "MAY_CU_CHO=1", "IMAGE_HONG=" + os.Getenv("IMAGE_HONG")}, "scripts/ops/may-cu.sh", viec, "bbbbbbb")
	return code, out, log()
}

func docTep(t *testing.T, parts ...string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(parts...))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// Chỉ đổi màn hình: không container nào bị dừng hay tạo lại, tệp của bản trước còn nguyên cho tab đang mở, và thư mục dist
// vẫn là thư mục gateway đang gắn. Lùi thì trả lại đúng trang cũ, cũng không tắt gì.
func TestMayCu_ConsoleOnlyStopsNothing(t *testing.T) {
	dir := mayCu(t, map[string]string{"console/src/a.ts": "mới", "docs/a.md": "mới"})
	dist := filepath.Join(dir, "src/console/dist")
	before, err := os.Stat(dist)
	if err != nil {
		t.Fatal(err)
	}
	for _, step := range []struct{ viec, index string }{{"len", "trang mới"}, {"lui", "trang cũ"}} {
		code, out, calls := chayMayCu(t, dir, "healthy", step.viec)
		if code != 0 || strings.Contains(calls, "compose") || strings.Contains(calls, "pg_dump") {
			t.Fatalf("%s: mã %d, không được đụng container\n%s\n%s", step.viec, code, out, calls)
		}
		if got := docTep(t, dist, "index.html"); got != step.index {
			t.Fatalf("%s: index.html = %q", step.viec, got)
		}
		if docTep(t, dist, "assets/cu.js") != "cũ" || docTep(t, dist, "assets/moi.js") != "mới" {
			t.Fatalf("%s: mất tệp của một trong hai bản", step.viec)
		}
		after, err := os.Stat(dist)
		if err != nil || !os.SameFile(before, after) {
			t.Fatalf("%s: dist đã thành thư mục khác, gateway sẽ không thấy (%v)", step.viec, err)
		}
	}
}

// Có đổi máy chủ: sao lưu và đồng bộ quyền chạy khi bản cũ còn phục vụ, rồi mới tạo lại đúng ba phần máy chủ.
func TestMayCu_BackendRestartsLast(t *testing.T) {
	dir := mayCu(t, map[string]string{"internal/a.go": "hai"})
	code, out, calls := chayMayCu(t, dir, "healthy", "len")
	dump, migrate, up := strings.Index(calls, "pg_dump"), strings.Index(calls, "crm-migrate"), strings.Index(calls, "compose up")
	if code != 0 || dump < 0 || migrate < dump || up < migrate {
		t.Fatalf("mã %d, sai thứ tự\n%s\n%s", code, out, calls)
	}
	if got := docTep(t, dir, "quyen-luc-ghi"); got != "-rw-------\n" { // tệp có dữ liệu khách, phải kín ngay từ lúc đang ghi
		t.Fatalf("quyền tệp sao lưu lúc đang ghi: %q", got)
	}
	if strings.Contains(calls, "compose stop") || strings.Contains(calls, "gateway") || docTep(t, dir, "src/internal/a.go") != "hai" {
		t.Fatalf("không được dừng trước hay đụng gateway\n%s", calls)
	}
}

func TestMayCu_UnhealthyGoesBack(t *testing.T) {
	dir := mayCu(t, map[string]string{"internal/a.go": "hai"})
	code, _, calls := chayMayCu(t, dir, "unhealthy", "len")
	if code == 0 || strings.Count(calls, "compose up") != 2 || !strings.Contains(calls, "tag sha256:dangchay crm:thu\n") {
		t.Fatalf("mã %d, phải trả image cũ rồi bật lại\n%s", code, calls)
	}
	if docTep(t, dir, "src/console/dist/index.html") != "trang cũ" {
		t.Fatal("bản mới hỏng mà màn hình đã đổi")
	}
}

func TestMayCu_RefusesMigrationAndCompose(t *testing.T) {
	for _, path := range []string{"migrations/0002.sql", "docker/compose.dev.yml"} {
		dir := mayCu(t, map[string]string{path: "hai"})
		code, out, calls := chayMayCu(t, dir, "healthy", "len")
		if code == 0 || strings.Contains(calls, "compose") || !strings.Contains(out, path) {
			t.Errorf("%s: mã %d, phải từ chối trước khi đổi gì\n%s\n%s", path, code, out, calls)
		}
	}
}

// Dựng image chạy nền cùng lúc với dựng màn hình: image hỏng thì vẫn phải báo lỗi, không được báo xong.
func TestMayCu_BuildReportsImageFailure(t *testing.T) {
	for hong, want := range map[string]string{"0": "DUNG-XONG có đổi máy chủ", "1": "dựng image lỗi"} {
		t.Setenv("IMAGE_HONG", hong)
		dir := mayCu(t, map[string]string{"internal/a.go": "hai"})
		moi := filepath.Join(dir, "src.new-bbbbbbb")
		if out, err := exec.CommandContext(t.Context(), "tar", "czf", filepath.Join(dir, "crm-main-bbbbbbb.tgz"), "-C", moi, ".").CombinedOutput(); err != nil { //nolint:gosec // đường dẫn tạm của test
			t.Fatalf("tar: %v\n%s", err, out)
		}
		if err := os.RemoveAll(moi); err != nil {
			t.Fatal(err)
		}
		if code, out, _ := chayMayCu(t, dir, "healthy", "dung"); (code == 0) != (hong == "0") || !strings.Contains(out, want) {
			t.Errorf("image hỏng=%s: mã %d\n%s", hong, code, out)
		}
	}
}
