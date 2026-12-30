package invoice_test

import (
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

// Từng ô sai luật bị từ chối kèm đúng tên ô; bản mặc định và bản bật đủ thì qua.
func TestSettings_Validate(t *testing.T) {
	t.Parallel()
	on := func() invoice.Settings {
		s := invoice.DefaultSettings()
		s.Orders, s.StartDay = true, "2026-12-30"
		return s
	}
	long := func(n int) string { return strings.Repeat("ờ", n) }
	dup := uuid.New()
	many := make([]uuid.UUID, 201)
	for i := range many {
		many[i] = uuid.New()
	}
	cases := []struct {
		name  string
		edit  func(*invoice.Settings)
		field string // rỗng: hợp lệ
	}{
		{"mặc định khi bật", func(*invoice.Settings) {}, ""},
		{"tắt dòng Đơn hàng không cần ngày", func(s *invoice.Settings) { s.Orders, s.StartDay = false, "" }, ""},
		{"bật mà thiếu ngày", func(s *invoice.Settings) { s.StartDay = "" }, "startDay"},
		{"ngày sai dạng", func(s *invoice.Settings) { s.StartDay = "30/12/2026" }, "startDay"},
		{"ngày không có thật", func(s *invoice.Settings) { s.StartDay = "2026-02-30" }, "startDay"},
		{"tắt mà ngày sai dạng", func(s *invoice.Settings) { s.Orders, s.StartDay = false, "hôm nay" }, "startDay"},
		{"apply lạ", func(s *invoice.Settings) { s.Apply = "auto" }, "apply"},
		{"apply rỗng", func(s *invoice.Settings) { s.Apply = "" }, "apply"},
		{"phát hành tự động", func(s *invoice.Settings) { s.Apply = invoice.ApplyIssue }, ""},
		{"thủ công", func(s *invoice.Settings) { s.Apply = invoice.ApplyManual }, ""},
		{"200 sản phẩm bỏ qua", func(s *invoice.Settings) { s.SkipVariantIDs = many[:200] }, ""},
		{"201 sản phẩm bỏ qua", func(s *invoice.Settings) { s.SkipVariantIDs = many }, "skipVariantIds"},
		{"sản phẩm bỏ qua trùng", func(s *invoice.Settings) { s.SkipVariantIDs = []uuid.UUID{dup, dup} }, "skipVariantIds"},
		{"sản phẩm bỏ qua rỗng", func(s *invoice.Settings) { s.SkipVariantIDs = []uuid.UUID{uuid.Nil} }, "skipVariantIds"},
		{"zero lạ", func(s *invoice.Settings) { s.Zero = "skip" }, "zero"},
		{"xuất nguyên giá", func(s *invoice.Settings) { s.Zero = invoice.ZeroFull }, ""},
		{"hậu tố 80 chữ", func(s *invoice.Settings) { s.ZeroSuffix = long(80) }, ""},
		{"hậu tố 81 chữ", func(s *invoice.Settings) { s.ZeroSuffix = long(81) }, "zeroSuffix"},
		{"ship lạ", func(s *invoice.Settings) { s.Ship = "free" }, "ship"},
		{"ship thêm dòng", func(s *invoice.Settings) { s.Ship = invoice.ShipLine }, ""},
		{"pay lạ", func(s *invoice.Settings) { s.Pay = "cod" }, "pay"},
		{"pay TM / CK", func(s *invoice.Settings) { s.Pay = invoice.PayTMCK }, ""},
		{"tên người mua 200 chữ", func(s *invoice.Settings) { s.BuyerName = long(200) }, ""},
		{"tên người mua 201 chữ", func(s *invoice.Settings) { s.BuyerName = long(201) }, "buyerName"},
		{"SĐT người mua 201 chữ", func(s *invoice.Settings) { s.BuyerPhone = long(201) }, "buyerPhone"},
		{"địa chỉ người mua 201 chữ", func(s *invoice.Settings) { s.BuyerAddress = long(201) }, "buyerAddress"},
		{"từ khóa SĐT ở ô SĐT", func(s *invoice.Settings) { s.BuyerPhone = "CUSTOMER_MOBILE" }, ""},
		{"từ khóa SĐT ở ô tên", func(s *invoice.Settings) { s.BuyerName = "CUSTOMER_NAME CUSTOMER_MOBILE" }, "buyerName"},
		{"từ khóa SĐT ở ô địa chỉ", func(s *invoice.Settings) { s.BuyerAddress = "CUSTOMER_MOBILE, CUSTOMER_ADDRESS" }, "buyerAddress"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			s := on()
			c.edit(&s)
			err := s.Validate()
			if c.field == "" {
				if err != nil {
					t.Fatalf("phải nhận: %v", err)
				}
				return
			}
			var out *invoice.SettingOutOfRangeError
			if !errors.As(err, &out) || out.Field != c.field || !errors.Is(err, invoice.ErrSettingOutOfRange) {
				t.Fatalf("mong lỗi ở ô %s, có %v", c.field, err)
			}
		})
	}
}

