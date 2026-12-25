package fulfillment_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/shiptest"
)

func feeInput(edit func(*fulfillment.FeeRuleInput)) fulfillment.FeeRuleInput {
	in := feeRule("Đồng giá", nil).FeeRuleInput
	if edit != nil {
		edit(&in)
	}
	return in
}

// Luật nhập: sai → *SettingOutOfRangeError đúng ô; đúng cận thì nhận.
func TestFeeRules_Validation(t *testing.T) {
	t.Parallel()
	type input = fulfillment.FeeRuleInput
	for _, c := range []struct {
		name, field string // field rỗng: phải nhận
		edit        func(*input)
	}{
		{"đủ, không điều kiện", "", nil},
		{"thiếu tên", "name", func(r *input) { r.Name = "  " }},
		{"tên 101 ký tự", "name", func(r *input) { r.Name = strings.Repeat("ộ", 101) }},
		{"tên 100 ký tự", "", func(r *input) { r.Name = strings.Repeat("ộ", 100) }},
		{"ưu tiên 0", "priority", func(r *input) { r.Priority = 0 }},
		{"ưu tiên 31", "priority", func(r *input) { r.Priority = 31 }},
		{"ưu tiên 1", "", func(r *input) { r.Priority = 1 }},
		{"ưu tiên 30", "", func(r *input) { r.Priority = 30 }},
		{"thiếu ngày bắt đầu", "startsOn", func(r *input) { r.StartsOn = time.Time{} }},
		{"kết thúc trước bắt đầu", "endsOn", func(r *input) { r.StartsOn, r.EndsOn = feeDay(2), ptr(feeDay(1)) }},
		{"kết thúc cùng ngày", "", func(r *input) { r.StartsOn, r.EndsOn = feeDay(2), ptr(feeDay(2)) }},
		{"giá trị Từ lớn hơn Đến", "valueTo", func(r *input) { r.ValueFrom, r.ValueTo = ptr(int64(2)), ptr(int64(1)) }},
		{"giá trị Từ bằng Đến", "", func(r *input) { r.ValueFrom, r.ValueTo = ptr(int64(2)), ptr(int64(2)) }},
		{"giá trị âm", "valueFrom", func(r *input) { r.ValueFrom = ptr(int64(-1)) }},
		{"số lượng Từ lớn hơn Đến", "qtyTo", func(r *input) { r.QtyFrom, r.QtyTo = ptr(int32(2)), ptr(int32(1)) }},
		{"số lượng Đến âm", "qtyTo", func(r *input) { r.QtyTo = ptr(int32(-1)) }},
		{"khối lượng Từ lớn hơn Đến", "weightTo", func(r *input) { r.WeightFrom, r.WeightTo = ptr(int32(2)), ptr(int32(1)) }},
		{"khối lượng âm", "weightFrom", func(r *input) { r.WeightFrom = ptr(int32(-1)) }},
		{"mã tỉnh lạ dạng", "provinceCodes", func(r *input) { r.ProvinceCodes = []string{"01", ""} }},
		{"mã xã lạ dạng", "wardCodes", func(r *input) { r.WardCodes = []string{"Phường 1"} }},
		{"phí âm", "fee", func(r *input) { r.Fee = -1 }},
		{"phí quá trần", "fee", func(r *input) { r.Fee = 10000001 }},
		{"miễn phí", "", func(r *input) { r.Fee = 0 }},
		{"phí đúng trần", "", func(r *input) { r.Fee = 10000000 }},
	} {
		err := feeInput(c.edit).Validate()
		if c.field == "" {
			if err != nil {
				t.Errorf("%s: phải nhận, có %v", c.name, err)
			}
			continue
		}
		var out *fulfillment.SettingOutOfRangeError
		if !errors.As(err, &out) || out.Field != c.field || !errors.Is(err, fulfillment.ErrSettingOutOfRange) {
			t.Errorf("%s: mong lỗi ở ô %s, có %v", c.name, c.field, err)
		}
	}
}

// feeEnv: tenant A có cửa hàng thử (shiptest), người ghi actor.
type feeEnv struct {
	t     *testing.T
	s     *testkit.Staff
	shop  *shiptest.Shop
	actor fulfillment.Actor
}

func newFeeEnv(t *testing.T) *feeEnv {
	t.Helper()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	e := &feeEnv{t: t, s: s, actor: fulfillment.Actor{TenantID: a, UserID: s.User(t, a, "ql@elimaz.test", "active")}}
	s.Exec(t, a, func(tx pgx.Tx) error { e.shop = shiptest.NewShop(t, tx, a); return nil })
	return e
}

