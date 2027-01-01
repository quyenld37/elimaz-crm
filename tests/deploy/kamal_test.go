package deploy_test

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/go-faster/yaml"
)

const prodEnvExample = "docker/compose.prod.env.example"

// Khi chạy bằng Kamal, compose giữ hạ tầng còn ba vai trò là của Kamal: bật nhầm ở cả hai nơi là hai worker chạy cùng
// lúc.
func TestKamalCompose_LeavesAppToKamal(t *testing.T) {
	files := []string{"-p", "crm", "-f", "docker/compose.prod.yml", "-f", "docker/compose.kamal.yml", "--env-file", prodEnvExample}
	p := config(t, files...)
	prod := prodProject(t)
	for name := range prod.Services {
		_, has := p.Services[name]
		if app := slices.Contains(appServices, name); app == has {
			t.Errorf("%s: có trong compose = %v, là vai trò của Kamal = %v", name, has, app)
		}
	}
	for name, s := range p.Services {
		if len(s.Ports) > 0 {
			t.Errorf("%s mở cổng ra máy: %+v", name, s.Ports)
		}
	}
	if n := p.Services["imager"].Networks; len(n) != 1 || !p.Networks["imaging"].Internal {
		t.Errorf("imager ở mạng %v, mong chỉ imaging (internal)", n)
	}
	if _, ok := p.Services["imager"].Networks["imaging"]; !ok {
		t.Error("imager không ở mạng imaging")
	}
	// Tên thật mà docker/kamal/crm.yml dùng để nối ba vai trò vào.
	for key, want := range map[string]string{"default": "crm_default", "imaging": "crm_imaging"} {
		if got := p.Networks[key].Name; got != want {
			t.Errorf("mạng %s tên %q, mong %s", key, got, want)
		}
	}
	if _, ok := config(t, append(files, "--profile", "migrate")...).Services["crm-migrate"]; !ok {
		t.Error("bật profile migrate mà không có crm-migrate")
	}
}

// Mạng "kamal" là nơi lưu lượng internet vào (cloudflared, kamal-proxy, ứng dụng). Kho dữ liệu không được ở đó: master,
// volume, filer của seaweedfs và jaeger không có xác thực (Task 410, C-01). Trình duyệt tải ảnh qua s3-cong-khai, chỉ
// chuyển cổng S3 có kiểm chữ ký.
func TestKamalCompose_IngressApartFromData(t *testing.T) {
	p := config(t, "-p", "crm", "-f", "docker/compose.prod.yml", "-f", "docker/compose.kamal.yml", "--env-file", prodEnvExample,
		"--profile", "migrate", "--profile", "khoi-tao-kho")
	if n := p.Networks["kamal"]; n.Name != "kamal" || !n.External {
		t.Errorf("mạng kamal = %+v, mong có sẵn bên ngoài, tên kamal", n)
	}
	var onKamal []string
	for name, s := range p.Services {
		if _, ok := s.Networks["kamal"]; ok {
			onKamal = append(onKamal, name)
		}
	}
	slices.Sort(onKamal)
	if want := []string{"cloudflared", "s3-cong-khai"}; !slices.Equal(onKamal, want) {
		t.Errorf("dịch vụ trên mạng kamal: %v, mong %v", onKamal, want)
	}
	for n := range p.Services["cloudflared"].Networks {
		for name, s := range p.Services {
			if _, ok := s.Networks[n]; ok && name != "cloudflared" && name != "s3-cong-khai" {
				t.Errorf("cloudflared chung mạng %s với %s", n, name)
			}
		}
	}
	fwd := p.Services["s3-cong-khai"]
	if want := []string{"TCP-LISTEN:8333,fork,reuseaddr", "TCP:seaweedfs:8333"}; !slices.Equal(fwd.Command, want) {
		t.Errorf("s3-cong-khai chạy %v, mong %v", fwd.Command, want)
	}
}

