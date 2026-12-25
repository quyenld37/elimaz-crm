package fulfillment_test

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

// Mã số thuế (CD-1): rỗng, 10 số, 13 số (có hay không gạch trước ba số cuối); dạng khác bị từ chối, ở cả ô của hộ
// kinh doanh.
func TestShopProfile_TaxCode(t *testing.T) {
	t.Parallel()
	for code, ok := range map[string]bool{
		"": true, "0123456789": true, "0123456789-001": true, "0123456789001": true,
		"012345678": false, "01234567890": false, "0123456789-01": false, "012345678a": false, "0123456789 001": false,
		"-0123456789": false,
	} {
		p := fulfillment.ShopProfile{Name: "Shop thử", Business: fulfillment.BusinessProfile{TaxCode: code}}
		err := p.Validate()
		if ok && err != nil {
			t.Errorf("%q phải nhận: %v", code, err)
		}
		if !ok {
			assertShopField(t, code, err, "business.taxCode")
		}
	}
}

// Tên shop bắt buộc, tối đa 100 ký tự (đếm ký tự, không đếm byte); địa chỉ tối đa 300.
func TestShopProfile_Validate(t *testing.T) {
	t.Parallel()
	valid := func() fulfillment.ShopProfile { return fulfillment.ShopProfile{Name: "Shop thử"} }
	for _, c := range []struct {
		name, field string
		edit        func(*fulfillment.ShopProfile)
	}{
		{"tên rỗng", "name", func(p *fulfillment.ShopProfile) { p.Name = "" }},
		{"tên toàn khoảng trắng", "name", func(p *fulfillment.ShopProfile) { p.Name = "  " }},
		{"tên 101", "name", func(p *fulfillment.ShopProfile) { p.Name = strings.Repeat("ộ", 101) }},
		{"địa chỉ 301", "address", func(p *fulfillment.ShopProfile) { p.Address = "a" + logAddr(300) }},
		{"tên hộ 101", "business.name", func(p *fulfillment.ShopProfile) { p.Business.Name = strings.Repeat("a", 101) }},
		{"địa chỉ hộ 301", "business.address", func(p *fulfillment.ShopProfile) { p.Business.Address = strings.Repeat("a", 301) }},
		{"địa điểm 301", "business.place", func(p *fulfillment.ShopProfile) { p.Business.Place = strings.Repeat("a", 301) }},
	} {
		p := valid()
		c.edit(&p)
		assertShopField(t, c.name, p.Validate(), c.field)
	}
	p := valid()
	p.Name, p.Address = strings.Repeat("ộ", 100), logAddr(300)
	if err := p.Validate(); err != nil {
		t.Errorf("đúng trần phải nhận: %v", err)
	}
}

// Chưa nhập: mọi ô là chuỗi rỗng (JSON không có null), version 0.
func TestShopProfile_Missing(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	got, version := loadShop(t, s, s.Tenant(t, "A"))
	b, err := json.Marshal(got)
	if err != nil {
		t.Fatal(err)
	}
	const want = `{"name":"","phone":"","address":"","business":{"name":"","address":"","taxCode":"","place":""}}`
	if version != 0 || string(b) != want {
		t.Errorf("chưa nhập: version %d, %s", version, b)
	}
}

func TestShopProfile_RoundTrip(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	want := fulfillment.ShopProfile{
		Name: "Shop thử", Phone: "+84900000000", Address: "Số 1 đường Thử",
		Business: fulfillment.BusinessProfile{Name: "Hộ thử", Address: "Số 2 đường Thử", TaxCode: "0123456789-001", Place: "Kho thử"},
	}
	if err := putShop(t, s, a, 0, want); err != nil {
		t.Fatal(err)
	}
	if got, v := loadShop(t, s, a); v != 1 || got != want {
		t.Errorf("sau khi ghi: version %d, %#v", v, got)
	}
}

// Người lưu sau với version cũ không đè được người trước; bản sai luật không ghi gì.
func TestShopProfile_Conflict(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	if err := putShop(t, s, a, 0, fulfillment.ShopProfile{Name: "Một"}); err != nil {
		t.Fatal(err)
	}
	for _, version := range []int64{0, 2} {
		if err := putShop(t, s, a, version, fulfillment.ShopProfile{Name: "Đè"}); !errors.Is(err, fulfillment.ErrVersionConflict) {
			t.Errorf("version %d: %v", version, err)
		}
	}
	if err := putShop(t, s, a, 1, fulfillment.ShopProfile{}); !errors.Is(err, fulfillment.ErrSettingOutOfRange) {
		t.Errorf("thiếu tên: %v", err)
	}
	if got, v := loadShop(t, s, a); v != 1 || got.Name != "Một" {
		t.Errorf("bị đè: version %d, %q", v, got.Name)
	}
}

func TestShopProfile_OtherTenant(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a, b := s.Tenant(t, "A"), s.Tenant(t, "B")
	if err := putShop(t, s, a, 0, fulfillment.ShopProfile{Name: "Shop A"}); err != nil {
		t.Fatal(err)
	}
	if got, v := loadShop(t, s, b); v != 0 || got.Name != "" {
		t.Errorf("tenant B đọc được của A: version %d, %q", v, got.Name)
	}
}

func assertShopField(t *testing.T, name string, err error, field string) {
	t.Helper()
	var out *fulfillment.SettingOutOfRangeError
	if !errors.As(err, &out) || out.Field != field || !errors.Is(err, fulfillment.ErrSettingOutOfRange) {
		t.Errorf("%q: mong lỗi ở ô %s, có %v", name, field, err)
	}
}

func logAddr(n int) logging.Address { return logging.Address(strings.Repeat("ộ", n)) }

func loadShop(t *testing.T, s *testkit.Staff, tenant uuid.UUID) (p fulfillment.ShopProfile, version int64) {
	t.Helper()
	if err := tenancy.WithTenant(t.Context(), s.App, tenant, func(tx pgx.Tx) (err error) {
		p, version, err = fulfillment.GetShopProfile(t.Context(), tx)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	return p, version
}

func putShop(t *testing.T, s *testkit.Staff, tenant uuid.UUID, version int64, p fulfillment.ShopProfile) error {
	t.Helper()
	return s.TryExec(t.Context(), tenant, func(tx pgx.Tx) error { //nolint:wrapcheck // test
		return fulfillment.PutShopProfile(t.Context(), tx, fulfillment.Actor{TenantID: tenant}, version, p)
	})
}
