package deploy_test

import (
	"slices"
	"strings"
	"testing"
)

// varOf trả giá trị biến name của dịch vụ; thiếu biến thì test đỏ.
func varOf(t *testing.T, p project, svc, name string) string {
	t.Helper()
	v := p.Services[svc].Environment[name]
	if v == nil {
		t.Errorf("%s thiếu %s", svc, name)
		return ""
	}
	return *v
}

// Hai tiến trình Valkey của bản chạy thật (ADR-39): ghim digest, có trần bộ nhớ, có kiểm sức khỏe, bộ đếm ghi đĩa; api
// được nối tới cả hai. Mật khẩu không nằm trong lệnh kiểm sức khỏe (hiện ở `docker inspect` và `ps`).
func TestProdCompose_Valkey(t *testing.T) {
	p := prodProject(t)
	for _, name := range []string{"valkey-cache", "valkey-gate"} {
		s, ok := p.Services[name]
		if !ok {
			t.Errorf("compose production thiếu %s", name)
			continue
		}
		if !strings.Contains(s.Image, "@sha256:") {
			t.Errorf("%s: image %q chưa ghim digest", name, s.Image)
		}
		bytesOf(t, name, s.MemLimit)
		if s.Healthcheck == nil || len(s.Healthcheck.Test) == 0 {
			t.Errorf("%s thiếu healthcheck", name)
			continue
		}
		if pw := varOf(t, p, name, "VALKEY_ADMIN_PASSWORD"); strings.Contains(strings.Join(s.Healthcheck.Test, " "), pw) {
			t.Errorf("%s: healthcheck viết thẳng mật khẩu", name)
		}
	}
	if !slices.ContainsFunc(p.Services["valkey-gate"].Volumes, func(v volume) bool { return v.Type == "volume" && v.Target == "/data" }) {
		t.Error("valkey-gate phải gắn volume ở /data")
	}
	for _, name := range []string{"VALKEY_CACHE_URL", "VALKEY_GATE_URL", "CACHE_KEY_SECRET"} {
		if varOf(t, p, "crm-api", name) == "" {
			t.Errorf("crm-api: %s rỗng", name)
		}
	}
}

// Bucket của kho chính dựng bằng cùng bootstrap.sh với máy dev, chạy tay một lần (profile khoi-tao-kho).
func TestProdCompose_BucketBootstrap(t *testing.T) {
	p := config(t, "-p", "crm-deploy-test", "-f", "docker/compose.prod.yml", "--env-file", "docker/compose.prod.env.example",
		"--profile", "khoi-tao-kho")
	s, ok := p.Services["s3-bootstrap"]
	if !ok {
		t.Fatal("compose production thiếu s3-bootstrap")
	}
	cmd := strings.Join(slices.Concat(s.Entrypoint, s.Command), " ")
	if !strings.Contains(cmd, "bootstrap.sh main http://seaweedfs:8333") || strings.Contains(cmd, "offsite") {
		t.Errorf("s3-bootstrap chạy %q, mong chỉ bootstrap.sh main tới seaweedfs", cmd)
	}
	varOf(t, p, "s3-bootstrap", "S3_BUCKET_PREFIX")
	if got, want := varOf(t, p, "s3-bootstrap", "CONSOLE_ORIGINS"), varOf(t, p, "crm-api", "CONSOLE_ORIGINS"); got != want {
		t.Errorf("s3-bootstrap CONSOLE_ORIGINS = %q, api = %q: trình duyệt không tải ảnh lên được", got, want)
	}
	if got := varOf(t, p, "s3-bootstrap", "WEED_MASTER"); got != "seaweedfs:9333" {
		t.Errorf("WEED_MASTER = %q", got)
	}
}

// api ký đường dẫn để trình duyệt PUT thẳng vào kho, nên endpoint của nó phải là địa chỉ công khai; worker ở trong mạng.
func TestProdCompose_APIPublicS3Endpoint(t *testing.T) {
	p := prodProject(t)
	if got := varOf(t, p, "crm-api", "S3_ENDPOINT"); !strings.HasPrefix(got, "https://") {
		t.Errorf("S3_ENDPOINT của crm-api = %q, mong địa chỉ công khai https", got)
	}
	if got := varOf(t, p, "crm-worker", "S3_ENDPOINT"); got != "http://seaweedfs:8333" {
		t.Errorf("S3_ENDPOINT của crm-worker = %q", got)
	}
}

// Thiếu FIELD_ENC_KEYS thì khóa của hãng và của tài khoản nhận tiền không mở được, mà tiến trình vẫn lên.
func TestProdCompose_FieldKeys(t *testing.T) {
	p := prodProject(t)
	for _, name := range appServices {
		if varOf(t, p, name, "FIELD_ENC_KEYS") == "" {
			t.Errorf("%s: FIELD_ENC_KEYS rỗng", name)
		}
	}
}
