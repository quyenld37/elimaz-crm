package identity_test

import (
	"errors"
	"reflect"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// Luật giới hạn xem đơn (PR PQ-5, docs/plan/ky-thuat/phan-quyen-may-chu.md): từng nhóm × ba công tắc × số ngày.
func TestOrderViewOf(t *testing.T) {
	t.Parallel()
	me := uuid.New()
	kho := []uuid.UUID{uuid.New()}
	now := time.Date(2026, 12, 26, 20, 0, 0, 0, time.UTC) // 03:00 ngày 27 giờ Việt Nam
	since := func(days int) *time.Time {                  // 0 giờ Việt Nam của ngày đầu tiên còn thấy
		at := time.Date(2026, 12, 26, 17, 0, 0, 0, time.UTC).AddDate(0, 0, 1-days)
		return &at
	}
	type (
		limits = identity.ViewLimits
		view   = identity.OrderView
		roles  = map[string]identity.RoleDays
	)
	cases := []struct {
		name string
		role string
		kho  []uuid.UUID
		l    limits
		want view
	}{
		{"chưa bật gì", "sales", nil, limits{}, view{}},
		{"chỉ có ô ngày mặc định", "sales", nil, limits{OwnOrdersDays: 7}, view{}},
		{"dòng nhóm có ngày mà chưa bật", "sales", nil, limits{ByRole: roles{"sales": {Days: 3}}}, view{}},
		{"công tắc chính, Thủ kho", "stock_keeper", nil, limits{OwnOrders: true}, view{CreatedBy: &me}},
		{"công tắc chính, chưa xếp nhóm", "", nil, limits{OwnOrders: true}, view{CreatedBy: &me}},
		{"công tắc chính, 1 ngày là từ 0 giờ hôm nay", "sales", nil, limits{OwnOrders: true, OwnOrdersDays: 1}, view{CreatedBy: &me, Since: since(1)}},
		{"công tắc chính, 7 ngày", "stock_keeper", nil, limits{OwnOrders: true, OwnOrdersDays: 7}, view{CreatedBy: &me, Since: since(7)}},
		{"riêng một nhóm, không cần công tắc chính", "sales", nil, limits{ByRole: roles{"sales": {On: true, Days: 3}}}, view{CreatedBy: &me, Since: since(3)}},
		{"riêng một nhóm, nhóm khác không bị", "stock_keeper", nil, limits{ByRole: roles{"sales": {On: true, Days: 3}}}, view{}},
		{"nhóm bật, ô ngày trống lấy mặc định", "sales", nil, limits{OwnOrdersDays: 5, ByRole: roles{"sales": {On: true}}}, view{CreatedBy: &me, Since: since(5)}},
		{"nhóm bật, hai ô trống là mọi ngày", "sales", nil, limits{ByRole: roles{"sales": {On: true}}}, view{CreatedBy: &me}},
		{"số ngày của nhóm thắng mặc định", "sales", nil, limits{OwnOrders: true, OwnOrdersDays: 5, ByRole: roles{"sales": {On: true, Days: 2}}}, view{CreatedBy: &me, Since: since(2)}},
		{"nhóm tắt thì số ngày của nhóm không dùng", "sales", nil, limits{OwnOrders: true, OwnOrdersDays: 5, ByRole: roles{"sales": {Days: 2}}}, view{CreatedBy: &me, Since: since(5)}},
		{"Giám đốc theo người tạo, không theo ngày", "director", nil, limits{OwnOrders: true, OwnOrdersDays: 5}, view{CreatedBy: &me}},
		{"Giám đốc có dòng riêng cũng không theo ngày", "director", nil, limits{ByRole: roles{"director": {On: true, Days: 5}}}, view{CreatedBy: &me}},
		{"đơn gắn cho mình, bán hàng", "sales", nil, limits{SalesAssignedOnly: true}, view{CareBy: &me}},
		{"đơn gắn cho mình, Thủ kho không bị", "stock_keeper", nil, limits{SalesAssignedOnly: true}, view{}},
		{"đơn gắn cho mình và do mình tạo", "sales", nil, limits{SalesAssignedOnly: true, OwnOrders: true}, view{CreatedBy: &me, CareBy: &me}},
		{"mở được đơn khác", "sales", nil, limits{OwnOrders: true, OpenOtherOrders: true}, view{CreatedBy: &me, OpenOthers: true}},
		{"mở được đơn khác mà không bị giới hạn", "sales", nil, limits{OpenOtherOrders: true}, view{}},
		{"kho được giao, mọi công tắc tắt", "stock_keeper", kho, limits{}, view{Warehouses: kho}},
		{"kho được giao và do mình tạo", "sales", kho, limits{OwnOrders: true}, view{CreatedBy: &me, Warehouses: kho}},
		{"chủ không bao giờ bị giới hạn", identity.RoleKeyOwner, kho, limits{
			OwnOrders: true, OwnOrdersDays: 1, SalesAssignedOnly: true, ByRole: roles{identity.RoleKeyOwner: {On: true, Days: 1}},
		}, view{}},
	}
	for _, c := range cases {
		u := identity.AuthUser{UserID: me, Kind: identity.KindStaff, RoleKey: c.role, WarehouseIDs: c.kho}
		if got := identity.OrderViewOf(u, c.l, now); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s:\n có   %+v\n mong %+v", c.name, got, c.want)
		}
	}
	service := identity.AuthUser{Kind: identity.KindService}
	if got := identity.OrderViewOf(service, limits{OwnOrders: true}, now); !reflect.DeepEqual(got, view{}) {
		t.Errorf("khóa dịch vụ bị giới hạn: %+v", got)
	}
}

// Số ngày 1 đến 3.650, 0 là để trống.
func TestViewLimits_Validate(t *testing.T) {
	t.Parallel()
	role := func(days int) identity.ViewLimits {
		return identity.ViewLimits{ByRole: map[string]identity.RoleDays{"sales": {On: true, Days: days}}}
	}
	for _, ok := range []identity.ViewLimits{{}, {OwnOrdersDays: 1}, {OwnOrdersDays: 3650}, role(0), role(3650)} {
		if err := ok.Validate(); err != nil {
			t.Errorf("%+v: %v", ok, err)
		}
	}
	for _, bad := range []identity.ViewLimits{
		{OwnOrdersDays: -1},
		{OwnOrdersDays: 3651},
		role(-1), role(3651),
		{ByRole: map[string]identity.RoleDays{"Không phải khóa": {}}},
	} {
		if err := bad.Validate(); !errors.Is(err, identity.ErrViewLimits) {
			t.Errorf("%+v: %v, mong ErrViewLimits", bad, err)
		}
	}
}
