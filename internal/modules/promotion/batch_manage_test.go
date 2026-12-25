package promotion_test

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/testkit"
)

func (e *env) updateBatch(id uuid.UUID, version int64, p promotion.BatchPatch) (promotion.BatchChange, error) {
	var ch promotion.BatchChange
	err := e.app(func(tx pgx.Tx) error {
		var err error
		ch, err = promotion.Writer{}.UpdateBatch(e.t.Context(), tx, e.actor(), id, version, p)
		return err //nolint:wrapcheck // test
	})
	return ch, err
}

func (e *env) deleteBatch(id uuid.UUID, version int64) error {
	return e.app(func(tx pgx.Tx) error {
		_, err := promotion.Writer{}.DeleteBatch(e.t.Context(), tx, e.actor(), id, version)
		return err //nolint:wrapcheck // test
	})
}

func (e *env) getBatch(id uuid.UUID) promotion.Batch {
	e.t.Helper()
	var b promotion.Batch
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		b, err = promotion.GetBatch(e.t.Context(), tx, id)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return b
}

// typedBatch tạo đợt gồm đúng các mã codes, mỗi mã dùng 2 lần.
func (e *env) typedBatch(codes ...string) promotion.Batch {
	e.t.Helper()
	tpl := template()
	tpl.MaxUses = ptr(int32(2))
	b, err := e.batch(promotion.BatchInput{Name: "Đợt thử", Codes: codes, Template: tpl})
	if err != nil {
		e.t.Fatal(err)
	}
	return b
}