// Chưa lưu: dòng Đơn hàng tắt, tự tạo nháp, ba luật chặn bật, version 0; bản mặc định tự nó hợp lệ.
func TestSettings_Defaults(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	got, version := loadSettings(t, s, s.Tenant(t, "A"))
	want := invoice.DefaultSettings()
	if version != 0 || !reflect.DeepEqual(got, want) {
		t.Fatalf("chưa lưu: version %d, %+v", version, got)
	}
	if got.Orders || got.Apply != invoice.ApplyDraft || !got.Block.NoName || !got.Block.NoUnit || !got.Block.ZeroTotal ||
		got.Block.BelowCost || got.Block.NegativeStock || got.SkipVariantIDs == nil {
		t.Errorf("mặc định sai: %+v", got)
	}
	if err := want.Validate(); err != nil {
		t.Errorf("mặc định không qua luật: %v", err)
	}
}

// Ghi rồi đọc lại đúng từng ô, kể cả ô tắt (false, rỗng không bị mặc định đè); người lưu sau với version cũ không đè được.
func TestSettings_RoundTripAndConflict(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	want := invoice.Settings{
		Orders: true, StartDay: "2026-12-30", Apply: invoice.ApplyIssue,
		Block:      invoice.BlockRules{BelowCost: true, NegativeStock: true},
		ParentName: true, ParentCode: true, SkipVariantIDs: []uuid.UUID{uuid.New(), uuid.New()},
		Zero: invoice.ZeroHide, ZeroSuffix: "", Ship: invoice.ShipSpread, Pay: invoice.PayCK,
		BuyerName: "", BuyerPhone: "CUSTOMER_MOBILE", BuyerAddress: "CUSTOMER_ADDRESS",
	}
	if err := putSettings(t, s, a, 0, want); err != nil {
		t.Fatal(err)
	}
	if got, v := loadSettings(t, s, a); v != 1 || !reflect.DeepEqual(got, want) {
		t.Fatalf("sau khi ghi: version %d, %+v", v, got)
	}
	for _, version := range []int64{0, 2} {
		if err := putSettings(t, s, a, version, invoice.DefaultSettings()); !errors.Is(err, invoice.ErrVersionConflict) {
			t.Errorf("version %d: %v", version, err)
		}
	}
	bad := want
	bad.Pay = "cod"
	if err := putSettings(t, s, a, 1, bad); !errors.Is(err, invoice.ErrSettingOutOfRange) {
		t.Errorf("bản sai luật: %v", err)
	}
	if got, v := loadSettings(t, s, a); v != 1 || !reflect.DeepEqual(got, want) {
		t.Errorf("bị đè: version %d, %+v", v, got)
	}
	// Bỏ hết sản phẩm bỏ qua: đọc lại là danh sách rỗng, không phải null.
	none := want
	none.SkipVariantIDs = nil
	if err := putSettings(t, s, a, 1, none); err != nil {
		t.Fatal(err)
	}
	if got, v := loadSettings(t, s, a); v != 2 || got.SkipVariantIDs == nil || len(got.SkipVariantIDs) != 0 {
		t.Errorf("sau khi bỏ hết: version %d, %+v", v, got.SkipVariantIDs)
	}
}

func TestSettings_TenantIsolation(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a, b := s.Tenant(t, "A"), s.Tenant(t, "B")
	on := invoice.DefaultSettings()
	on.Orders, on.StartDay = true, "2026-12-30"
	if err := putSettings(t, s, a, 0, on); err != nil {
		t.Fatal(err)
	}
	if got, v := loadSettings(t, s, b); v != 0 || !reflect.DeepEqual(got, invoice.DefaultSettings()) {
		t.Errorf("tenant B đọc được của A: version %d, %+v", v, got)
	}
}

func loadSettings(t *testing.T, s *testkit.Staff, tenant uuid.UUID) (out invoice.Settings, version int64) {
	t.Helper()
	if err := tenancy.WithTenant(t.Context(), s.App, tenant, func(tx pgx.Tx) (err error) {
		out, version, err = invoice.GetSettings(t.Context(), tx)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	return out, version
}

func putSettings(t *testing.T, s *testkit.Staff, tenant uuid.UUID, version int64, in invoice.Settings) error {
	t.Helper()
	return s.TryExec(t.Context(), tenant, func(tx pgx.Tx) error { //nolint:wrapcheck // test
		return invoice.PutSettings(t.Context(), tx, version, in, uuid.Nil)
	})
}