// run chạy fn bằng crm_app trong tenant A.
func (e *feeEnv) run(fn func(ctx context.Context, tx pgx.Tx) error) error {
	return tenancy.WithTenant(e.t.Context(), e.s.App, e.actor.TenantID, func(tx pgx.Tx) error { return fn(e.t.Context(), tx) }) //nolint:wrapcheck // test
}

func (e *feeEnv) must(fn func(ctx context.Context, tx pgx.Tx) error) {
	e.t.Helper()
	if err := e.run(fn); err != nil {
		e.t.Fatal(err)
	}
}

func (e *feeEnv) create(edit func(*fulfillment.FeeRuleInput)) (r fulfillment.FeeRule) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
		r, err = fulfillment.CreateFeeRule(ctx, tx, e.actor, feeInput(edit))
		return err //nolint:wrapcheck // test
	})
	return r
}

func (e *feeEnv) list() (out []fulfillment.FeeRule) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
		out, err = fulfillment.ListFeeRules(ctx, tx)
		return err //nolint:wrapcheck // test
	})
	return out
}

func (e *feeEnv) pick(req fulfillment.FeeRequest) (p fulfillment.FeePick, err error) {
	err = e.run(func(ctx context.Context, tx pgx.Tx) (err error) {
		p, err = fulfillment.PickShippingFee(ctx, tx, e.shop.Seller, req, feeDay(25))
		return err //nolint:wrapcheck // test
	})
	return p, err
}

// Ghi rồi đọc lại đủ mọi ô; mã tỉnh, xã trùng gộp một; danh sách theo ưu tiên, dòng mới trước; xóa mềm thì biến mất.
func TestFeeRules_RoundTrip(t *testing.T) {
	t.Parallel()
	e := newFeeEnv(t)
	got := e.create(func(r *fulfillment.FeeRuleInput) {
		r.Name, r.Priority, r.Fee, r.EndsOn = " Miền Bắc ", 3, 0, ptr(feeDay(31))
		r.ValueFrom, r.ValueTo = ptr(int64(500000)), ptr(int64(900000))
		r.QtyFrom, r.QtyTo, r.WeightFrom, r.WeightTo = ptr(int32(1)), ptr(int32(9)), ptr(int32(0)), ptr(int32(5000))
		r.ProvinceCodes, r.WardCodes = []string{"01", "79", "01"}, []string{"00004"}
	})
	if got.Name != "Miền Bắc" || got.Version != 1 || !slices.Equal(got.ProvinceCodes, []string{"01", "79"}) {
		t.Errorf("sau khi tạo: %+v", got)
	}
	older := e.create(nil)
	newer := e.create(nil)
	rows := e.list()
	if len(rows) != 3 || rows[0].ID != got.ID || rows[1].ID != newer.ID || rows[2].ID != older.ID {
		t.Fatalf("thứ tự danh sách: %+v", rows)
	}
	r := rows[0]
	if !r.StartsOn.Equal(feeDay(1)) || r.EndsOn == nil || !r.EndsOn.Equal(feeDay(31)) || *r.ValueFrom != 500000 || *r.ValueTo != 900000 ||
		*r.QtyFrom != 1 || *r.QtyTo != 9 || *r.WeightFrom != 0 || *r.WeightTo != 5000 || !slices.Equal(r.WardCodes, []string{"00004"}) || r.Fee != 0 {
		t.Errorf("đọc lại: %+v", r)
	}
	if rows[1].EndsOn != nil || rows[1].ValueFrom != nil || rows[1].WeightTo != nil {
		t.Errorf("ô không nhập phải là nil: %+v", rows[1])
	}
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		_, err := fulfillment.DeleteFeeRule(ctx, tx, got.ID, 1)
		return err //nolint:wrapcheck // test
	})
	if rows := e.list(); len(rows) != 2 {
		t.Errorf("xóa rồi còn %d dòng", len(rows))
	}
	if n := e.s.CountIn(t, e.actor.TenantID, "SELECT count(*) FROM fulfillment.customer_fee_rules WHERE deleted_at IS NOT NULL"); n != 1 {
		t.Errorf("xóa mềm phải giữ dòng: %d", n)
	}
	if err := e.run(func(ctx context.Context, tx pgx.Tx) error {
		_, _, err := fulfillment.UpdateFeeRule(ctx, tx, got.ID, 2, feeInput(nil))
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, fulfillment.ErrFeeRuleNotFound) {
		t.Errorf("sửa dòng đã xóa: %v", err)
	}
}