func (e *env) couponID(code string) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT id FROM promotion.coupons WHERE code = $1::text::citext`, code).Scan(&id)
	})
	return id
}

// useAt dùng mã code cho một đơn mới của khách mới lúc now; trả đơn.
func (e *env) useAt(code string, now time.Time) (uuid.UUID, error) {
	e.t.Helper()
	cust := e.customer()
	id := e.order(cust)
	in := e.input(cust, 600000)
	in.Now = now
	_, err := e.redeem(code, id, in)
	return id, err
}

func midTerm() time.Time { return template().ValidFrom.Add(24 * time.Hour) }

func (e *env) mustUse(code string) uuid.UUID {
	e.t.Helper()
	id, err := e.useAt(code, midTerm())
	if err != nil {
		e.t.Fatalf("dùng %s: %v", code, err)
	}
	return id
}

// Chưa mã nào dùng: sửa mọi ô, ghi xuống từng mã; bỏ trần giảm bằng con trỏ tới nil.
func TestUpdateBatch_AllFields(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("SUA-01", "SUA-02")
	if b.Status != promotion.StatusActive || b.Version != 1 {
		t.Fatalf("đợt mới: %+v", b)
	}
	from, to := b.Template.ValidFrom.Add(time.Hour), b.Template.ValidTo.Add(48*time.Hour)
	limit := ptr(int64(70000))
	ch, err := e.updateBatch(b.ID, 1, promotion.BatchPatch{
		Name: ptr("  Tên mới "), DiscountKind: ptr(promotion.KindPercent), Value: ptr(int64(1500)), MaxDiscount: &limit,
		MinSubtotal: ptr(int64(300000)), ValidFrom: &from, ValidTo: &to, MaxUses: ptr(int32(9)),
	})
	if err != nil {
		t.Fatal(err)
	}
	if ch.Before.Name != "Đợt thử" || ch.After.Version != 2 || ch.After.Name != "Tên mới" {
		t.Fatalf("trước, sau: %+v", ch)
	}
	got := e.getBatch(b.ID).Template
	if got.Name != "Tên mới" || got.DiscountKind != promotion.KindPercent || got.Value != 1500 || got.MaxDiscount == nil ||
		*got.MaxDiscount != 70000 || got.MinSubtotal != 300000 || !got.ValidFrom.Equal(from) || !got.ValidTo.Equal(to) ||
		*got.MaxUses != 9 {
		t.Fatalf("mẫu của đợt: %+v", got)
	}
	for _, code := range []string{"SUA-01", "SUA-02"} {
		c := e.get(e.couponID(code))
		if c.Name != "Tên mới" || c.DiscountKind != promotion.KindPercent || c.Value != 1500 || c.MaxDiscount == nil ||
			*c.MaxDiscount != 70000 || c.MinSubtotal != 300000 || !c.ValidFrom.Equal(from) || !c.ValidTo.Equal(to) ||
			*c.MaxUses != 9 || c.Version != 2 {
			t.Fatalf("mã %s: %+v", code, c)
		}
	}
	if n := e.count(`SELECT count(*) FROM promotion.coupon_batches WHERE id = $1 AND valid_from = $2 AND valid_to = $3`,
		b.ID, from, to); n != 1 {
		t.Fatal("cột valid_from, valid_to của đợt chưa đổi theo")
	}
	var none *int64
	if _, err := e.updateBatch(b.ID, 2, promotion.BatchPatch{MaxDiscount: &none}); err != nil {
		t.Fatal(err)
	}
	if c := e.get(e.couponID("SUA-01")); c.MaxDiscount != nil || e.getBatch(b.ID).Template.MaxDiscount != nil {
		t.Fatalf("bỏ trần: %+v", c)
	}
}

// Ô nhân viên đã sửa riêng ở một mã giữ nguyên khi đợt đổi ô khác.
func TestUpdateBatch_KeepsOwnTerms(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("RIENG-01", "RIENG-02")
	own := e.couponID("RIENG-01")
	if _, err := e.update(own, 1, promotion.CouponPatch{Value: ptr(int64(33000))}); err != nil {
		t.Fatal(err)
	}
	if _, err := e.updateBatch(b.ID, 1, promotion.BatchPatch{MaxUses: ptr(int32(5)), Value: ptr(b.Template.Value)}); err != nil {
		t.Fatal(err)
	}
	if c := e.get(own); c.Value != 33000 || *c.MaxUses != 5 {
		t.Fatalf("mã sửa riêng: %+v", c)
	}
}

func TestUpdateBatch_Invalid(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("SAI-01", "SAI-02")
	// Mã sửa riêng bắt đầu muộn hơn: hạn cuối mới của đợt không được trước ngày đó.
	late := b.Template.ValidFrom.Add(10 * 24 * time.Hour)
	if _, err := e.update(e.couponID("SAI-01"), 1, promotion.CouponPatch{ValidFrom: &late}); err != nil {
		t.Fatal(err)
	}
	zero := ptr(int64(0))
	for name, p := range map[string]promotion.BatchPatch{
		"tên trống":              {Name: ptr("  ")},
		"trạng thái lạ":          {Status: ptr("paused")},
		"giá trị 0":              {Value: ptr(int64(0))},
		"trần 0":                 {MaxDiscount: &zero},
		"phần trăm quá 100":      {DiscountKind: ptr(promotion.KindPercent)},
		"hạn ngược":              {ValidTo: ptr(b.Template.ValidFrom)},
		"0 lần":                  {MaxUses: ptr(int32(0))},
		"quá 1.000.000 lần":      {MaxUses: ptr(int32(1000001))},
		"trước ngày của mã lẻ":   {ValidTo: ptr(late.Add(-time.Hour))},
		"đúng lúc mã lẻ bắt đầu": {ValidTo: ptr(late)},
	} {
		if _, err := e.updateBatch(b.ID, 1, p); !errors.Is(err, promotion.ErrInvalidInput) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if got := e.getBatch(b.ID); got.Version != 1 {
		t.Fatalf("đợt không được đổi: %+v", got)
	}
}

// Đã có mã dùng (kể cả đã trả lượt): chỉ tên, hạn cuối, số lần, trạng thái; gửi lại đúng giá trị cũ của ô khóa thì nhận.
func TestUpdateBatch_LockedAfterUse(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("KHOA-01", "KHOA-02")
	orderID := e.mustUse("KHOA-01")
	limit := ptr(int64(1000))
	locked := map[string]promotion.BatchPatch{
		"mức giảm":      {Value: ptr(int64(1))},
		"loại giảm":     {DiscountKind: ptr(promotion.KindPercent), Value: ptr(int64(100))},
		"trần":          {MaxDiscount: &limit},
		"đơn tối thiểu": {MinSubtotal: ptr(int64(1))},
		"ngày bắt đầu":  {ValidFrom: ptr(b.Template.ValidFrom.Add(-time.Hour))},
	}
	try := func(step string) {
		t.Helper()
		for name, p := range locked {
			if _, err := e.updateBatch(b.ID, 1, p); !errors.Is(err, promotion.ErrCouponLockedAfterUse) {
				t.Errorf("%s, %s: %v", step, name, err)
			}
		}
	}
	try("đang dùng")
	if ok, err := e.release(orderID, "cancelled"); err != nil || !ok {
		t.Fatalf("trả lượt: %v %v", ok, err)
	}
	try("đã trả lượt")
	ch, err := e.updateBatch(b.ID, 1, promotion.BatchPatch{
		Name: ptr("Đổi tên"), ValidTo: ptr(b.Template.ValidTo.Add(time.Hour)), MaxUses: ptr(int32(7)),
		Status: ptr(promotion.StatusDisabled), Value: ptr(b.Template.Value), ValidFrom: ptr(b.Template.ValidFrom),
	})
	if err != nil || ch.After.Status != promotion.StatusDisabled || *ch.After.Template.MaxUses != 7 {
		t.Fatalf("ô không khóa: %v %+v", err, ch.After)
	}
}

func TestUpdateBatch_MaxUsesBelowUsed(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("LUOT-01", "LUOT-02")
	e.mustUse("LUOT-02")
	e.mustUse("LUOT-02")
	if _, err := e.updateBatch(b.ID, 1, promotion.BatchPatch{MaxUses: ptr(int32(1))}); !errors.Is(err, promotion.ErrMaxUsesBelowUsed) {
		t.Fatalf("dưới số đã dùng của một mã: %v", err)
	}
	if _, err := e.updateBatch(b.ID, 1, promotion.BatchPatch{MaxUses: ptr(int32(3))}); err != nil {
		t.Fatal(err)
	}
	e.mustUse("LUOT-02")
}

// Đã dùng, đã hết hạn: kéo hạn cuối → mã dùng được tiếp.
func TestUpdateBatch_ExtendAfterUse(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("HAN-01")
	e.mustUse("HAN-01")
	after := b.Template.ValidTo.Add(time.Hour)
	if _, err := e.useAt("HAN-01", after); reason(err) != promotion.ReasonExpired {
		t.Fatalf("hết hạn: %v", err)
	}
	if _, err := e.updateBatch(b.ID, 1, promotion.BatchPatch{ValidTo: ptr(after.Add(time.Hour))}); err != nil {
		t.Fatal(err)
	}
	if _, err := e.useAt("HAN-01", after); err != nil {
		t.Fatalf("sau khi kéo hạn: %v", err)
	}
}

func TestUpdateBatch_Conflict(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("CU-01")
	if _, err := e.updateBatch(b.ID, 1, promotion.BatchPatch{Name: ptr("Lần 1")}); err != nil {
		t.Fatal(err)
	}
	if _, err := e.updateBatch(b.ID, 1, promotion.BatchPatch{Name: ptr("Lần 2")}); !errors.Is(err, promotion.ErrVersionConflict) {
		t.Fatalf("sửa bằng version cũ: %v", err)
	}
	if err := e.deleteBatch(b.ID, 1); !errors.Is(err, promotion.ErrVersionConflict) {
		t.Fatalf("xóa bằng version cũ: %v", err)
	}
	if _, err := e.updateBatch(uuid.New(), 1, promotion.BatchPatch{}); !errors.Is(err, promotion.ErrNotFound) {
		t.Fatalf("đợt không có: %v", err)
	}
	if got := e.getBatch(b.ID); got.Name != "Lần 1" || got.Version != 2 {
		t.Fatalf("giữ lần 1: %+v", got)
	}
}

// Tắt đợt đúng lúc nhiều khách đặt đơn: đơn nào cũng hoặc dùng được mã, hoặc thấy mã đã tắt; không deadlock, số đã dùng
// khớp số lượt; tắt xong thì không đơn nào dùng được nữa.
func TestBatchDisable_RaceWithRedeem(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	codes := []string{"DUA-01", "DUA-02", "DUA-03", "DUA-04"}
	b := e.typedBatch(codes...)
	const n = 8 // mỗi mã 2 lần: không đơn nào bị từ chối vì hết lượt
	orders, custs := e.ordersOfNewCustomers(n)
	errs := make([]error, n)
	var disableErr error
	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() {
			in := e.input(custs[i], 600000)
			in.Now = midTerm()
			_, errs[i] = e.redeem(codes[i%len(codes)], orders[i], in)
		})
	}
	wg.Go(func() {
		_, disableErr = e.updateBatch(b.ID, 1, promotion.BatchPatch{Status: ptr(promotion.StatusDisabled)})
	})
	wg.Wait()
	if disableErr != nil {
		t.Fatalf("tắt đợt: %v", disableErr)
	}
	used := 0
	for i, err := range errs {
		switch {
		case err == nil:
			used++
		case reason(err) != promotion.ReasonDisabled:
			t.Fatalf("đơn %d: %v", i, err)
		}
	}
	if got := e.count(`SELECT coalesce(sum(used_count), 0) FROM promotion.coupons WHERE batch_id = $1`, b.ID); got != used {
		t.Fatalf("đã dùng %d, mong %d", got, used)
	}
	if got := e.count(`SELECT count(*) FROM promotion.coupon_redemptions WHERE status = 'active'`); got != used {
		t.Fatalf("%d lượt, mong %d", got, used)
	}
	for _, c := range codes {
		if _, err := e.useAt(c, midTerm()); reason(err) != promotion.ReasonDisabled {
			t.Fatalf("sau khi tắt, mã %s: %v", c, err)
		}
	}
}

// Bật lại đợt chỉ bật mã do lần tắt đợt tắt; mã nhân viên tắt riêng, trước hay trong lúc đợt tắt, giữ nguyên tắt.
func TestBatchEnable_KeepsOwnDisabled(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("TAT-01", "TAT-02", "TAT-03")
	own, during := e.couponID("TAT-01"), e.couponID("TAT-02")
	off, on := ptr(promotion.StatusDisabled), ptr(promotion.StatusActive)
	set := func(id uuid.UUID, status *string) {
		t.Helper()
		if _, err := e.update(id, e.get(id).Version, promotion.CouponPatch{Status: status}); err != nil {
			t.Fatal(err)
		}
	}
	set(own, off)
	if _, err := e.updateBatch(b.ID, 1, promotion.BatchPatch{Status: off}); err != nil {
		t.Fatal(err)
	}
	if n := e.count(`SELECT count(*) FROM promotion.coupons WHERE batch_id = $1 AND status = 'disabled'`, b.ID); n != 3 {
		t.Fatalf("tắt cả đợt: %d mã tắt", n)
	}
	// Trong lúc đợt tắt, nhân viên bật rồi tắt riêng một mã: từ đây mã đó là tắt riêng.
	set(during, on)
	set(during, off)
	if _, err := e.updateBatch(b.ID, 2, promotion.BatchPatch{Status: off, Name: ptr("Tắt lần hai")}); err != nil {
		t.Fatal(err)
	}
	if _, err := e.updateBatch(b.ID, 3, promotion.BatchPatch{Status: on}); err != nil {
		t.Fatal(err)
	}
	for code, want := range map[string]string{
		"TAT-01": promotion.StatusDisabled, "TAT-02": promotion.StatusDisabled, "TAT-03": promotion.StatusActive,
	} {
		if c := e.get(e.couponID(code)); c.Status != want {
			t.Errorf("%s: %s, mong %s", code, c.Status, want)
		}
	}
	if got := e.getBatch(b.ID); got.Status != promotion.StatusActive {
		t.Fatalf("đợt: %s", got.Status)
	}
}

// Đợt tạo ở trạng thái tắt: chưa mã nào dùng được, bật đợt thì mọi mã dùng được. Mã lẻ tạo tắt cũng vậy.
func TestCreate_Disabled(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b, err := e.batch(promotion.BatchInput{
		Name: "Tạo tắt", Codes: []string{"NHAP-01", "NHAP-02"}, Template: template(), Status: promotion.StatusDisabled,
	})
	if err != nil || b.Status != promotion.StatusDisabled {
		t.Fatalf("tạo đợt tắt: %v %+v", err, b)
	}
	if _, err := e.useAt("NHAP-01", midTerm()); reason(err) != promotion.ReasonDisabled {
		t.Fatalf("đợt chưa bật: %v", err)
	}
	if _, err := e.updateBatch(b.ID, 1, promotion.BatchPatch{Status: ptr(promotion.StatusActive)}); err != nil {
		t.Fatal(err)
	}
	e.mustUse("NHAP-01")
	e.mustUse("NHAP-02")

	in := sale10("LE-TAT")
	in.Status = promotion.StatusDisabled
	if c, err := e.create(in); err != nil || c.Status != promotion.StatusDisabled {
		t.Fatalf("tạo mã lẻ tắt: %v %+v", err, c)
	}
	in.Code, in.Status = "LE-SAI", "paused"
	if _, err := e.create(in); !errors.Is(err, promotion.ErrInvalidInput) {
		t.Fatalf("trạng thái lạ của mã lẻ: %v", err)
	}
	if _, err := e.batch(promotion.BatchInput{Name: "x", Quantity: 1, Template: template(), Status: "paused"}); !errors.Is(err, promotion.ErrInvalidInput) {
		t.Fatalf("trạng thái lạ của đợt: %v", err)
	}
}

// Đợt do website tạo (quà sinh nhật, mã nhập): không sửa, không xóa được, dù version đúng.
func TestBatch_WebOwnedReadOnly(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	w, err := e.ensure(birthdayInput("Sinh nhật", 2))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.updateBatch(w.batch.ID, 1, promotion.BatchPatch{Status: ptr(promotion.StatusDisabled)}); !errors.Is(err, promotion.ErrBatchManagedByWebsite) {
		t.Fatalf("sửa: %v", err)
	}
	if err := e.deleteBatch(w.batch.ID, 1); !errors.Is(err, promotion.ErrBatchManagedByWebsite) {
		t.Fatalf("xóa: %v", err)
	}
	if n := e.count(`SELECT count(*) FROM promotion.coupons WHERE batch_id = $1 AND status = 'active'`, w.batch.ID); n != 2 {
		t.Fatalf("mã của website bị đổi: còn %d", n)
	}
}

func TestDeleteBatch(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("XOA-01", "XOA-02")
	keep := e.typedBatch("GIU-01")
	if err := e.deleteBatch(b.ID, 1); err != nil {
		t.Fatal(err)
	}
	if err := e.deleteBatch(b.ID, 1); !errors.Is(err, promotion.ErrNotFound) {
		t.Fatalf("xóa lần hai: %v", err)
	}
	if n := e.count(`SELECT count(*) FROM promotion.coupons`); n != 1 {
		t.Fatalf("chỉ còn mã của đợt khác: %d", n)
	}
	// Đã dùng, kể cả đã trả lượt: không xóa.
	orderID := e.mustUse("GIU-01")
	if err := e.deleteBatch(keep.ID, 1); !errors.Is(err, promotion.ErrCouponLockedAfterUse) {
		t.Fatalf("đợt đã dùng: %v", err)
	}
	if ok, err := e.release(orderID, "cancelled"); err != nil || !ok {
		t.Fatalf("trả lượt: %v %v", ok, err)
	}
	if err := e.deleteBatch(keep.ID, 1); !errors.Is(err, promotion.ErrCouponLockedAfterUse) {
		t.Fatalf("đợt từng dùng: %v", err)
	}
}

// Một mã đã trao cho khách: không xóa đợt, không mất mã nào.
func TestDeleteBatch_Given(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("TRAO-01", "TRAO-02")
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE promotion.coupons SET given_at = now() WHERE code = 'TRAO-02'`)
		return err //nolint:wrapcheck // test
	})
	if err := e.deleteBatch(b.ID, 1); !errors.Is(err, promotion.ErrCouponLockedAfterUse) {
		t.Fatalf("đợt có mã đã trao: %v", err)
	}
	if n := e.count(`SELECT count(*) FROM promotion.coupons WHERE batch_id = $1`, b.ID); n != 2 {
		t.Fatalf("còn đủ 2 mã: %d", n)
	}
}

