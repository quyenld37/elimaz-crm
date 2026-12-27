package customer_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
)

func (e *writeEnv) defaultAddress(id uuid.UUID) *customer.Address {
	e.t.Helper()
	var a *customer.Address
	if err := e.try(e.tenant, func(tx pgx.Tx) (err error) {
		a, err = customer.DefaultAddress(e.t.Context(), tx, id)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("DefaultAddress: %v", err)
	}
	return a
}

// DefaultAddress: khách lạ hay chưa có địa chỉ → nil; hồ sơ đã gộp (hỏi bằng gốc hay hồ sơ con) → địa chỉ mặc định của
// gốc, gốc không có thì của hồ sơ con.
func TestDefaultAddress_MergedCustomer(t *testing.T) {
	t.Parallel()
	e := newWriteEnv(t)
	root, child := e.create(customer.CreateInput{FullName: "Lan"}).ID, e.create(customer.CreateInput{FullName: "Lan 2"}).ID
	if a := e.defaultAddress(uuid.New()); a != nil {
		t.Errorf("khách lạ: %+v, muốn nil", a)
	}
	if a := e.defaultAddress(root); a != nil {
		t.Errorf("chưa có địa chỉ: %+v, muốn nil", a)
	}
	ofChild, err := e.addAddress(child, addrIn("T01001"), true)
	if err != nil {
		t.Fatal(err)
	}
	e.mustMerge(root, child)
	want := func(when string, id uuid.UUID) {
		t.Helper()
		for _, c := range []uuid.UUID{root, child} {
			if a := e.defaultAddress(c); a == nil || a.ID != id {
				t.Errorf("%s: DefaultAddress(%s) = %+v, muốn %s", when, c, a, id)
			}
		}
	}
	want("chỉ hồ sơ con có", ofChild)
	ofRoot, err := e.addAddress(root, addrIn("T01002"), true)
	if err != nil {
		t.Fatal(err)
	}
	want("gốc cũng có", ofRoot)
}