// Người lưu sau với version cũ không đè, không xóa được; bản sai luật không ghi gì.
func TestFeeRules_Conflict(t *testing.T) {
	t.Parallel()
	e := newFeeEnv(t)
	r := e.create(nil)
	update := func(version, fee int64) (before, after fulfillment.FeeRule, err error) {
		err = e.run(func(ctx context.Context, tx pgx.Tx) (err error) {
			before, after, err = fulfillment.UpdateFeeRule(ctx, tx, r.ID, version, feeInput(func(in *fulfillment.FeeRuleInput) { in.Fee = fee }))
			return err //nolint:wrapcheck // test
		})
		return before, after, err
	}
	before, after, err := update(1, 20000)
	if err != nil || before.Fee != 30000 || after.Fee != 20000 || after.Version != 2 || !after.CreatedAt.Equal(r.CreatedAt) {
		t.Fatalf("sửa: %+v → %+v, %v", before, after, err)
	}
	if _, _, err := update(1, 99000); !errors.Is(err, fulfillment.ErrVersionConflict) {
		t.Errorf("version cũ: %v", err)
	}
	if _, _, err := update(2, -1); !errors.Is(err, fulfillment.ErrSettingOutOfRange) {
		t.Errorf("phí âm: %v", err)
	}
	if err := e.run(func(ctx context.Context, tx pgx.Tx) error {
		_, err := fulfillment.DeleteFeeRule(ctx, tx, r.ID, 1)
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, fulfillment.ErrVersionConflict) {
		t.Errorf("xóa version cũ: %v", err)
	}
	if rows := e.list(); len(rows) != 1 || rows[0].Fee != 20000 || rows[0].Version != 2 {
		t.Errorf("bị đè: %+v", rows)
	}
}

func TestFeeRules_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newFeeEnv(t)
	r := e.create(nil)
	b := e.s.Tenant(t, "B")
	asB := func(fn func(tx pgx.Tx) error) error { return tenancy.WithTenant(t.Context(), e.s.App, b, fn) } //nolint:wrapcheck // test
	if err := asB(func(tx pgx.Tx) error {
		rows, err := fulfillment.ListFeeRules(t.Context(), tx)
		if len(rows) != 0 {
			t.Errorf("tenant B đọc được của A: %+v", rows)
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if err := asB(func(tx pgx.Tx) error {
		_, _, err := fulfillment.UpdateFeeRule(t.Context(), tx, r.ID, 1, feeInput(nil))
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, fulfillment.ErrFeeRuleNotFound) {
		t.Errorf("tenant B sửa của A: %v", err)
	}
	if err := asB(func(tx pgx.Tx) error {
		_, err := fulfillment.DeleteFeeRule(t.Context(), tx, r.ID, 1)
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, fulfillment.ErrFeeRuleNotFound) {
		t.Errorf("tenant B xóa của A: %v", err)
	}
	if rows := e.list(); len(rows) != 1 || rows[0].Version != 1 {
		t.Errorf("dòng của A bị đổi: %+v", rows)
	}
}

// Tối đa 100 dòng, kể cả khi hai người cùng thêm dòng thứ 100; dòng đã xóa không tính.
func TestFeeRules_Limit(t *testing.T) {
	t.Parallel()
	e := newFeeEnv(t)
	first := e.create(nil)
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		for range 98 {
			if _, err := fulfillment.CreateFeeRule(ctx, tx, e.actor, feeInput(nil)); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
	add := func() error {
		return e.run(func(ctx context.Context, tx pgx.Tx) error {
			_, err := fulfillment.CreateFeeRule(ctx, tx, e.actor, feeInput(nil))
			return err //nolint:wrapcheck // test
		})
	}
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range errs {
		wg.Go(func() { errs[i] = add() })
	}
	wg.Wait()
	refused := 0
	for _, err := range errs {
		if errors.Is(err, fulfillment.ErrFeeRuleLimit) {
			refused++
		} else if err != nil {
			t.Errorf("thêm dòng: %v", err)
		}
	}
	if n := len(e.list()); refused != 1 || n != 100 {
		t.Errorf("%d người bị từ chối (mong 1), còn %d dòng (mong 100)", refused, n)
	}
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		_, err := fulfillment.DeleteFeeRule(ctx, tx, first.ID, 1)
		return err //nolint:wrapcheck // test
	})
	if err := add(); err != nil {
		t.Errorf("xóa một dòng rồi phải thêm được: %v", err)
	}
}

// Món chưa nhập cân nặng tính bằng defaultWeightGramsPerItem của cài đặt vận chuyển; món lạ, món của người bán khác → lỗi.
func TestPickShippingFee_DefaultWeight(t *testing.T) {
	t.Parallel()
	e := newFeeEnv(t)
	var weighed, bare, partner uuid.UUID
	e.s.Exec(t, e.actor.TenantID, func(tx pgx.Tx) error {
		weighed = e.shop.Variant(t, tx, e.shop.Seller, 100000, 0)
		bare = e.shop.Variant(t, tx, e.shop.Seller, 100000, 0)
		partner = e.shop.Variant(t, tx, e.shop.Partner, 100000, 0)
		_, err := tx.Exec(t.Context(), "UPDATE catalog.variants SET weight_grams = 450 WHERE id = $1", weighed)
		return err //nolint:wrapcheck // test
	})
	req := fulfillment.FeeRequest{Subtotal: 400000, Lines: []fulfillment.FeeLine{{VariantID: weighed, Qty: 2}, {VariantID: bare, Qty: 2}}}
	if p, err := e.pick(req); err != nil || p.HasRules {
		t.Fatalf("chưa có dòng nào: %+v, %v", p, err)
	}
	// 2×450 + 2×300 (mặc định) = 1.500 g; đổi mặc định thành 500 → 1.900 g.
	e.create(func(r *fulfillment.FeeRuleInput) {
		r.Name, r.Fee, r.WeightFrom, r.WeightTo = "1500", 15000, ptr(int32(1500)), ptr(int32(1500))
	})
	e.create(func(r *fulfillment.FeeRuleInput) {
		r.Name, r.Fee, r.WeightFrom, r.WeightTo = "1900", 19000, ptr(int32(1900)), ptr(int32(1900))
	})
	if p, err := e.pick(req); err != nil || p.RuleName != "1500" || p.Fee != 15000 {
		t.Errorf("mặc định 300 g: %+v, %v", p, err)
	}
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		st := fulfillment.DefaultSettings()
		st.DefaultWeightGramsPerItem = 500
		_, err := fulfillment.SaveSettings(ctx, tx, st, 0, e.actor)
		return err //nolint:wrapcheck // test
	})
	if p, err := e.pick(req); err != nil || p.RuleName != "1900" || p.Fee != 19000 {
		t.Errorf("mặc định 500 g: %+v, %v", p, err)
	}
	for name, id := range map[string]uuid.UUID{"món không có": uuid.New(), "món của người bán khác": partner} {
		bad := req
		bad.Lines = []fulfillment.FeeLine{{VariantID: weighed, Qty: 1}, {VariantID: id, Qty: 1}}
		if _, err := e.pick(bad); !errors.Is(err, fulfillment.ErrVariantNotFound) {
			t.Errorf("%s: %v", name, err)
		}
	}
}

// Sửa, xóa bảng phí không đổi phí, tổng tiền, version của đơn đã lên; phí người dùng gửi được lưu nguyên dù khác phí gợi ý.
func TestFeeRules_OldOrdersUnchanged(t *testing.T) {
	t.Parallel()
	e := newFeeEnv(t)
	r := e.create(nil)
	var o order.Order
	var v uuid.UUID
	e.s.Exec(t, e.actor.TenantID, func(tx pgx.Tx) error { v = e.shop.Variant(t, tx, e.shop.Seller, 100000, 5); return nil })
	e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
		o, err = e.shop.Order(ctx, tx, e.shop.Seller, e.actor.UserID, 25000, order.ItemInput{VariantID: v, Qty: 1})
		return err //nolint:wrapcheck // test
	})
	check := func(when string) {
		t.Helper()
		e.must(func(ctx context.Context, tx pgx.Tx) error {
			got, err := order.Get(ctx, tx, e.shop.Seller, o.ID)
			if err == nil && (got.ShippingFee != 25000 || got.GrandTotal != 125000 || got.CODAmount != o.CODAmount || got.Version != o.Version) {
				t.Errorf("%s: đơn đổi: phí %d, tổng %d, COD %d, version %d", when, got.ShippingFee, got.GrandTotal, got.CODAmount, got.Version)
			}
			return err //nolint:wrapcheck // test
		})
	}
	check("vừa lên")
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		_, _, err := fulfillment.UpdateFeeRule(ctx, tx, r.ID, 1, feeInput(func(in *fulfillment.FeeRuleInput) { in.Fee = 99000 }))
		return err //nolint:wrapcheck // test
	})
	check("sau khi sửa phí")
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		_, err := fulfillment.DeleteFeeRule(ctx, tx, r.ID, 2)
		return err //nolint:wrapcheck // test
	})
	check("sau khi xóa phí")
}
