package customer_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
)

func (e *statsEnv) groups() map[string]customer.CareGroup {
	e.t.Helper()
	out := map[string]customer.CareGroup{}
	e.app(func(tx pgx.Tx) error {
		list, err := customer.ListCareGroups(e.t.Context(), tx, e.now)
		for _, g := range list {
			out[g.Name] = g
		}
		return err //nolint:wrapcheck // test
	})
	return out
}

func (e *statsEnv) saveGroup(in customer.CareGroupInput) (customer.CareGroup, error) {
	var g customer.CareGroup
	err := e.try(func(tx pgx.Tx) error {
		var err error
		g, err = e.cw.SaveCareGroup(e.t.Context(), tx, e.tenant, in, e.actor, e.now)
		return err //nolint:wrapcheck // test
	})
	return g, err
}

// Năm nhóm gợi ý tắt sẵn, gọi lại không thêm. Đổi VIP từ 5 triệu xuống 4 triệu: số khách, phần doanh số tính lại; khách gắn
// tay vẫn thuộc nhóm. Trùng tên, version cũ, mức giảm sai thì không lưu.
func TestCareGroups(t *testing.T) {
	t.Parallel()
	e := newStatsEnv(t)
	for range 2 {
		e.staff.ExecSQL(t, e.tenant, `SELECT customer.seed_care_groups()`)
	}
	big, mid, tagged := e.newCustomer("Khách A"), e.newCustomer("Khách B"), e.newCustomer("Khách C")
	e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customers SET total_spent = CASE id WHEN $1 THEN 6000000 WHEN $2 THEN 4000000 ELSE 0 END`,
		big, mid)
	all := e.groups()
	vip := all["VIP"]
	if len(all) != 5 || vip.Enabled || vip.Key != customer.CareKeyVIP || vip.Customers != 1 || vip.RevenueBp != 6000 || !all["Hay hoàn"].NoGift {
		t.Fatalf("nhóm gợi ý: %+v", all)
	}
	e.app(func(tx pgx.Tx) error {
		return e.cw.AddTag(t.Context(), tx, tagged, vip.TagID, customer.TagSourceStaff, e.actor, e.now)
	})
	in := customer.CareGroupInput{
		ID: &vip.TagID, Version: vip.Version, Name: "VIP", Enabled: true, GiftKind: customer.GiftPercent, GiftValue: 12,
		Conditions: []customer.TagCondition{cond(customer.FieldTotalSpent, customer.OpGte, 4000000)},
	}
	got, err := e.saveGroup(in)
	if err != nil || got.Customers != 3 || got.RevenueBp != 10000 || got.GiftValue != 12 || !got.Enabled || got.Version != vip.Version+1 {
		t.Fatalf("sửa VIP: %+v %v", got, err)
	}
	if _, err := e.saveGroup(in); !errors.Is(err, customer.ErrVersionConflict) {
		t.Errorf("version cũ: %v", err)
	}
	var members []customer.GroupMember
	e.app(func(tx pgx.Tx) error {
		var err error
		members, err = customer.CareGroupMembers(t.Context(), tx, got, e.now)
		return err //nolint:wrapcheck // test
	})
	if len(members) != 3 {
		t.Errorf("khách của nhóm: %+v", members)
	}

	in.ID, in.Name = nil, "Quen"
	if _, err := e.saveGroup(in); !errors.Is(err, customer.ErrTagNameTaken) {
		t.Errorf("trùng tên: %v", err)
	}
	in.Name, in.GiftValue = "Nhóm mới", 51
	if _, err := e.saveGroup(in); !errors.Is(err, customer.ErrInvalidTagRule) {
		t.Errorf("giảm 51%%: %v", err)
	}
	if n := e.groups(); len(n) != 5 {
		t.Errorf("lưu lỗi mà có %d nhóm", len(n))
	}
}

// Số ngày chưa mua của nhóm khớp với việc gắn nhãn: khách chưa có đơn nào không thuộc nhóm nào có điều kiện này.
func TestCareGroupPreview_IdleDays(t *testing.T) {
	t.Parallel()
	e := newStatsEnv(t)
	old, fresh := e.newCustomer("Khách A"), e.newCustomer("Khách B")
	e.newCustomer("Chưa mua")
	for id, days := range map[uuid.UUID]int{old: 90, fresh: 10} {
		e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customers SET last_order_at = $2 WHERE id = $1`, id, e.now.AddDate(0, 0, -days))
	}
	for name, tc := range map[string]struct {
		op   string
		days int64
		want int64
	}{
		"đúng 90 ngày":       {customer.OpGte, 90, 1},
		"hơn 90 ngày":        {customer.OpGte, 91, 0},
		"trong 10 ngày":      {customer.OpLte, 10, 1},
		"mọi khách từng mua": {customer.OpGte, 0, 2},
	} {
		e.app(func(tx pgx.Tx) error {
			n, err := customer.PreviewCareGroup(t.Context(), tx, []customer.TagCondition{cond(customer.FieldDaysSinceLastOrder, tc.op, tc.days)}, nil, e.now)
			if n != tc.want {
				t.Errorf("%s: %d khách, muốn %d", name, n, tc.want)
			}
			return err //nolint:wrapcheck // test
		})
	}
}
