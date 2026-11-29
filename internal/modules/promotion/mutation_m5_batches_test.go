package promotion_test

// Test bắt đột biến còn sống (gremlins, M5) của webbatches.go và birthday_run.go.

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Lô đã có cùng tên, khác đúng một điều: tên mẫu (Template.Name) → ErrBatchConflict (sameTemplate so tên mẫu dù mọi
// điều khoản khác bằng nhau).
func TestMutM5Batch_TemplateNameOnly(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	if _, err := e.ensure(birthdayInput("Lô tên mẫu", 2)); err != nil {
		t.Fatal(err)
	}
	other := birthdayInput("Lô tên mẫu", 2)
	other.Template.Name = "Quà khác"
	if _, err := e.ensure(other); !errors.Is(err, promotion.ErrBatchConflict) {
		t.Fatalf("khác tên mẫu: %v", err)
	}
}

// Lô 1 mã gắn SĐT; gọi lại cùng tên, cùng điều khoản nhưng không SĐT → ErrBatchConflict (lô có SĐT không phải lô
// không SĐT, kể cả khi chỉ một mã).
func TestMutM5Batch_PhoneBatchCalledWithoutPhones(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	in := birthdayInput("Lô một SĐT", 1)
	in.BoundPhones = []string{"0901000001"}
	if _, err := e.ensure(in); err != nil {
		t.Fatal(err)
	}
	if _, err := e.ensure(birthdayInput("Lô một SĐT", 1)); !errors.Is(err, promotion.ErrBatchConflict) {
		t.Fatalf("gọi lại không SĐT: %v", err)
	}
}

// Trùng tên khi đặt purpose mà đọc lại không thấy lô (transaction REPEATABLE READ chụp ảnh trước khi lô kia commit) →
// ErrNotFound, không trả lô rỗng không lỗi.
func TestMutM5Batch_NameTakenButNotVisible(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	var got promotion.Batch
	var codes []string
	err := tenancy.WithTenant(t.Context(), e.staff.App, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), `SELECT count(*) FROM promotion.coupon_batches`); err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err := e.ensure(birthdayInput("Lô ẩn", 2)); err != nil {
			t.Fatalf("lô của transaction kia: %v", err)
		}
		var err error
		got, codes, _, err = promotion.Writer{}.EnsureWebBatch(t.Context(), tx, birthdayInput("Lô ẩn", 2), e.actor())
		return err //nolint:wrapcheck // test
	}, db.TxOptions{IsoLevel: pgx.RepeatableRead})
	if !errors.Is(err, promotion.ErrNotFound) {
		t.Fatalf("đọc lại không thấy: %v, lô %+v, mã %v", err, got, codes)
	}
}

// Nhập đúng 1 mã → nhập được (giới hạn dưới là 1 mục).
func TestMutM5Batch_ImportOneItem(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	now := time.Now()
	r, err := e.importCoupons([]promotion.ImportItem{{
		Code: "MOTMA1", DiscountKind: promotion.KindFixed, Value: 20000, ValidFrom: now, ValidTo: now.Add(time.Hour),
	}})
	if err != nil || r.Inserted != 1 {
		t.Fatalf("1 mục: %+v %v", r, err)
	}
}

