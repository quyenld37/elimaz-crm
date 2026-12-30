package invoice

import (
	"errors"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/platform/logging"
)

// Kiểm đầu vào của pháp nhân, không cần database: mã số thuế 10 hoặc 13 chữ số, ký hiệu viết liền 6 đến 8 ký tự chữ hoa
// và số, ô bắt buộc không rỗng, không quá dài.
func TestEntityInput_Validate(t *testing.T) {
	t.Parallel()
	ok := EntityInput{
		Name: "Hộ kinh doanh ELIMAZ", TaxCode: "8123456789", Address: "12 Hàng Bài, Hà Nội", Provider: "fake",
		Username: "elimaz-thu", Password: "mat-khau", Series: "2C26MAA",
	}
	long := func(n int) string { return strings.Repeat("ờ", n) }
	cases := []struct {
		name  string
		edit  func(*EntityInput)
		want  error  // nil: hợp lệ
		field string // khác rỗng: *SettingOutOfRangeError của ô này
	}{
		{"đủ", func(*EntityInput) {}, nil, ""},
		{"mã số thuế 13 chữ số", func(in *EntityInput) { in.TaxCode = "8123456789001" }, nil, ""},
		{"mã số thuế 9 chữ số", func(in *EntityInput) { in.TaxCode = "812345678" }, ErrTaxCodeInvalid, ""},
		{"mã số thuế 11 chữ số", func(in *EntityInput) { in.TaxCode = "81234567890" }, ErrTaxCodeInvalid, ""},
		{"mã số thuế có gạch", func(in *EntityInput) { in.TaxCode = "8123456789-001" }, ErrTaxCodeInvalid, ""},
		{"mã số thuế có chữ", func(in *EntityInput) { in.TaxCode = "81234567AB" }, ErrTaxCodeInvalid, ""},
		{"mã số thuế rỗng", func(in *EntityInput) { in.TaxCode = "" }, ErrTaxCodeInvalid, ""},
		{"ký hiệu 6 ký tự", func(in *EntityInput) { in.Series = "1C26TA" }, nil, ""},
		{"ký hiệu 8 ký tự", func(in *EntityInput) { in.Series = "2C26MAAB" }, nil, ""},
		{"ký hiệu 5 ký tự", func(in *EntityInput) { in.Series = "2C26M" }, ErrSeriesInvalid, ""},
		{"ký hiệu 9 ký tự", func(in *EntityInput) { in.Series = "2C26MAABC" }, ErrSeriesInvalid, ""},
		{"ký hiệu chữ thường", func(in *EntityInput) { in.Series = "2c26maa" }, ErrSeriesInvalid, ""},
		{"ký hiệu có dấu cách", func(in *EntityInput) { in.Series = "2C26 MAA" }, ErrSeriesInvalid, ""},
		{"ký hiệu có gạch", func(in *EntityInput) { in.Series = "2C26-MAA" }, ErrSeriesInvalid, ""},
		{"tên rỗng", func(in *EntityInput) { in.Name = "" }, ErrSettingOutOfRange, "name"},
		{"tên 200 chữ", func(in *EntityInput) { in.Name = long(200) }, nil, ""},
		{"tên 201 chữ", func(in *EntityInput) { in.Name = long(201) }, ErrSettingOutOfRange, "name"},
		{"địa chỉ rỗng", func(in *EntityInput) { in.Address = "" }, ErrSettingOutOfRange, "address"},
		{"địa chỉ 501 chữ", func(in *EntityInput) { in.Address = long(501) }, ErrSettingOutOfRange, "address"},
		{"địa điểm rỗng", func(in *EntityInput) { in.Place = "" }, nil, ""},
		{"địa điểm 201 chữ", func(in *EntityInput) { in.Place = long(201) }, ErrSettingOutOfRange, "place"},
		{"tên đăng nhập rỗng", func(in *EntityInput) { in.Username = "" }, ErrSettingOutOfRange, "username"},
		{"mật khẩu rỗng (giữ mật khẩu cũ)", func(in *EntityInput) { in.Password = "" }, nil, ""},
		{"mật khẩu 201 chữ", func(in *EntityInput) { in.Password = logging.Secret(long(201)) }, ErrSettingOutOfRange, "password"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			in := ok
			c.edit(&in)
			err := in.validate()
			if !errors.Is(err, c.want) || (c.want == nil && err != nil) {
				t.Fatalf("validate = %v, muốn %v", err, c.want)
			}
			if out, isField := errors.AsType[*SettingOutOfRangeError](err); (c.field != "") != isField || (isField && out.Field != c.field) {
				t.Fatalf("ô báo lỗi = %v, muốn %q", err, c.field)
			}
		})
	}
	// Khoảng trắng hai đầu bị cắt trước khi kiểm; mật khẩu giữ nguyên.
	in := ok
	in.TaxCode, in.Series, in.Name, in.Password = " 8123456789 ", "\t2C26MAA\n", "  Hộ A ", " có cách "
	got := in.normalized()
	if got.TaxCode != "8123456789" || got.Series != "2C26MAA" || got.Name != "Hộ A" || got.Password != " có cách " || got.validate() != nil {
		t.Errorf("normalized: %+v", got)
	}
}