// Kamal từ chối lên bản với image không mang nhãn service trùng tên trong cấu hình (validate_image).
func TestKamalImage_ServiceLabel(t *testing.T) {
	for path, want := range map[string]string{"Dockerfile": "LABEL service=crm", "docker/console/Dockerfile": "LABEL service=crm-console"} {
		b, err := os.ReadFile("../../" + path)
		if err != nil {
			t.Error(err)
			continue
		}
		if !slices.Contains(strings.Split(string(b), "\n"), want) {
			t.Errorf("%s thiếu dòng %q", path, want)
		}
	}
}

// kamalConfig là phần của docker/kamal/*.yml mà test giữ luật.
type kamalConfig struct {
	Service     string                 `yaml:"service"`
	PrimaryRole string                 `yaml:"primary_role"`
	HooksPath   string                 `yaml:"hooks_path"`
	Env         kamalEnv               `yaml:"env"`
	Proxy       map[string]any         `yaml:"proxy"`
	Servers     map[string]kamalServer `yaml:"servers"`
}

type kamalEnv struct {
	Clear  map[string]string `yaml:"clear"`
	Secret []string          `yaml:"secret"`
}

type kamalServer struct {
	Hosts       []string       `yaml:"hosts"`
	StopTimeout int            `yaml:"stop_timeout"`
	Options     map[string]any `yaml:"options"`
	Env         kamalEnv       `yaml:"env"`
	Proxy       any            `yaml:"proxy"`
}

// readKamal đọc cấu hình Kamal, thay mỗi <%= ENV.fetch("X") %> bằng X.
func readKamal(t *testing.T, name string) kamalConfig {
	t.Helper()
	b, err := os.ReadFile("../../docker/kamal/" + name)
	if err != nil {
		t.Fatal(err)
	}
	text := regexp.MustCompile(`<%= ENV\.fetch\("(\w+)"(, "[^"]*")?\) %>`).ReplaceAllString(string(b), "$1")
	if strings.Contains(text, "<%") {
		t.Fatalf("%s còn ERB lạ", name)
	}
	var c kamalConfig
	if err := yaml.Unmarshal([]byte(text), &c); err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return c
}

// Mặc định của Kamal 2.13.0 mà CRM phải đổi (bảng ở docs/plan/trien-khai-kamal.md).
func TestKamalConfig_ProxyRules(t *testing.T) {
	crm, console := readKamal(t, "crm.yml"), readKamal(t, "console.yml")
	checkProxyRun(t, "crm.yml", crm)
	checkProxyRun(t, "console.yml", console)
	if crm.PrimaryRole != "worker" {
		t.Errorf("primary_role = %q, mong worker (lên trước api)", crm.PrimaryRole)
	}
	if crm.Servers["worker"].Proxy != false {
		t.Error("worker không nhận yêu cầu từ ngoài: proxy phải là false")
	}
	for role, prefix := range map[string]string{"api": "/api", "ingest": "/hooks"} {
		p, _ := crm.Servers[role].Proxy.(map[string]any)
		if p["strip_path_prefix"] != false {
			t.Errorf("%s: strip_path_prefix = %v: kamal-proxy cắt %s, mọi yêu cầu 404", role, p["strip_path_prefix"], prefix)
		}
		if b, _ := p["buffering"].(map[string]any); b["requests"] != false || b["responses"] != false {
			t.Errorf("%s: buffering = %v: luồng /api/v1/stream không tới trình duyệt", role, b)
		}
		if ps, _ := p["path_prefixes"].([]any); !slices.Equal(ps, []any{prefix, "/health"}) {
			t.Errorf("%s: path_prefixes = %v", role, ps)
		}
	}
	// Màn hình không có dịch vụ migrate: dùng chung thư mục hook là mỗi lần lên màn hình lại sao lưu và migrate.
	if console.HooksPath == crm.HooksPath || console.HooksPath == "" {
		t.Errorf("hooks_path của màn hình = %q, phải khác của máy chủ %q", console.HooksPath, crm.HooksPath)
	}
}

