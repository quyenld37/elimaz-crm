package order_test

import (
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Lên đơn thì lưu địa chỉ giao vào hồ sơ khách chưa có địa chỉ nào (chủ shop 28/12/2026).

// addressesOf đếm địa chỉ còn dùng của hồ sơ c.
func (e *orderEnv) addressesOf(c uuid.UUID) int {
	return e.count(`SELECT count(*) FROM customer.customer_addresses WHERE customer_id = $1 AND deleted_at IS NULL`, c)
}

// defaultOf đọc địa chỉ mặc định của khách c.
func (e *orderEnv) defaultOf(c uuid.UUID) *customer.Address {
	e.t.Helper()
	var a *customer.Address
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		a, err = customer.DefaultAddress(e.t.Context(), tx, c)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("DefaultAddress: %v", err)
	}
	return a
}

// Khách mới, khách cũ chưa có địa chỉ: địa chỉ của đơn thành địa chỉ mặc định, một dòng audit không mang địa chỉ. Gửi
// lại cùng khóa hay lên đơn thứ hai ở địa chỉ khác: hồ sơ không đổi.
func TestCreate_SavesFirstAddress(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(1000, 50)
	old := e.newCustomer("Chị Hoa", momPhone)
	for name, c := range map[string]customer.OrderCustomerInput{
		"khách mới": {FullName: "Chị Lan"},
		"khách cũ":  {CustomerID: &old.ID},
	} {
		in := e.inputFor(v, c, shipPhone)
		id := e.mustCreateM2(in).Order.CustomerID
		a := e.defaultOf(id)
		if a == nil || string(a.Name) != "Chị Lan" || string(a.Phone) != shipPhoneNorm || string(a.Line) != "12 Lê Lợi" ||
			a.ProvinceCode != "T01" || a.WardCode != "T01001" {
			t.Fatalf("%s: địa chỉ mặc định sau khi lên đơn sai: có=%v", name, a != nil)
		}
		if !e.mustCreateM2(in).Replayed {
			t.Errorf("%s: gửi lại cùng khóa phải trả đơn cũ", name)
		}
		second := e.inputFor(v, customer.OrderCustomerInput{CustomerID: &id}, shipPhone)
		second.ShipAddress.Line = defaultLine
		e.mustCreateM2(second)
		if n := e.addressesOf(id); n != 1 || string(e.defaultOf(id).Line) != "12 Lê Lợi" {
			t.Errorf("%s: hồ sơ đã có địa chỉ mà bị đổi (%d địa chỉ)", name, n)
		}
		if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'customer.address.add' AND entity_id = $1
			AND after::text NOT LIKE '%Lê Lợi%' AND after::text NOT LIKE '%901234567%'`, id.String()); n != 1 {
			t.Errorf("%s: audit thêm địa chỉ: %d", name, n)
		}
	}
}

// Không lưu: đơn website (khách tự khai SĐT, chưa chắc là chủ hồ sơ), địa chỉ thiếu xã, SĐT người nhận không chuẩn hóa
// được. Đơn vẫn tạo.
func TestCreate_AddressNotSaved(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(1000, 50)
	for name, edit := range map[string]func(in *order.CreateInput){
		"đơn website": func(in *order.CreateInput) { in.Channel = order.ChannelWeb },
		"thiếu xã": func(in *order.CreateInput) {
			in.Intent, in.ShipAddress.WardCode = order.IntentNew, ""
		},
		"SĐT lạ":           func(in *order.CreateInput) { in.ShipAddress.Phone = "12345678" },
		"đơn chưa địa chỉ": func(in *order.CreateInput) { in.Intent, in.ShipAddress = order.IntentNew, nil },
	} {
		in := e.inputFor(v, customer.OrderCustomerInput{FullName: "Chị Lan"}, shipPhone)
		edit(&in)
		if n := e.addressesOf(e.mustCreateM2(in).Order.CustomerID); n != 0 {
			t.Errorf("%s: hồ sơ có %d địa chỉ, mong 0", name, n)
		}
	}
}

// Hồ sơ đã gộp: hồ sơ gốc có địa chỉ thì đơn của hồ sơ con không thêm địa chỉ nữa.
func TestCreate_AddressOfMergedCustomer(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	root := e.customerWithDefault()
	child := e.newCustomer("Chị Lan 2", momPhone)
	if err := e.mergeInto(root, child.ID); err != nil {
		t.Fatalf("gộp: %v", err)
	}
	e.mustCreateM2(e.inputFor(e.variant(1000, 5), customer.OrderCustomerInput{CustomerID: &child.ID}, shipPhone))
	if n := e.addressesOf(root) + e.addressesOf(child.ID); n != 1 {
		t.Errorf("nhóm đã có địa chỉ mà lưu thêm: %d", n)
	}
}

// Nhiều đơn cùng lúc cho một khách chưa có địa chỉ: mọi đơn tạo được, hồ sơ có đúng một địa chỉ.
func TestCreate_SavesFirstAddressOnce(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(1000, 50)
	c := e.newCustomer("Chị Hoa", momPhone)
	errs := make([]error, 4)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() {
			_, errs[i] = e.createM2(e.inputFor(v, customer.OrderCustomerInput{CustomerID: &c.ID}, shipPhone))
		})
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			t.Fatalf("Create: %v", err)
		}
	}
	if n := e.addressesOf(c.ID); n != 1 {
		t.Errorf("hồ sơ có %d địa chỉ, mong 1", n)
	}
}
