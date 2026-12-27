package customer_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/testkit"
)

// Danh mục thật do migration nạp: đủ 63 tỉnh, 696 quận huyện, 10.035 xã cũ và 5 huyện đảo không có xã; xã nào cũng có xã
// mới, xã hiện hành nào cũng có xã cũ.
func TestOldAdminUnitsData(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	for level, want := range map[string]int{"province": 63, "district": 696, "ward": 10040} {
		if n := s.Count(t, "SELECT count(*) FROM customer.old_admin_units WHERE level = $1", level); n != want {
			t.Errorf("%s = %d, muốn %d", level, n, want)
		}
	}
	for what, sql := range map[string]string{
		"xã cũ thiếu xã mới": `SELECT count(*) FROM customer.old_admin_units o WHERE o.level = 'ward'
			AND NOT EXISTS (SELECT 1 FROM customer.admin_unit_successors s WHERE s.old_code = o.code)`,
		"xã mới thiếu xã cũ": `SELECT count(*) FROM customer.admin_units w WHERE w.level = 'ward' AND w.retired_on IS NULL
			AND NOT EXISTS (SELECT 1 FROM customer.admin_unit_successors s WHERE s.new_code = w.code)`,
		"xã cũ trỏ tới tỉnh": `SELECT count(*) FROM customer.admin_unit_successors s JOIN customer.admin_units w ON w.code = s.new_code
			WHERE w.level <> 'ward'`,
	} {
		if n := s.Count(t, sql); n != 0 {
			t.Errorf("%s: %d", what, n)
		}
	}
}

// Chọn lần lượt tỉnh, quận, xã cũ: xã nhập trọn có một xã mới, xã bị tách có đủ các xã mới, xã mới ngừng dùng thì không
// đưa ra để chọn.
func TestListOldUnits(t *testing.T) {
	t.Parallel()
	s, inTx := adminEnv(t)
	list := func(parent string) map[string]customer.OldUnit {
		out := map[string]customer.OldUnit{}
		inTx(func(tx pgx.Tx) error {
			units, err := customer.ListOldUnits(t.Context(), tx, parent)
			for _, u := range units {
				out[u.Code] = u
			}
			return err //nolint:wrapcheck // test
		})
		return out
	}
	if p := list(""); len(p) != 63 || p["01"].Name != "Thành phố Hà Nội" || p["77"].Name != "Tỉnh Bà Rịa - Vũng Tàu" {
		t.Errorf("tỉnh cũ: %d %v", len(p), p["77"])
	}
	if d := list("01")["005"]; d.Name != "Quận Cầu Giấy" || len(d.Successors) != 0 {
		t.Errorf("quận cũ: %+v", d)
	}
	if n := len(list("khong-co")); n != 0 {
		t.Errorf("mã lạ ra %d dòng", n)
	}
	wards := list("005")
	if w := wards["00160"]; w.Name != "Phường Nghĩa Tân" || len(w.Successors) != 1 || w.Successors[0].Ward.Name != "Phường Nghĩa Đô" ||
		w.Successors[0].Province.Code != "01" {
		t.Errorf("xã nhập trọn: %+v", w)
	}
	if w := wards["00166"]; len(w.Successors) != 2 || w.Successors[0].Ward.Code != "00160" || w.Successors[1].Ward.Code != "00166" {
		t.Errorf("xã bị tách: %+v", w)
	}
	if _, err := s.Owner.Pool.Exec(t.Context(), "UPDATE customer.admin_units SET retired_on = DATE '2027-01-01' WHERE code = '00160'"); err != nil {
		t.Fatal(err)
	}
	if w := list("005")["00166"]; len(w.Successors) != 1 || w.Successors[0].Ward.Code != "00166" {
		t.Errorf("xã mới ngừng dùng vẫn cho chọn: %+v", w)
	}
}

// Địa chỉ nhập theo địa chỉ cũ giữ cả hai; xã cũ không nhập vào xã đã chọn thì bị từ chối; lưu lại không kèm xã cũ thì
// bỏ địa chỉ cũ.
func TestAddressKeepsOldArea(t *testing.T) {
	t.Parallel()
	e := newWriteEnv(t)
	c := e.create(customer.CreateInput{FullName: "Lan"})
	in := customer.AddressInput{
		Name: "Chị Lan", Phone: "0901000002", Line: "12 Lê Lợi", ProvinceCode: "01", WardCode: "00160", OldWardCode: "00166",
	}
	id, err := e.addAddress(c.ID, in, true)
	if err != nil {
		t.Fatal(err)
	}
	want := customer.OldArea{
		WardCode: "00166", WardName: "Phường Dịch Vọng", DistrictCode: "005", DistrictName: "Quận Cầu Giấy",
		ProvinceCode: "01", ProvinceName: "Thành phố Hà Nội",
	}
	a := e.get(c.ID).Addresses[0]
	if a.OldArea != want || a.WardName != "Phường Nghĩa Đô" {
		t.Errorf("địa chỉ đã lưu: %+v", a.OldArea)
	}
	for _, old := range []string{"26740", "khong-co", "005"} {
		bad := in
		bad.OldWardCode = old
		if _, err := e.addAddress(c.ID, bad, false); !errors.Is(err, customer.ErrUnknownAdminUnit) {
			t.Errorf("xã cũ %s: %v, muốn ErrUnknownAdminUnit", old, err)
		}
	}
	in.OldWardCode = ""
	if err := e.updateAddress(c.ID, id, a.Version, in); err != nil {
		t.Fatal(err)
	}
	if a := e.get(c.ID).Addresses[0]; a.OldArea != (customer.OldArea{}) || a.WardCode != "00160" {
		t.Errorf("lưu lại theo địa chỉ mới: %+v", a.OldArea)
	}
}

func (e *writeEnv) updateAddress(customerID, id uuid.UUID, version int64, in customer.AddressInput) error {
	return e.try(e.tenant, func(tx pgx.Tx) error {
		return e.w.UpdateAddress(e.t.Context(), tx, customerID, id, version, customer.AddressPatch{Address: &in}, e.actor, e.now)
	})
}