func checkProxyRun(t *testing.T, name string, c kamalConfig) {
	t.Helper()
	if run, _ := c.Proxy["run"].(map[string]any); run["publish"] != false {
		t.Errorf("%s: proxy.run.publish = %v: kamal-proxy sẽ mở cổng 80, 443 ra máy", name, run["publish"])
	}
	// Nhật ký của kamal-proxy ghi cả query string; màn hình tìm khách theo SĐT bằng query (CLAUDE.md cấm SĐT vào log).
	run, _ := c.Proxy["run"].(map[string]any)
	if opts, _ := run["options"].(map[string]any); opts["log-driver"] != "none" || run["log_max_size"] != "" {
		t.Errorf("%s: kamal-proxy phải tắt nhật ký (options.log-driver none, log_max_size rỗng), đang là %v", name, run)
	}
	for role, s := range c.Servers {
		if s.StopTimeout != 30 {
			t.Errorf("%s/%s: stop_timeout = %d, mong 30 (mặc định 10 giây cắt ngang việc đang chạy)", name, role, s.StopTimeout)
		}
	}
}

// Container do Kamal chạy siết như compose.prod.yml: chỉ đọc, không quyền, trần bộ nhớ, đúng mạng.
func TestKamalConfig_Hardening(t *testing.T) {
	prod := prodProject(t)
	crm, console := readKamal(t, "crm.yml"), readKamal(t, "console.yml")
	roles := map[string]kamalServer{"web": console.Servers["web"]}
	for _, svc := range appServices {
		role := strings.TrimPrefix(svc, "crm-")
		s := crm.Servers[role]
		roles[role] = s
		want := bytesOf(t, svc, prod.Services[svc].MemLimit) >> 20
		if got := s.Options["memory"]; got != fmt.Sprintf("%dm", want) {
			t.Errorf("%s: memory = %v, compose đặt %dm", role, got, want)
		}
	}
	for role, s := range roles {
		if s.Options["read-only"] != true || s.Options["tmpfs"] != "/tmp" || s.Options["cap-drop"] != "ALL" ||
			s.Options["security-opt"] != "no-new-privileges:true" || s.Options["memory"] == nil {
			t.Errorf("%s chưa siết: %v", role, s.Options)
		}
	}
	for role, want := range map[string]any{
		"worker": []any{"crm_default", "crm_imaging"}, "api": "crm_default", "ingest": "crm_default", "web": nil,
	} {
		if got := roles[role].Options["network"]; !reflect.DeepEqual(got, want) {
			t.Errorf("%s: mạng thêm = %v, mong %v", role, got, want)
		}
	}
	if got := crm.Servers["ingest"].Options["volume"]; got != "crm_spool:/var/spool/crm" {
		t.Errorf("ingest: volume = %v, mất tệp webhook tạm khi đổi bản", got)
	}
}

// Biến quên ở một trong hai nơi chỉ lộ ra lúc chạy: tên biến của từng vai trò phải trùng compose, giá trị viết thẳng
// cũng phải trùng. So với compose kèm lớp chưa có kho ngoài, đúng cấu hình của máy thử.
func TestKamalConfig_EnvMatchesCompose(t *testing.T) {
	p := config(t, "-p", "crm", "-f", "docker/compose.prod.yml", "-f", "docker/compose.prod.no-filesync.yml", "--env-file", prodEnvExample)
	crm := readKamal(t, "crm.yml")
	b, err := os.ReadFile("../../docker/kamal/khoa.example")
	if err != nil {
		t.Fatal(err)
	}
	example := map[string]bool{}
	for _, m := range regexp.MustCompile(`(?m)^(\w+)=`).FindAllStringSubmatch(string(b), -1) {
		example[m[1]] = true
	}
	for _, svc := range appServices {
		role := strings.TrimPrefix(svc, "crm-")
		got := roleEnv(t, role, []kamalEnv{crm.Env, crm.Servers[role].Env}, p.Services[svc].Environment, example)
		for k := range p.Services[svc].Environment {
			if !got[k] {
				t.Errorf("%s thiếu %s (compose có)", role, k)
			}
			delete(got, k)
		}
		for k := range got {
			t.Errorf("%s thừa %s (compose không có)", role, k)
		}
	}
	// Tệp này nằm trong GitHub: không mang khóa của chủ bảng và của kho sao lưu, chỉ compose trên máy chủ cần chúng.
	for name := range example {
		if strings.Contains(name, "OWNER") || strings.HasPrefix(name, "WALG_") || name == "POSTGRES_PASSWORD" {
			t.Errorf("khoa.example có %s", name)
		}
	}
}