// Lô nhập ghi điều khoản của mã đầu tiên của lô (hai mã khác giá trị → mẫu lô theo mã đầu).
func TestMutM5Batch_ImportBatchTemplateFromFirst(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	now := time.Now().Truncate(time.Second)
	items := []promotion.ImportItem{
		{
			Code: "DAU001", DiscountKind: promotion.KindFixed, Value: 20000, MinSubtotal: 100000, ValidFrom: now,
			ValidTo: now.Add(time.Hour), BatchName: "Lô hai giá",
		},
		{
			Code: "SAU001", DiscountKind: promotion.KindPercent, Value: 10, MaxDiscount: 50000, ValidFrom: now,
			ValidTo: now.Add(2 * time.Hour), BatchName: "Lô hai giá",
		},
	}
	if _, err := e.importCoupons(items); err != nil {
		t.Fatal(err)
	}
	var bs []promotion.Batch
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		bs, _, err = promotion.ListBatches(t.Context(), tx, promotion.PurposeImported, nil, 50)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if len(bs) != 1 {
		t.Fatalf("%d lô", len(bs))
	}
	tp := bs[0].Template
	if tp.DiscountKind != promotion.KindFixed || tp.Value != 20000 || tp.MaxDiscount != nil || tp.MinSubtotal != 100000 ||
		!tp.ValidFrom.Equal(now) || !tp.ValidTo.Equal(now.Add(time.Hour)) {
		t.Fatalf("mẫu lô: %+v", tp)
	}
}

// Nhập lại mã đã có, khác đúng một điều khoản (loại cùng giá trị lưu, giá trị, trần, đơn tối thiểu, ngày bắt đầu) →
// mỗi mã là Conflicts, không Skipped.
func TestMutM5Batch_ImportConflictOneTerm(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	now := time.Now().Truncate(time.Second)
	fixed := func(code string) promotion.ImportItem {
		return promotion.ImportItem{
			Code: code, DiscountKind: promotion.KindFixed, Value: 10000, MinSubtotal: 100000, ValidFrom: now,
			ValidTo: now.Add(48 * time.Hour),
		}
	}
	pct := func(code string) promotion.ImportItem {
		it := fixed(code)
		it.DiscountKind, it.Value, it.MaxDiscount = promotion.KindPercent, 10, 50000
		return it
	}
	base := []promotion.ImportItem{fixed("LOAI01"), fixed("GIA001"), pct("TRAN01"), fixed("TOITHIEU1"), fixed("BATDAU1")}
	if r, err := e.importCoupons(base); err != nil || r.Inserted != 5 {
		t.Fatalf("nhập gốc: %+v %v", r, err)
	}
	kind := fixed("LOAI01")
	kind.DiscountKind, kind.Value = promotion.KindPercent, 100 // 100% → 10.000 phần vạn = giá trị lưu của mã gốc
	value := fixed("GIA001")
	value.Value = 20000
	maxd := pct("TRAN01")
	maxd.MaxDiscount = 60000
	minSub := fixed("TOITHIEU1")
	minSub.MinSubtotal = 200000
	from := fixed("BATDAU1")
	from.ValidFrom = now.Add(time.Hour)
	variants := []promotion.ImportItem{kind, value, maxd, minSub, from}
	r, err := e.importCoupons(variants)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"LOAI01", "GIA001", "TRAN01", "TOITHIEU1", "BATDAU1"}
	if r.Inserted != 0 || r.Skipped != 0 || !slices.Equal(r.Conflicts, want) {
		t.Fatalf("báo cáo: %+v", r)
	}
	if again, err := e.importCoupons(base); err != nil || again.Skipped != 5 || len(again.Conflicts) != 0 {
		t.Fatalf("nhập lại đúng điều khoản: %+v %v", again, err)
	}
}

// Đúng limit đợt → một trang, không con trỏ trang sau.
func TestMutM5Batch_ListExactlyLimit(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	for _, n := range []string{"Đủ trang 1", "Đủ trang 2"} {
		if _, err := e.ensure(birthdayInput(n, 1)); err != nil {
			t.Fatal(err)
		}
	}
	var bs []promotion.Batch
	var next *uuid.UUID
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		bs, next, err = promotion.ListBatches(t.Context(), tx, promotion.PurposeBirthday, nil, 2)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if len(bs) != 2 || next != nil {
		t.Fatalf("%d đợt, con trỏ %v", len(bs), next)
	}
}