func TestBatch_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	b := e.typedBatch("SHOP-A1")
	other := e.staff.Tenant(t, "B")
	a := promotion.Actor{TenantID: other, UserID: e.user}
	e.staff.Exec(t, other, func(tx pgx.Tx) error {
		if _, err := (promotion.Writer{}).UpdateBatch(t.Context(), tx, a, b.ID, 1, promotion.BatchPatch{Name: ptr("B")}); !errors.Is(err, promotion.ErrNotFound) {
			t.Errorf("tenant B sửa: %v", err)
		}
		if _, err := (promotion.Writer{}).DeleteBatch(t.Context(), tx, a, b.ID, 1); !errors.Is(err, promotion.ErrNotFound) {
			t.Errorf("tenant B xóa: %v", err)
		}
		return nil
	})
	if got := e.getBatch(b.ID); got.Name != "Đợt thử" || got.Version != 1 {
		t.Fatalf("đợt của A bị đổi: %+v", got)
	}
}

// Đợt lớn nhất: đo thời gian tắt, bật, sửa, xóa 20.000 mã (KM-2: quá 5 giây là phải dừng, báo lại).
func TestUpdateBatch_LargeTiming(t *testing.T) {
	e := newEnv(t)
	b, err := e.batch(promotion.BatchInput{Name: "Lớn", Quantity: 20000, Template: template()})
	if err != nil {
		t.Fatal(err)
	}
	step := func(name string, fn func() error) {
		t.Helper()
		start := time.Now()
		if err := fn(); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		took := time.Since(start)
		t.Logf("%s 20.000 mã: %s", name, took)
		if took > 5*time.Second {
			t.Errorf("%s 20.000 mã mất %s, quá 5 giây", name, took)
		}
	}
	patch := func(version int64, p promotion.BatchPatch) func() error {
		return func() error { _, err := e.updateBatch(b.ID, version, p); return err }
	}
	step("tắt", patch(1, promotion.BatchPatch{Status: ptr(promotion.StatusDisabled)}))
	step("bật", patch(2, promotion.BatchPatch{Status: ptr(promotion.StatusActive)}))
	step("sửa mức giảm", patch(3, promotion.BatchPatch{Value: ptr(int64(70000))}))
	if n := e.count(`SELECT count(*) FROM promotion.coupons WHERE batch_id = $1 AND value = 70000 AND status = 'active'`, b.ID); n != 20000 {
		t.Fatalf("%d mã đổi", n)
	}
	step("xóa", func() error { return e.deleteBatch(b.ID, 4) })
}

