package queries_test

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/queries"
)

// Không giới hạn: tham số rỗng, câu danh sách y như trước khi có giới hạn xem. Có giới hạn: đủ trường, giờ UTC.
func TestOrderView_SettingValue(t *testing.T) {
	t.Parallel()
	me, wh := uuid.MustParse("019b0000-0000-7000-8000-000000000001"), uuid.MustParse("019b0000-0000-7000-8000-000000000002")
	since := time.Date(2026, 12, 27, 0, 0, 0, 0, time.FixedZone("VN", 7*3600))
	for name, c := range map[string]struct {
		v    queries.OrderView
		want string
	}{
		"rỗng":           {queries.OrderView{}, ""},
		"chỉ OpenOthers": {queries.OrderView{OpenOthers: true}, ""},
		"người tạo":      {queries.OrderView{CreatedBy: &me}, `{"createdBy":"` + me.String() + `"}`},
		"không kho nào":  {queries.OrderView{Warehouses: []uuid.UUID{}}, `{"warehouses":[]}`},
		"phụ trách, ngày, kho": {
			queries.OrderView{CareBy: &me, Since: &since, Warehouses: []uuid.UUID{wh}},
			`{"careBy":"` + me.String() + `","since":"2026-12-26T17:00:00Z","warehouses":["` + wh.String() + `"]}`,
		},
	} {
		got, err := c.v.SettingValue()
		if err != nil || got != c.want {
			t.Errorf("%s: %q, %v; muốn %q", name, got, err, c.want)
		}
	}
}

// Danh sách và số đếm cùng mang điều kiện của View; View rỗng thì câu và tham số không đổi.
func TestOrderView_ListAndCountSQL(t *testing.T) {
	t.Parallel()
	seller, me := uuid.New(), uuid.New()
	build := func(v queries.OrderView) (list, count string, args []any) {
		f := queries.OrderFilter{SellerID: seller, View: v}
		list, args, err := queries.OrderListSQL(f, queries.OrderCursor{}, 50)
		if err != nil {
			t.Fatal(err)
		}
		count, _, err = queries.OrderCountSQL(f)
		if err != nil {
			t.Fatal(err)
		}
		return list, count, args
	}
	list, count, _ := build(queries.OrderView{OpenOthers: true})
	for name, sql := range map[string]string{"danh sách": list, "đếm": count} {
		if strings.Contains(sql, "return_order_id") || strings.Contains(sql, "o.created_by = ") {
			t.Errorf("%s không giới hạn mà có điều kiện phạm vi:\n%s", name, sql)
		}
	}
	list, count, args := build(queries.OrderView{CreatedBy: &me, Warehouses: []uuid.UUID{}})
	for name, sql := range map[string]string{"danh sách": list, "đếm": count} {
		for _, want := range []string{"o.created_by = ", "src.created_by = ", "o.warehouse_id = ANY("} {
			if !strings.Contains(sql, want) {
				t.Errorf("%s thiếu %q:\n%s", name, want, sql)
			}
		}
	}
	if !slices.Contains(args, any(me)) {
		t.Errorf("tham số thiếu người tạo: %v", args)
	}
}