// RejectedError khớp ErrRejected; chỉ mã auth_failed khớp thêm ErrAuthFailed. Chuỗi lỗi không mang câu của hãng.
func TestRejectedError_Is(t *testing.T) {
	t.Parallel()
	auth := error(&RejectedError{Code: CodeAuthFailed, Text: "Sai mật khẩu của elimaz-thu"})
	other := error(&RejectedError{Code: "bad_series", Text: "Ký hiệu chưa đăng ký"})
	if !errors.Is(auth, ErrRejected) || !errors.Is(auth, ErrAuthFailed) || errors.Is(auth, ErrNotSent) {
		t.Errorf("auth_failed khớp sai")
	}
	if !errors.Is(other, ErrRejected) || errors.Is(other, ErrAuthFailed) {
		t.Errorf("từ chối khác khớp sai")
	}
	if strings.Contains(auth.Error(), "elimaz-thu") || !strings.Contains(other.Error(), "bad_series") {
		t.Errorf("chuỗi lỗi: %q, %q", auth, other)
	}
}

type stubProvider struct{ Provider }

// Registry: giữ thứ tự nối, tra theo khóa; trùng khóa, khóa rỗng, thiếu bản hiện thực → lỗi; Registry nil là bộ rỗng.
func TestRegistry(t *testing.T) {
	t.Parallel()
	a := Named{ProviderInfo: ProviderInfo{Key: "fake", Name: "Hãng thử"}, Provider: stubProvider{}}
	b := Named{ProviderInfo: ProviderInfo{Key: "vnpt", Name: "VNPT"}, Provider: stubProvider{}}
	reg, err := NewRegistry(a, b)
	if err != nil {
		t.Fatal(err)
	}
	if list := reg.List(); len(list) != 2 || list[0] != a.ProviderInfo || list[1] != b.ProviderInfo {
		t.Errorf("List = %+v", list)
	}
	if _, ok := reg.Get("vnpt"); !ok {
		t.Error("Get(vnpt) phải có")
	}
	if _, ok := reg.Get("misa"); ok {
		t.Error("Get(misa) không được có")
	}
	for name, ps := range map[string][]Named{
		"trùng khóa": {a, a}, "khóa rỗng": {{Provider: stubProvider{}}}, "thiếu bản hiện thực": {{ProviderInfo: a.ProviderInfo}},
	} {
		if _, err := NewRegistry(ps...); !errors.Is(err, ErrDuplicateProvider) {
			t.Errorf("%s: %v", name, err)
		}
	}
	var none *Registry
	if _, ok := none.Get("fake"); ok || none.List() == nil || len(none.List()) != 0 {
		t.Error("Registry nil phải là bộ rỗng")
	}
}
