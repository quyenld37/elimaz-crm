package httpapi

import (
	"reflect"
	"slices"
	"testing"

	"elimaz.com.vn/crm/internal/httpapi/gen"
)

// Địa chỉ của hợp đồng dịch sang module không rơi trường nào: thêm trường vào hợp đồng mà quên hàm dịch thì đỏ.
func TestAddressIn_KeepsEveryField(t *testing.T) {
	t.Parallel()
	checkCopied(t, shipAddressOf)
	checkCopied(t, shipAddressIn)
	checkCopied(t, addressIn)
	checkCopied(t, addressPatchIn)
}

// checkCopied điền tên trường vào mọi trường của In, dịch bằng translate, rồi so trường cùng tên của kết quả.
func checkCopied[In, Out any](t *testing.T, translate func(In) Out) {
	t.Helper()
	var in In
	v := reflect.ValueOf(&in).Elem()
	for i := range v.NumField() {
		f := v.Field(i)
		if f.Kind() == reflect.Struct { // kiểu Opt… của ogen
			f.FieldByName("Set").SetBool(true)
			f = f.FieldByName("Value")
		}
		f.SetString(v.Type().Field(i).Name)
	}
	out := reflect.Indirect(reflect.ValueOf(translate(in)))
	for _, name := range fieldNames(v.Type()) {
		if f := out.FieldByName(name); !f.IsValid() || f.String() != name {
			t.Errorf("%s → %s: rơi trường %s", v.Type(), out.Type(), name)
		}
	}
}

func fieldNames(typ reflect.Type) []string {
	var names []string
	for i := range typ.NumField() {
		names = append(names, typ.Field(i).Name)
	}
	slices.Sort(names)
	return names
}

// Địa chỉ có SĐT bỏ trống được (PQ-6) phải đủ trường như địa chỉ gốc trong hợp đồng.
func TestAddressPatch_SameFieldsAsInput(t *testing.T) {
	t.Parallel()
	for _, c := range [][2]reflect.Type{
		{reflect.TypeFor[gen.ShipAddressInput](), reflect.TypeFor[gen.ShipAddress]()},
		{reflect.TypeFor[gen.AddressPatch](), reflect.TypeFor[gen.AddressInput]()},
	} {
		if a, b := fieldNames(c[0]), fieldNames(c[1]); !slices.Equal(a, b) {
			t.Errorf("%s có %v, %s có %v", c[0], a, c[1], b)
		}
	}
}
