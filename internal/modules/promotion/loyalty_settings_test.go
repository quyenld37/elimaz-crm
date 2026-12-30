package promotion_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

func loyaltyDefault() promotion.LoyaltySettings {
	return promotion.LoyaltySettings{EarnUnit: 10_000, RedeemValue: 100, MinRedeem: 100, MaxRedeemPct: 20}
}

// Chưa lưu: số chủ shop đã chốt, chương trình tắt, hai công tắc tắt, version 0.
func TestLoyaltySettings_Default(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	got, version := loadLoyalty(t, s, s.Tenant(t, "A"))
	if version != 0 || got != loyaltyDefault() {
		t.Errorf("chưa lưu: version %d, %+v", version, got)
	}
}

func TestLoyaltySettings_RoundTrip(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	want := promotion.LoyaltySettings{
		Enabled: true, EarnUnit: 20_000, RedeemValue: 500, MinRedeem: 10, MaxRedeemPct: 50,
		SkipDiscounted: true, SkipRedeemed: true,
	}
	if err := putLoyalty(t, s, a, 0, want); err != nil {
		t.Fatal(err)
	}
	if got, v := loadLoyalty(t, s, a); v != 1 || got != want {
		t.Errorf("sau khi ghi: version %d, %+v", v, got)
	}
	// Tắt lại: false phải được lưu, không bị mặc định đè.
	off := want
	off.Enabled, off.SkipDiscounted, off.SkipRedeemed = false, false, false
	if err := putLoyalty(t, s, a, 1, off); err != nil {
		t.Fatal(err)
	}
	if got, v := loadLoyalty(t, s, a); v != 2 || got != off {
		t.Errorf("sau khi tắt: version %d, %+v", v, got)
	}
}

// Người lưu sau với version cũ không đè được người trước.
func TestLoyaltySettings_Conflict(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	first := loyaltyDefault()
	first.MinRedeem = 7
	if err := putLoyalty(t, s, a, 0, first); err != nil {
		t.Fatal(err)
	}
	for _, version := range []int64{0, 2} {
		if err := putLoyalty(t, s, a, version, loyaltyDefault()); !errors.Is(err, promotion.ErrVersionConflict) {
			t.Errorf("version %d: %v", version, err)
		}
	}
	if got, v := loadLoyalty(t, s, a); v != 1 || got != first {
		t.Errorf("bị đè: version %d, %+v", v, got)
	}
}

// 0, âm, quá trần bị từ chối kèm tên ô và không ghi gì; đúng hai đầu khoảng được nhận.
func TestLoyaltySettings_Bounds(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	fields := []struct {
		name     string
		min, max int64
		set      func(*promotion.LoyaltySettings, int64)
	}{
		{"earnUnit", 1_000, 10_000_000, func(l *promotion.LoyaltySettings, v int64) { l.EarnUnit = v }},
		{"redeemValue", 1, 100_000, func(l *promotion.LoyaltySettings, v int64) { l.RedeemValue = v }},
		{"minRedeem", 1, 1_000_000, func(l *promotion.LoyaltySettings, v int64) { l.MinRedeem = int(v) }},
		{"maxRedeemPct", 1, 100, func(l *promotion.LoyaltySettings, v int64) { l.MaxRedeemPct = int(v) }},
	}
	for _, f := range fields {
		bad := []int64{0, -1, f.min - 1, f.max + 1}
		for _, v := range bad {
			l := loyaltyDefault()
			f.set(&l, v)
			assertLoyaltyField(t, f.name, v, putLoyalty(t, s, a, 0, l), f.name)
		}
	}
	if _, v := loadLoyalty(t, s, a); v != 0 {
		t.Fatalf("bản sai luật đã ghi: version %d", v)
	}
	version := int64(0)
	for _, f := range fields {
		for _, v := range []int64{f.min, f.max} {
			l := loyaltyDefault()
			f.set(&l, v)
			if err := putLoyalty(t, s, a, version, l); err != nil {
				t.Fatalf("%s = %d phải nhận: %v", f.name, v, err)
			}
			version++
		}
	}
}

func TestLoyaltySettings_OtherTenant(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a, b := s.Tenant(t, "A"), s.Tenant(t, "B")
	on := loyaltyDefault()
	on.Enabled = true
	if err := putLoyalty(t, s, a, 0, on); err != nil {
		t.Fatal(err)
	}
	if got, v := loadLoyalty(t, s, b); v != 0 || got != loyaltyDefault() {
		t.Errorf("tenant B đọc được của A: version %d, %+v", v, got)
	}
}

func assertLoyaltyField(t *testing.T, name string, v int64, err error, field string) {
	t.Helper()
	var out *promotion.SettingOutOfRangeError
	if !errors.As(err, &out) || out.Field != field || !errors.Is(err, promotion.ErrSettingOutOfRange) {
		t.Errorf("%s = %d: mong lỗi ở ô %s, có %v", name, v, field, err)
	}
}

func loadLoyalty(t *testing.T, s *testkit.Staff, tenant uuid.UUID) (l promotion.LoyaltySettings, version int64) {
	t.Helper()
	if err := tenancy.WithTenant(t.Context(), s.App, tenant, func(tx pgx.Tx) (err error) {
		l, version, err = promotion.GetLoyaltySettings(t.Context(), tx)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	return l, version
}

func putLoyalty(t *testing.T, s *testkit.Staff, tenant uuid.UUID, version int64, l promotion.LoyaltySettings) error {
	t.Helper()
	return s.TryExec(t.Context(), tenant, func(tx pgx.Tx) error { //nolint:wrapcheck // test
		return promotion.PutLoyaltySettings(t.Context(), tx, version, l)
	})
}