// Luật ngày ở biên: 0:00 giờ Việt Nam đúng ngày phát (cả trước 1970); 29/2 năm 2100 (không nhuận) và 2000 (nhuận);
// 29/3 không bị coi như 29/2.
func TestMutM5Batch_BirthdayDateEdges(t *testing.T) {
	t.Parallel()
	s := giftSettings() // trước 7 ngày, hạn 14 ngày, đăng ký trước 30 ngày
	at := func(y int, m time.Month, d, h int) time.Time { return time.Date(y, m, d, h, 0, 0, 0, vn) }
	for _, c := range []struct {
		name               string
		day, month         int
		saved, now         time.Time
		year               int
		validFrom, validTo time.Time
	}{
		{"0:00 ngày phát", 1, 12, at(2026, 1, 1, 10), at(2026, 11, 24, 0), 2026, at(2026, 11, 24, 0), at(2026, 12, 8, 0)},
		{"0:00 trước 1970", 1, 12, at(1969, 1, 1, 10), at(1969, 11, 24, 0), 1969, at(1969, 11, 24, 0), at(1969, 12, 8, 0)},
		{"29/2 năm 2100", 29, 2, at(2099, 1, 1, 10), at(2100, 2, 21, 10), 2100, at(2100, 2, 21, 0), at(2100, 3, 7, 0)},
		{"29/2 năm 2000", 29, 2, at(1999, 1, 1, 10), at(2000, 2, 22, 10), 2000, at(2000, 2, 22, 0), at(2000, 3, 7, 0)},
		{"29/3", 29, 3, at(2025, 1, 1, 10), at(2026, 3, 22, 10), 2026, at(2026, 3, 22, 0), at(2026, 4, 5, 0)},
	} {
		g, ok := promotion.DueGift(c.day, c.month, c.saved, c.now, s)
		if !ok || g.Year != c.year || !g.ValidFrom.Equal(c.validFrom) || !g.ValidTo.Equal(c.validTo) {
			t.Errorf("%s: %v %d %v %v", c.name, ok, g.Year, g.ValidFrom.In(vn), g.ValidTo.In(vn))
		}
	}
}

// Cài đặt đúng biên (mệnh giá 10.000 và 1.000.000, đơn 0 và 100.000.000, trước 0 và 30 ngày, hạn 1 và 60 ngày,
// đăng ký trước 0 và 120 ngày) → lưu được.
func TestMutM5Batch_SettingsBoundariesValid(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	version := 1
	for _, c := range []struct {
		name string
		edit func(*promotion.BirthdaySettings)
	}{
		{"mệnh giá 10.000", func(s *promotion.BirthdaySettings) { s.Amount = 10000 }},
		{"mệnh giá 1.000.000", func(s *promotion.BirthdaySettings) { s.Amount = 1000000 }},
		{"đơn 0", func(s *promotion.BirthdaySettings) { s.MinOrder = 0 }},
		{"đơn 100.000.000", func(s *promotion.BirthdaySettings) { s.MinOrder = 100000000 }},
		{"trước 0", func(s *promotion.BirthdaySettings) { s.DaysBefore = 0 }},
		{"trước 30", func(s *promotion.BirthdaySettings) { s.DaysBefore = 30 }},
		{"hạn 1", func(s *promotion.BirthdaySettings) { s.ValidDays = 1 }},
		{"hạn 60", func(s *promotion.BirthdaySettings) { s.ValidDays = 60 }},
		{"đăng ký 0", func(s *promotion.BirthdaySettings) { s.MinLeadDays = 0 }},
		{"đăng ký 120", func(s *promotion.BirthdaySettings) { s.MinLeadDays = 120 }},
	} {
		s := giftSettings()
		c.edit(&s)
		saved, err := e.saveGiftSettings(s, version)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		version = saved.Version
	}
}

