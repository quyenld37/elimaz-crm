package carrier_test

import (
	"errors"
	"slices"
	"testing"

	"elimaz.com.vn/crm/internal/adapters/carrier"
	"elimaz.com.vn/crm/internal/adapters/carrier/fake"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/config"
)

func keys(as []fulfillment.CarrierAdapter) []string {
	out := make([]string, 0, len(as))
	for _, a := range as {
		out = append(out, a.Key())
	}
	slices.Sort(out)
	return out
}

// All: luôn có self (giao tay), vtp, best, spx; hãng giả chỉ khi khác production và có FAKECARRIER_URL (như M1);
// danh sách dựng được Registry (không trùng khóa).
func TestAll(t *testing.T) {
	cases := []struct {
		name string
		cfg  config.Config
		want []string
	}{
		{"dev không URL", config.Config{Env: "dev"}, []string{"best", "self", "spx", "vtp"}},
		{"dev có URL", config.Config{Env: "dev", FakeCarrierURL: "http://127.0.0.1:4194"}, []string{"best", "fake", "self", "spx", "vtp"}},
		{"production có URL", config.Config{Env: "production", FakeCarrierURL: "http://127.0.0.1:4194"}, []string{"best", "self", "spx", "vtp"}},
	}
	for _, c := range cases {
		as := carrier.All(c.cfg)
		if got := keys(as); !slices.Equal(got, c.want) {
			t.Errorf("%s: khóa = %v, muốn %v", c.name, got, c.want)
		}
		if _, err := fulfillment.NewRegistry(as...); err != nil {
			t.Errorf("%s: NewRegistry: %v", c.name, err)
		}
	}
}

// spxCfg là cấu hình có đủ khóa ứng dụng SPX (Task 129).
func spxCfg(env string) config.Config {
	return config.Config{Env: env, SPX: config.SPXConfig{AppID: 100123, AppSecret: "bi-mat", BaseURL: "https://test-stable.spx.vn"}}
}

// capsOf trả khả năng của adapter khóa key trong as (false khi không có).
func capsOf(as []fulfillment.CarrierAdapter, key string) (fulfillment.Capabilities, bool) {
	for _, a := range as {
		if a.Key() == key {
			return a.Capabilities(), true
		}
	}
	return fulfillment.Capabilities{}, false
}

// SPX (QĐ-129-1, QĐ-129-3): không cấu hình → All có khung spx (mọi khả năng false), Adapters rỗng (không hãng giả);
// cấu hình đủ → All và Adapters dùng adapter thật (báo phí, tạo vận đơn); production không hãng giả → Adapters chỉ
// có spx (không mở mode api cho khung vtp, best); hãng giả bật → Adapters = All.
func TestSPXWiring(t *testing.T) {
	if c, ok := capsOf(carrier.All(config.Config{Env: "production"}), "spx"); !ok || c != (fulfillment.Capabilities{}) {
		t.Fatalf("chưa cấu hình: spx %v %+v", ok, c)
	}
	if carrier.SPXOn(config.Config{Env: "production"}) || len(carrier.Adapters(config.Config{Env: "production"})) != 0 {
		t.Fatal("chưa cấu hình mà SPXOn hay Adapters khác rỗng")
	}
	cfg := spxCfg("production")
	if !carrier.SPXOn(cfg) {
		t.Fatal("cấu hình đủ mà SPXOn false")
	}
	if c, ok := capsOf(carrier.All(cfg), "spx"); !ok || !c.Create || !c.Quote {
		t.Fatalf("All khi cấu hình: spx %v %+v", ok, c)
	}
	if got := keys(carrier.Adapters(cfg)); !slices.Equal(got, []string{"spx"}) {
		t.Fatalf("Adapters production + SPX = %v, muốn [spx]", got)
	}
	dev := spxCfg("dev")
	dev.FakeCarrierURL = "http://127.0.0.1:4194"
	as := carrier.Adapters(dev)
	if got := keys(as); !slices.Equal(got, []string{"best", "fake", "self", "spx", "vtp"}) {
		t.Fatalf("Adapters dev + hãng giả + SPX = %v", got)
	}
	if c, _ := capsOf(as, "spx"); !c.Create {
		t.Fatal("dev + hãng giả: spx phải là adapter thật")
	}
	if _, err := fulfillment.NewRegistry(as...); err != nil {
		t.Fatal(err)
	}
	if got := keys(carrier.Adapters(config.Config{Env: "dev", FakeCarrierURL: "http://127.0.0.1:4194"})); len(got) != 5 {
		t.Fatalf("hãng giả không SPX = %v", got)
	}
}

// Hai adapter hãng giả cùng khóa → lỗi trùng khóa.
func TestRegistryDuplicateFake(t *testing.T) {
	_, err := fulfillment.NewRegistry(fake.NewClient("http://x", "s", nil), fake.NewClient("http://y", "s", nil))
	if !errors.Is(err, fulfillment.ErrDuplicateCarrier) {
		t.Fatalf("trùng khóa fake: %v", err)
	}
	if _, err := fulfillment.NewRegistry(fake.NewClient("http://x", "s", nil), fake.NewClientWithKey("fake_b", "http://y", "s", nil)); err != nil {
		t.Fatalf("fake và fake_b: %v", err)
	}
}

// ManualKeys là danh mục hãng tạo được tài khoản nhập mã tay dù chưa nối API (Task 448): đúng tập khóa khung của All
// khi không có hãng giả (self, vtp, best, spx), không bao giờ có hãng giả; bản trả về là bản sao (bên gọi sửa không ảnh
// hưởng lần gọi sau).
func TestManualKeys(t *testing.T) {
	got := carrier.ManualKeys()
	slices.Sort(got)
	if want := keys(carrier.All(config.Config{Env: "production"})); !slices.Equal(got, want) {
		t.Fatalf("ManualKeys = %v, muốn đúng khóa khung của All = %v", got, want)
	}
	if slices.Contains(got, fake.CarrierKey) {
		t.Fatalf("ManualKeys có hãng giả: %v", got)
	}
	got[0] = "sửa"
	if slices.Contains(carrier.ManualKeys(), "sửa") {
		t.Fatal("ManualKeys trả chung một mảng giữa các lần gọi")
	}
}
