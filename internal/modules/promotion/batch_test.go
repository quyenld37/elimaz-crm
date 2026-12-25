package promotion_test

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/promotion"
)

func template() promotion.CouponTemplate {
	in := sale10("")
	return promotion.CouponTemplate{
		Name: "Quà sinh nhật", DiscountKind: promotion.KindFixed, Value: 100000, MinSubtotal: 500000,
		Channels: []string{"manual"}, ValidFrom: in.ValidFrom, ValidTo: in.ValidTo,
	}
}

func (e *env) batch(in promotion.BatchInput) (promotion.Batch, error) {
	return e.batchWith(promotion.Writer{}, in)
}

func (e *env) batchWith(w promotion.Writer, in promotion.BatchInput) (promotion.Batch, error) {
	var b promotion.Batch
	err := e.app(func(tx pgx.Tx) error {
		var err error
		b, err = w.CreateBatch(e.t.Context(), tx, e.actor(), in)
		return err //nolint:wrapcheck // test
	})
	return b, err
}

type batchCoupon struct {
	code, name, kind string
	value, minSub    int64
	maxUses, used    int32
	phone            *string
	channels         []string
}

func (e *env) batchCoupons(batchID uuid.UUID) []batchCoupon {
	e.t.Helper()
	var out []batchCoupon
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		rows, err := tx.Query(e.t.Context(), `SELECT code::text, name, discount_kind, value, min_subtotal, max_uses,
			used_count, bound_phone, channels FROM promotion.coupons WHERE batch_id = $1 ORDER BY code`, batchID)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		out, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (batchCoupon, error) {
			var c batchCoupon
			err := r.Scan(&c.code, &c.name, &c.kind, &c.value, &c.minSub, &c.maxUses, &c.used, &c.phone, &c.channels)
			return c, err //nolint:wrapcheck // test
		})
		return err //nolint:wrapcheck // test
	})
	return out
}