// roleEnv gom tên biến một vai trò nhận từ Kamal; giá trị viết thẳng phải trùng compose, khóa phải có trong khoa.example.
func roleEnv(t *testing.T, role string, envs []kamalEnv, compose map[string]*string, example map[string]bool) map[string]bool {
	t.Helper()
	got := map[string]bool{}
	for _, env := range envs {
		for k, v := range env.Clear {
			got[k] = true
			if c := compose[k]; c == nil || *c != v {
				t.Errorf("%s: %s=%q khác compose", role, k, v)
			}
		}
		for _, s := range env.Secret {
			name, source, ok := strings.Cut(s, ":")
			if !ok {
				source = name
			}
			got[name] = true
			if !example[source] {
				t.Errorf("%s: %s lấy từ %s, khoa.example không có tên này", role, name, source)
			}
		}
	}
	return got
}

// Repo công khai: địa chỉ máy chủ không vào Git.
func TestKamalConfig_NoHostInRepo(t *testing.T) {
	ip := regexp.MustCompile(`\b\d{1,3}(\.\d{1,3}){3}\b`)
	files := os.DirFS("../../docker/kamal")
	err := fs.WalkDir(files, ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || d.Name() == "Gemfile.lock" { // số phiên bản gói có dạng a.b.c.d
			return err
		}
		b, err := fs.ReadFile(files, path)
		if err != nil {
			return fmt.Errorf("đọc %s: %w", path, err)
		}
		if m := ip.Find(b); m != nil {
			t.Errorf("%s có địa chỉ IP %s", path, m)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

// fakeCommands dựng các lệnh giả ghi lời gọi vào một tệp; body là thân script của từng lệnh.
func fakeCommands(t *testing.T, body map[string]string) (dir string, calls func() string) {
	t.Helper()
	dir = t.TempDir()
	log := filepath.Join(dir, "goi.log")
	for name, b := range body {
		script := "#!/bin/sh\nprintf '%s %s\\n' " + name + " \"$*\" >>'" + log + "'\n" + b + "\n"
		if err := os.WriteFile(filepath.Join(dir, name), []byte(script), 0o700); err != nil { //nolint:gosec // lệnh giả phải chạy được
			t.Fatal(err)
		}
	}
	return dir, func() string {
		b, err := os.ReadFile(log)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			t.Fatal(err)
		}
		return string(b)
	}
}

// runScript chạy một script của repo với PATH có lệnh giả đứng trước; trả mã thoát và đầu ra gộp.
func runScript(t *testing.T, bin string, env []string, script string, args ...string) (code int, out string) {
	t.Helper()
	cmd := exec.CommandContext(t.Context(), script, args...)
	cmd.Dir = "../.."
	cmd.Env = append([]string{"PATH=" + bin + ":/usr/bin:/bin", "HOME=" + t.TempDir()}, env...)
	b, err := cmd.CombinedOutput()
	var ee *exec.ExitError
	if err != nil && !errors.As(err, &ee) {
		t.Fatalf("%s: %v", script, err)
	}
	return cmd.ProcessState.ExitCode(), string(b)
}

// Kamal chạy pre-deploy cả khi lùi bản. `crm migrate` của bản cũ thấy database có migration nó không biết thì từ chối,
// nên lùi bản phải bỏ qua bước này. Lên bản thì sao lưu, migrate; lỗi thì dừng khi bản cũ còn phục vụ.
func TestKamalHook_SkipsRollback(t *testing.T) {
	sha := strings.Repeat("a", 40)
	for name, c := range map[string]struct {
		command, ssh string
		code, calls  int
	}{
		"lùi bản": {"rollback", "exit 0", 0, 0},
		"lên bản": {"deploy", "exit 0", 0, 1},
		"ssh lỗi": {"deploy", "exit 7", 7, 1},
	} {
		t.Run(name, func(t *testing.T) {
			bin, calls := fakeCommands(t, map[string]string{"ssh": "cat >/dev/null\n" + c.ssh})
			code, out := runScript(t, bin, []string{
				"KAMAL_COMMAND=" + c.command, "KAMAL_HOSTS=may-chu.invalid", "KAMAL_VERSION=" + sha, "CRM_SSH_USER=crm",
			}, "docker/kamal/hooks/pre-deploy")
			if code != c.code {
				t.Errorf("thoát %d, mong %d\n%s", code, c.code, out)
			}
			if got := strings.Count(calls(), "ssh "); got != c.calls {
				t.Errorf("gọi ssh %d lần, mong %d", got, c.calls)
			}
		})
	}
}

func kamalScriptEnv() []string {
	return []string{
		"CRM_HOST=may-chu.invalid", "CRM_DOMAIN=crm.invalid", "HOOKS_DOMAIN=hooks.invalid", "FILES_ORIGIN=https://files.invalid",
		"CRM_KAMAL_SECRETS=/khong-co", "KAMAL_REGISTRY_PASSWORD=x",
	}
}

func TestLenBan_MissingImage(t *testing.T) {
	bin, calls := fakeCommands(t, map[string]string{"docker": "exit 1", "kamal": "exit 0"})
	sha := strings.Repeat("b", 40)
	if code, out := runScript(t, bin, kamalScriptEnv(), "scripts/ops/len-ban.sh", sha); code == 0 {
		t.Errorf("image chưa có mà vẫn thoát 0: %s", out)
	}
	if code, _ := runScript(t, bin, kamalScriptEnv(), "scripts/ops/len-ban.sh", "abc123"); code == 0 {
		t.Error("mã commit ngắn mà vẫn nhận")
	}
	if strings.Contains(calls(), "kamal ") {
		t.Errorf("đã gọi kamal: %s", calls())
	}
}

func TestLenBan_ServerThenConsole(t *testing.T) {
	bin, calls := fakeCommands(t, map[string]string{"docker": "exit 0", "kamal": "exit 0"})
	sha := strings.Repeat("c", 40)
	if code, out := runScript(t, bin, kamalScriptEnv(), "scripts/ops/len-ban.sh", sha); code != 0 {
		t.Fatalf("thoát %d: %s", code, out)
	}
	server := strings.Index(calls(), "kamal deploy -P --version="+sha+" -c docker/kamal/crm.yml")
	console := strings.Index(calls(), "kamal deploy -P --version="+sha+" -c docker/kamal/console.yml")
	if server < 0 || console < server {
		t.Errorf("thứ tự sai, mong máy chủ trước màn hình:\n%s", calls())
	}
}

// Không còn container của bản muốn lùi thì `kamal rollback` chỉ in một dòng rồi thoát 0: script phải tự kiểm bản đang
// chạy, không thì người vận hành tưởng đã lùi.
func TestLuiBan_UnavailableVersion(t *testing.T) {
	sha := strings.Repeat("d", 40)
	for running, want := range map[string]bool{sha: true, strings.Repeat("e", 40): false} {
		bin, _ := fakeCommands(t, map[string]string{"kamal": `case "$1" in app) echo ` + running + ` ;; esac`})
		code, out := runScript(t, bin, kamalScriptEnv(), "scripts/ops/lui-ban.sh", sha)
		if (code == 0) != want {
			t.Errorf("đang chạy %.7s, lùi về %.7s: thoát %d\n%s", running, sha, code, out)
		}
	}
}

// Kamal dọn container theo nhãn service, gộp cả ba vai trò: giữ 3 bản thì phải giữ 9 container.
func TestKamalConfig_KeepsThreeVersions(t *testing.T) {
	for name, want := range map[string]string{"crm": "9", "console": "3"} {
		b, err := os.ReadFile("../../docker/kamal/" + name + ".yml")
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(b), "\nretain_containers: "+want+"\n") {
			t.Errorf("%s.yml: retain_containers phải là %s", name, want)
		}
	}
}
