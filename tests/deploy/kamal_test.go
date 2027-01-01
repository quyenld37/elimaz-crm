package deploy_test

import (
	"slices"
	"testing"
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