func TestCreateBatch_Quantity(t *testing.T) {
	e := newEnv(t)
	b, err := e.batch(promotion.BatchInput{Name: "Đợt 500", Quantity: 500, Template: template()})
	if err != nil {
		t.Fatal(err)
	}
	if b.Quantity != 500 || b.Name != "Đợt 500" || b.Prefix != "" || b.Template.Value != 100000 ||
		b.Template.Name != "Quà sinh nhật" || !b.Template.ValidTo.Equal(template().ValidTo) || b.CreatedBy != e.user {
		t.Fatalf("đợt: %+v", b)
	}
	cs := e.batchCoupons(b.ID)
	if len(cs) != 500 {
		t.Fatalf("500 mã: %d", len(cs))
	}
	seen := map[string]bool{}
	for _, c := range cs {
		if !generatedCode.MatchString(c.code) || seen[c.code] {
			t.Fatalf("mã %q sai dạng hay trùng", c.code)
		}
		seen[c.code] = true
		if c.maxUses != 1 || c.used != 0 || c.phone != nil || c.kind != promotion.KindFixed || c.value != 100000 ||
			c.minSub != 500000 || c.name != "Quà sinh nhật" || !slices.Equal(c.channels, []string{"manual"}) {
			t.Fatalf("điều khoản theo mẫu, một lượt: %+v", c)
		}
	}
	var got promotion.Batch
	if err := e.app(func(tx pgx.Tx) error {
		got, err = promotion.GetBatch(t.Context(), tx, b.ID)
		return err //nolint:wrapcheck // test
	}); err != nil || got.ID != b.ID || got.Quantity != 500 || got.Template.MinSubtotal != 500000 {
		t.Fatalf("GetBatch: %v %+v", err, got)
	}
	if err := e.app(func(tx pgx.Tx) error {
		_, err := promotion.GetBatch(t.Context(), tx, uuid.New())
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, promotion.ErrNotFound) {
		t.Fatalf("đợt không có: %v", err)
	}
}

// Đợt vượt một lô 1.000 dòng, có tiền tố.
func TestCreateBatch_ChunksAndPrefix(t *testing.T) {
	e := newEnv(t)
	b, err := e.batch(promotion.BatchInput{Name: "Đợt lớn", Prefix: "TET", Quantity: 2001, Template: template()})
	if err != nil {
		t.Fatal(err)
	}
	cs := e.batchCoupons(b.ID)
	re := regexp.MustCompile(`^TET-[A-HJ-NP-Z2-9]{8}$`)
	if len(cs) != 2001 || b.Prefix != "TET" {
		t.Fatalf("2001 mã: %d", len(cs))
	}
	for _, c := range cs {
		if !re.MatchString(c.code) {
			t.Fatalf("mã có tiền tố: %q", c.code)
		}
	}
}

func TestCreateBatch_BoundPhones(t *testing.T) {
	e := newEnv(t)
	phones := []string{"0901000001", "+84901000002", "84 901 000 003"}
	b, err := e.batch(promotion.BatchInput{Name: "Sinh nhật", Quantity: 3, Template: template(), BoundPhones: phones})
	if err != nil {
		t.Fatal(err)
	}
	cs := e.batchCoupons(b.ID)
	var got []string
	for _, c := range cs {
		if c.phone == nil || c.maxUses != 1 {
			t.Fatalf("mã gắn SĐT, một lượt: %+v", c)
		}
		got = append(got, *c.phone)
	}
	slices.Sort(got)
	if !slices.Equal(got, []string{"+84901000001", "+84901000002", "+84901000003"}) {
		t.Fatalf("mỗi SĐT đúng một mã: %v", got)
	}
}

func TestCreateBatch_Invalid(t *testing.T) {
	e := newEnv(t)
	tpl := template()
	bad := tpl
	bad.Value = 0
	noUse, manyUses := tpl, tpl
	noUse.MaxUses, manyUses.MaxUses = ptr(int32(0)), ptr(int32(1000001))
	manyCodes := make([]string, 10001)
	for i := range manyCodes {
		manyCodes[i] = fmt.Sprintf("NHIEU%05d", i)
	}
	cases := []struct {
		name string
		in   promotion.BatchInput
		want error
	}{
		{"số lượng 0", promotion.BatchInput{Name: "x", Quantity: 0, Template: tpl}, promotion.ErrInvalidInput},
		{"tên rỗng", promotion.BatchInput{Name: " ", Quantity: 1, Template: tpl}, promotion.ErrInvalidInput},
		{"tiền tố thường", promotion.BatchInput{Name: "x", Prefix: "tet", Quantity: 1, Template: tpl}, promotion.ErrInvalidInput},
		{"mỗi mã 0 lần", promotion.BatchInput{Name: "x", Quantity: 1, Template: noUse}, promotion.ErrInvalidInput},
		{"mỗi mã quá 1.000.000 lần", promotion.BatchInput{Name: "x", Quantity: 1, Template: manyUses}, promotion.ErrInvalidInput},
		{"tự nhập quá 10.000 mã", promotion.BatchInput{Name: "x", Codes: manyCodes, Template: tpl}, promotion.ErrInvalidInput},
		{"mã tự nhập có dấu cách", promotion.BatchInput{Name: "x", Codes: []string{"TET 01"}, Template: tpl}, promotion.ErrInvalidInput},
		{"mã tự nhập quá ngắn", promotion.BatchInput{Name: "x", Codes: []string{"AB"}, Template: tpl}, promotion.ErrInvalidInput},
		{"tự nhập kèm tiền tố", promotion.BatchInput{
			Name: "x", Prefix: "TET", Codes: []string{"TET-01"}, Template: tpl,
		}, promotion.ErrInvalidInput},
		{"tự nhập kèm SĐT", promotion.BatchInput{
			Name: "x", Codes: []string{"TET-01"}, Template: tpl, BoundPhones: []string{"0901000001"},
		}, promotion.ErrInvalidInput},
		{"tự nhập, số lượng khác số mã", promotion.BatchInput{
			Name: "x", Quantity: 2, Codes: []string{"TET-01"}, Template: tpl,
		}, promotion.ErrInvalidInput},
		{"mẫu sai", promotion.BatchInput{Name: "x", Quantity: 1, Template: bad}, promotion.ErrInvalidInput},
		{"số lượng khác số SĐT", promotion.BatchInput{
			Name: "x", Quantity: 2, Template: tpl,
			BoundPhones: []string{"0901000001"},
		}, promotion.ErrInvalidInput},
		{"SĐT trùng sau chuẩn hóa", promotion.BatchInput{
			Name: "x", Quantity: 2, Template: tpl,
			BoundPhones: []string{"0901000001", "+84901000001"},
		}, promotion.ErrInvalidInput},
		{
			"SĐT sai",
			promotion.BatchInput{Name: "x", Quantity: 1, Template: tpl, BoundPhones: []string{"123"}},
			customer.ErrInvalidPhone,
		},
	}
	for _, c := range cases {
		if _, err := e.batch(c.in); !errors.Is(err, c.want) {
			t.Errorf("%s: %v", c.name, err)
		}
	}
	if n := e.count(`SELECT count(*) FROM promotion.coupon_batches`); n != 0 {
		t.Fatalf("đợt sai không được ghi: %d", n)
	}
}

// Mã sinh trùng mã có sẵn: chỉ mã trùng được sinh lại; đủ số lượng.
func TestCreateBatch_RegeneratesTaken(t *testing.T) {
	e := newEnv(t)
	if _, err := e.create(sale10("TAKEN234")); err != nil {
		t.Fatal(err)
	}
	next := []string{"TAKEN234", "AAAA2222", "TAKEN234", "BBBB3333"}
	calls := 0
	w := promotion.WithCodeGen(promotion.Writer{}, func(string) (string, error) {
		c := next[calls%len(next)]
		calls++
		return c, nil
	})
	b, err := e.batchWith(w, promotion.BatchInput{Name: "x", Quantity: 2, Template: template()})
	if err != nil {
		t.Fatal(err)
	}
	cs := e.batchCoupons(b.ID)
	if len(cs) != 2 || cs[0].code != "AAAA2222" || cs[1].code != "BBBB3333" {
		t.Fatalf("mã của đợt: %+v", cs)
	}
	always := promotion.WithCodeGen(promotion.Writer{}, func(string) (string, error) { return "TAKEN234", nil })
	if _, err := e.batchWith(always, promotion.BatchInput{Name: "x", Quantity: 1, Template: template()}); err == nil {
		t.Fatal("luôn trùng: phải lỗi")
	}
}

// Mỗi mã của đợt dùng được MaxUses lần; hủy một đơn trả lại lượt cho đúng mã đó.
func TestCreateBatch_MaxUses(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	tpl := template()
	tpl.MaxUses = ptr(int32(2))
	b, err := e.batch(promotion.BatchInput{Name: "Mỗi mã 2 lần", Quantity: 3, Template: tpl})
	if err != nil {
		t.Fatal(err)
	}
	if b.Template.MaxUses == nil || *b.Template.MaxUses != 2 {
		t.Fatalf("số lần của đợt: %v", b.Template.MaxUses)
	}
	cs := e.batchCoupons(b.ID)
	if len(cs) != 3 {
		t.Fatalf("3 mã: %d", len(cs))
	}
	for _, c := range cs {
		if c.maxUses != 2 {
			t.Fatalf("mỗi mã 2 lần: %+v", c)
		}
	}
	use := func(code string) (uuid.UUID, error) {
		cust := e.customer()
		id := e.order(cust)
		in := e.input(cust, 600000)
		in.Now = tpl.ValidFrom.Add(24 * time.Hour)
		_, err := e.redeem(code, id, in)
		return id, err
	}
	first, err := use(cs[0].code)
	if err != nil {
		t.Fatalf("lần 1: %v", err)
	}
	if _, err := use(cs[0].code); err != nil {
		t.Fatalf("lần 2: %v", err)
	}
	if _, err := use(cs[0].code); reason(err) != promotion.ReasonExhausted {
		t.Fatalf("lần 3 phải hết lượt: %v", err)
	}
	if _, err := use(cs[1].code); err != nil {
		t.Fatalf("mã khác của đợt còn đủ lượt: %v", err)
	}
	if ok, err := e.release(first, "cancelled"); err != nil || !ok {
		t.Fatalf("hủy đơn trả lượt: %v %v", ok, err)
	}
	if _, err := use(cs[0].code); err != nil {
		t.Fatalf("dùng lại sau khi hủy: %v", err)
	}
}

// Đợt tạo trước khi có số lần sử dụng: template thiếu max_uses đọc ra 1.
func TestCreateBatch_OldTemplate(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	var id uuid.UUID
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `INSERT INTO promotion.coupon_batches (tenant_id, name, quantity, template, created_by)
			VALUES (current_setting('app.tenant_id')::uuid, 'Đợt cũ', 1, '{"name":"Quà","discount_kind":"fixed","value":50000,
			"max_discount":null,"min_subtotal":0,"channels":[],"per_customer_limit":null,
			"valid_from":"2026-12-01T00:00:00Z","valid_to":"2027-01-01T00:00:00Z"}', $1) RETURNING id`, e.user).Scan(&id)
	})
	var got promotion.Batch
	if err := e.app(func(tx pgx.Tx) (err error) {
		got, err = promotion.GetBatch(t.Context(), tx, id)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if got.Template.MaxUses == nil || *got.Template.MaxUses != 1 || got.Template.Value != 50000 {
		t.Fatalf("mẫu cũ: %+v", got.Template)
	}
}

func takenCodes(err error) []string {
	if e, ok := errors.AsType[*promotion.CodesTakenError](err); ok {
		return e.Codes
	}
	return nil
}

func TestCreateBatch_Codes(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	in := promotion.BatchInput{Name: "Tự nhập", Codes: []string{"VIP-02", "vip-01"}, Template: template()}
	b, err := e.batch(in)
	if err != nil {
		t.Fatal(err)
	}
	cs := e.batchCoupons(b.ID)
	if b.Quantity != 2 || b.Prefix != "" || len(cs) != 2 || cs[0].code != "vip-01" || cs[1].code != "VIP-02" ||
		cs[0].maxUses != 1 || cs[0].value != 100000 || cs[0].phone != nil {
		t.Fatalf("đợt tự nhập: %+v %+v", b, cs)
	}
	if !slices.Equal(in.Codes, []string{"VIP-02", "vip-01"}) {
		t.Fatalf("đầu vào bị đổi: %v", in.Codes) // tx có thể chạy lại với cùng đầu vào
	}
	_, err = e.batch(promotion.BatchInput{Name: "Trùng", Codes: []string{"KM01", "KM02", "km01", "Km01"}, Template: template()})
	if !errors.Is(err, promotion.ErrCodeTaken) || !slices.Equal(takenCodes(err), []string{"km01"}) {
		t.Fatalf("trùng trong danh sách, khác hoa thường: %v %v", err, takenCodes(err))
	}
	if n := e.count(`SELECT count(*) FROM promotion.coupons`); n != 2 {
		t.Fatalf("danh sách trùng không tạo mã nào: %d", n)
	}
}

func TestCreateBatch_CodesTaken(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	if _, err := e.create(sale10("CO-SAN")); err != nil {
		t.Fatal(err)
	}
	_, err := e.batch(promotion.BatchInput{Name: "x", Codes: []string{"MOI-01", "co-san", "MOI-02"}, Template: template()})
	if !errors.Is(err, promotion.ErrCodeTaken) || !slices.Equal(takenCodes(err), []string{"co-san"}) {
		t.Fatalf("mã đã có: %v %v", err, takenCodes(err))
	}
	if strings.Contains(err.Error(), "co-san") {
		t.Fatalf("lỗi không nêu mã (vào log): %v", err)
	}
	if n := e.count(`SELECT count(*) FROM promotion.coupons`); n != 1 {
		t.Fatalf("không mã nào được tạo: %d", n)
	}
	if n := e.count(`SELECT count(*) FROM promotion.coupon_batches`); n != 0 {
		t.Fatalf("không đợt nào được tạo: %d", n)
	}
	// Trùng nhiều: chỉ kê 20 mã đầu theo thứ tự nhập.
	codes := make([]string, 1100)
	for i := range codes {
		codes[i] = fmt.Sprintf("LO-%04d", len(codes)-i)
	}
	if _, err := e.batch(promotion.BatchInput{Name: "Lô", Codes: codes, Template: template()}); err != nil {
		t.Fatal(err)
	}
	_, err = e.batch(promotion.BatchInput{Name: "Lô lại", Codes: codes, Template: template()})
	if !slices.Equal(takenCodes(err), codes[:20]) {
		t.Fatalf("20 mã trùng đầu: %v %v", err, takenCodes(err))
	}
}

// Hai người cùng lưu một danh sách, thứ tự ngược nhau: một người được, người kia nhận code_taken, không deadlock.
func TestCreateBatch_CodesConcurrent(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	codes := make([]string, 2500)
	for i := range codes {
		codes[i] = fmt.Sprintf("SONG-%04d", i)
	}
	back := slices.Clone(codes)
	slices.Reverse(back)
	errs := make([]error, 2)
	var wg sync.WaitGroup
	for i, list := range [][]string{codes, back} {
		wg.Go(func() {
			_, errs[i] = e.batch(promotion.BatchInput{Name: "x", Codes: list, Template: template()})
		})
	}
	wg.Wait()
	if errs[0] != nil {
		errs[0], errs[1] = errs[1], errs[0]
	}
	if errs[0] != nil || !errors.Is(errs[1], promotion.ErrCodeTaken) {
		t.Fatalf("một được, một trùng: %v | %v", errs[0], errs[1])
	}
	if n := e.count(`SELECT count(*) FROM promotion.coupons`); n != len(codes) {
		t.Fatalf("đủ mã của một đợt: %d", n)
	}
}

func TestCreateBatch_Limit(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	if _, err := e.batch(promotion.BatchInput{Name: "x", Quantity: 20001, Template: template()}); !errors.Is(err, promotion.ErrInvalidInput) {
		t.Fatalf("20.001 mã: %v", err)
	}
	b, err := e.batch(promotion.BatchInput{Name: "x", Quantity: 20000, Template: template()})
	if err != nil {
		t.Fatal(err)
	}
	if n := e.count(`SELECT count(*) FROM promotion.coupons WHERE batch_id = $1`, b.ID); n != 20000 {
		t.Fatalf("20.000 mã: %d", n)
	}
}