// Migration 0817 trên database đã có đợt: trạng thái bật, version 1, hạn lấy từ template; template thiếu hạn → để trống.
func TestMigration0817_ExistingBatches(t *testing.T) {
	t.Parallel()
	ownerURL, owner, tenant := databaseBefore(t, "0817")
	ctx := t.Context()
	testkit.InTenant(t, owner, tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `INSERT INTO promotion.coupon_batches (tenant_id, name, quantity, template, created_by)
			VALUES ($1, 'Có hạn', 1, '{"valid_from":"2026-12-01T00:00:00+07:00","valid_to":"2027-01-01T00:00:00+07:00"}', $2),
			       ($1, 'Thiếu hạn', 1, '{}', $2)`, tenant, uuid.New())
		return err //nolint:wrapcheck // test
	})
	if _, err := db.Migrate(ctx, ownerURL); err != nil {
		t.Fatalf("migrate 0817: %v", err)
	}
	testkit.InTenant(t, owner, tenant, func(tx pgx.Tx) error {
		var filled, empty int
		if err := tx.QueryRow(ctx, `SELECT
				count(*) FILTER (WHERE name = 'Có hạn' AND valid_from = '2026-12-01T00:00:00+07:00' AND valid_to = '2027-01-01T00:00:00+07:00'),
				count(*) FILTER (WHERE name = 'Thiếu hạn' AND valid_from IS NULL AND valid_to IS NULL)
			FROM promotion.coupon_batches WHERE status = 'active' AND version = 1`).Scan(&filled, &empty); err != nil {
			return err //nolint:wrapcheck // test
		}
		if filled != 1 || empty != 1 {
			t.Fatalf("sau 0817: có hạn %d, thiếu hạn %d", filled, empty)
		}
		return nil
	})
}
