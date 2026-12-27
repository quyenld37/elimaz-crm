package websites_test

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/websites"
	"elimaz.com.vn/crm/internal/testkit"
)

type settingsEnv struct {
	t            *testing.T
	s            *testkit.Staff
	tenant, site uuid.UUID
}

func newSettingsEnv(t *testing.T) *settingsEnv {
	t.Helper()
	s := testkit.OpenStaff(t)
	tenant := s.Tenant(t, "A")
	return &settingsEnv{t: t, s: s, tenant: tenant, site: s.Site(t, tenant)}
}

func (e *settingsEnv) save(site uuid.UUID, in websites.Settings) (before, after websites.Settings, err error) {
	err = tenancy.WithTenant(e.t.Context(), e.s.App, e.tenant, func(tx pgx.Tx) error {
		var err error
		before, after, err = websites.SaveSettings(e.t.Context(), tx, site, in, e.tenant, uuid.New(), time.Now())
		return err //nolint:wrapcheck // test
	})
	return before, after, err //nolint:wrapcheck // test
}

func (e *settingsEnv) get(site uuid.UUID) websites.Settings {
	e.t.Helper()
	var out websites.Settings
	testkit.InTenant(e.t, e.s.App, e.tenant, func(tx pgx.Tx) error {
		var err error
		out, err = websites.GetSettings(e.t.Context(), tx, site)
		return err //nolint:wrapcheck // test
	})
	return out
}

func fullSettings() websites.Settings {
	return websites.Settings{
		Hotline: "1900 1234", Email: "cskh@elimaz.test", SupportHours: "8:00 đến 21:00", ZaloURL: "https://zalo.me/1",
		FacebookURL: "https://facebook.com/1", InstagramURL: "https://instagram.com/1", TiktokURL: "https://tiktok.com/@1",
		Household: true, BusinessName: "Hộ kinh doanh Thử", TaxCode: "0100000000", RegisteredOn: "2017-04-19",
		RegisteredAt: "Quận Thử", Address: "1 Đường Thử", Representative: "Người Thử", MoitURL: "https://online.gov.vn/Home/1",
	}
}

// Chưa lưu: rỗng, version 0. Lưu rồi đọc lại đúng mọi ô, đã bỏ khoảng trắng; xóa trắng được mọi ô, kể cả ngày cấp;
// website kia không đổi; website của shop khác → ErrNotFound.
func TestWebsiteSettings_SaveRead(t *testing.T) {
	t.Parallel()
	e := newSettingsEnv(t)
	other := e.s.AddSite(t, e.tenant, "phu")
	if got := e.get(e.site); got != (websites.Settings{}) {
		t.Fatalf("chưa lưu: %+v", got)
	}
	in := fullSettings()
	in.Hotline = "  1900 1234 "
	want := fullSettings()
	want.Version = 1
	if _, after, err := e.save(e.site, in); err != nil || after != want {
		t.Fatalf("lưu: %+v %v", after, err)
	}
	if got := e.get(e.site); got != want {
		t.Fatalf("đọc lại: %+v, mong %+v", got, want)
	}
	if got := e.get(other); got != (websites.Settings{}) {
		t.Fatalf("website kia bị đổi: %+v", got)
	}
	before, after, err := e.save(e.site, websites.Settings{Version: 1})
	if err != nil || before != want || after != (websites.Settings{Version: 2}) || e.get(e.site) != after {
		t.Fatalf("xóa trắng: trước %+v, sau %+v, %v", before, after, err)
	}
	foreign := e.s.Site(t, e.s.Tenant(t, "B"))
	if _, _, err := e.save(foreign, websites.Settings{}); !errors.Is(err, websites.ErrNotFound) {
		t.Fatalf("website của shop khác: %v, mong ErrNotFound", err)
	}
}

// version lệch, kể cả lần lưu đầu, → ErrVersionConflict, dữ liệu giữ nguyên. Hai lần lưu đầu cùng lúc: đúng một lần được.
func TestWebsiteSettings_Conflict(t *testing.T) {
	t.Parallel()
	e := newSettingsEnv(t)
	if _, _, err := e.save(e.site, websites.Settings{Version: 3}); !errors.Is(err, websites.ErrVersionConflict) {
		t.Fatalf("chưa có dòng mà version 3: %v", err)
	}
	errs := make(chan error, 2)
	for range 2 {
		go func() {
			_, _, err := e.save(e.site, websites.Settings{Hotline: "1"})
			errs <- err
		}()
	}
	a, b := <-errs, <-errs
	if a != nil {
		a, b = b, a
	}
	if a != nil || !errors.Is(b, websites.ErrVersionConflict) {
		t.Fatalf("hai lần lưu đầu cùng lúc: %v, %v; mong một được, một ErrVersionConflict", a, b)
	}
	if _, _, err := e.save(e.site, websites.Settings{Hotline: "2"}); !errors.Is(err, websites.ErrVersionConflict) {
		t.Fatalf("version cũ: %v", err)
	}
	if got := e.get(e.site); got.Hotline != "1" || got.Version != 1 {
		t.Fatalf("sau xung đột: %+v", got)
	}
}

// Từng luật của ô, không cần database (luật kiểm trước mọi câu SQL): báo đúng tên ô.
func TestWebsiteSettings_Validate(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		field string
		in    websites.Settings
	}{
		{"hotline", websites.Settings{Hotline: strings.Repeat("ộ", 301)}},
		{"address", websites.Settings{Address: "a\x00b"}},
		{"businessName", websites.Settings{BusinessName: "a\xff"}},
		{"email", websites.Settings{Email: "cskh@elimaz"}},
		{"email", websites.Settings{Email: "a b@elimaz.test"}},
		{"zaloUrl", websites.Settings{ZaloURL: "zalo.me/1"}},
		{"facebookUrl", websites.Settings{FacebookURL: "http://facebook.com/1"}},
		{"instagramUrl", websites.Settings{InstagramURL: "https://"}},
		{"tiktokUrl", websites.Settings{TiktokURL: "javascript:alert(1)"}},
		{"tiktokUrl", websites.Settings{TiktokURL: "https://tiktok.com/a b"}},
		{"registeredOn", websites.Settings{RegisteredOn: "19/04/2017"}},
		{"registeredOn", websites.Settings{RegisteredOn: "2017-02-30"}},
		{"moitUrl", websites.Settings{MoitURL: "https://elimaz.test"}},
		{"moitUrl", websites.Settings{MoitURL: "https://online.gov.vn.gia-mao.test/1"}},
		{"moitUrl", websites.Settings{MoitURL: "https://xonline.gov.vn/1"}},
		{"moitUrl", websites.Settings{MoitURL: "https://online.gov.vn@gia-mao.test/1"}},
		{"moitUrl", websites.Settings{MoitURL: `https://gia-mao.test\.online.gov.vn/1`}},
	} {
		_, _, err := websites.SaveSettings(t.Context(), nil, uuid.New(), c.in, uuid.New(), uuid.New(), time.Now())
		if fe, ok := errors.AsType[*websites.FieldError](err); !ok || fe.Field != c.field {
			t.Errorf("%s %+v: %v", c.field, c.in, err)
		}
	}
}

// Nhật ký chỉ có tên ô đã đổi.
func TestWebsiteSettings_ChangedFields(t *testing.T) {
	t.Parallel()
	after := websites.Settings{Hotline: "1", Household: true, Version: 2}
	if got := after.ChangedFields(websites.Settings{Version: 1}); !slices.Equal(got, []string{"hotline", "household"}) {
		t.Fatalf("ô đã đổi: %v", got)
	}
}