// Tên lô quà sinh nhật ghi ngày cuối của hạn (ValidTo − 1 ngày): sinh nhật 28/11, phát 24/11 → hạn hết 4/12/2026.
func TestMutM5Batch_BirthdayBatchName(t *testing.T) {
	t.Parallel()
	e := newGiftEnv(t)
	e.seedBirthday(&bdCustomer{phone: "0913000001", day: 28, month: 11, savedAgo: 60 * 24 * time.Hour, delivered: 1})
	r, err := e.runGifts(promotion.BirthdayTriggerManual, bdNow())
	if err != nil || r.Given != 1 {
		t.Fatalf("lượt phát: %+v %v", r, err)
	}
	if n := e.count(`SELECT count(*) FROM promotion.coupon_batches
		WHERE name LIKE 'Quà sinh nhật 24/11/2026 – hạn 4/12/2026 · %'`); n != 1 {
		t.Fatalf("tên lô: %d", n)
	}
}

// Hai hồ sơ (hai khách) cùng SĐT, cùng hạn → chỉ một quà (SĐT đã có trong nhóm thì bỏ), lô không bị từ chối.
func TestMutM5Batch_BirthdaySamePhoneOnce(t *testing.T) {
	t.Parallel()
	e := newGiftEnv(t)
	cs := []*bdCustomer{
		{phone: "0913000001", day: 28, month: 11, savedAgo: 60 * 24 * time.Hour, delivered: 1},
		{phone: "0913000002", day: 28, month: 11, savedAgo: 60 * 24 * time.Hour, delivered: 1},
		{phone: "0913000003", day: 28, month: 11, savedAgo: 60 * 24 * time.Hour, delivered: 1},
	}
	for _, c := range cs {
		e.seedBirthday(c)
	}
	// Khách thứ hai theo thứ tự đọc (customer_id tăng dần) mang SĐT của khách đầu; khách cuối SĐT riêng vẫn được phát
	// (birthday_run.go:341: trùng SĐT bỏ qua một khách, không dừng cả lượt).
	slices.SortFunc(cs, func(a, b *bdCustomer) int { return strings.Compare(a.customerID.String(), b.customerID.String()) })
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE customer.birthday_profiles
			SET phone = (SELECT phone FROM customer.birthday_profiles WHERE customer_id = $2) WHERE customer_id = $1`,
			cs[1].customerID, cs[0].customerID)
		return err //nolint:wrapcheck // test
	})
	r, err := e.runGifts(promotion.BirthdayTriggerManual, bdNow())
	if err != nil || r.Given != 2 || r.Failed != 0 {
		t.Fatalf("lượt phát: %+v %v; muốn 2 quà (một SĐT trùng bỏ qua)", r, err)
	}
}

// 5.001 khách cùng hạn → lượt này phát đúng 5.000 (trần một lô), lượt sau phát người còn lại.
func TestMutM5Batch_BirthdayGroupCap(t *testing.T) {
	t.Parallel()
	e := newGiftEnv(t)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `WITH c AS (
			INSERT INTO customer.customers (id, tenant_id, root_id, full_name)
			SELECT u, $1, u, 'Khách' FROM (SELECT uuidv7() AS u FROM generate_series(1, 5001)) AS s
			RETURNING id)
			INSERT INTO customer.birthday_profiles (tenant_id, customer_id, phone, day, month, stop_token, source,
			    legacy_delivered, created_at)
			SELECT $1, c.id, '+8491' || lpad((row_number() OVER (ORDER BY c.id))::text, 7, '0'), 28, 11,
			       md5(c.id::text), 'staff', true, $2
			FROM c`, e.tenant, bdNow().Add(-60*24*time.Hour))
		return err //nolint:wrapcheck // test
	})
	r, err := e.runGifts(promotion.BirthdayTriggerManual, bdNow())
	if err != nil || r.Given != 5000 || r.Failed != 0 {
		t.Fatalf("lượt 1: %+v %v", r, err)
	}
	r, err = e.runGifts(promotion.BirthdayTriggerManual, bdNow().Add(time.Hour))
	if err != nil || r.Given != 1 || r.Failed != 0 {
		t.Fatalf("lượt 2: %+v %v", r, err)
	}
}
