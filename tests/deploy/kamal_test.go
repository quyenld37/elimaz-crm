package deploy_test

import (
	"slices"
	"testing"
)

const prodEnvExample = "docker/compose.prod.env.example"

// Khi chạy bằng Kamal, compose giữ hạ tầng còn ba vai trò là của Kamal: bật nhầm ở cả hai nơi là hai worker chạy cùng
// lúc. Mạng default tên cố định "kamal" vì Kamal luôn đặt container ứng dụng vào mạng tên đó.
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
	if d := p.Networks["default"]; d.Name != "kamal" || !d.External {
		t.Errorf("mạng default = %+v, mong kamal có sẵn bên ngoài", d)
	}
	if _, ok := p.Services["cloudflared"].Networks["default"]; !ok {
		t.Error("cloudflared không ở mạng default: không tới được kamal-proxy")
	}
	if n := p.Services["imager"].Networks; len(n) != 1 || !p.Networks["imaging"].Internal {
		t.Errorf("imager ở mạng %v, mong chỉ imaging (internal)", n)
	}
	if _, ok := p.Services["imager"].Networks["imaging"]; !ok {
		t.Error("imager không ở mạng imaging")
	}
	// Tên thật mà docker/kamal/crm.yml dùng.
	if got := p.Networks["imaging"].Name; got != "crm_imaging" {
		t.Errorf("mạng imaging tên %q, mong crm_imaging", got)
	}
	if _, ok := config(t, append(files, "--profile", "migrate")...).Services["crm-migrate"]; !ok {
		t.Error("bật profile migrate mà không có crm-migrate")
	}
}
