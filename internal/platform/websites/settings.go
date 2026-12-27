package websites

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/internal/store"
)

// TopicSettingsChanged là sự kiện mỗi lần lưu cài đặt (aggregate AggregateSettings, mã = website, Seq = version mới).
// Lớp HTTP phát nó trong transaction của SaveSettings: gói này không nhập events được (events → tenancy → websites).
const (
	TopicSettingsChanged = "platform.website_settings.changed"
	AggregateSettings    = "website_settings"
)

// maxSettingLen là số ký tự tối đa của mỗi ô (cùng CHECK của bảng).
const maxSettingLen = 300

// ErrVersionConflict báo người khác đã lưu cài đặt sau bản người này đang sửa.
var ErrVersionConflict = errors.New("websites: cài đặt đã đổi")

var emailShape = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@.]+$`)

// FieldError báo một ô cài đặt sai luật; Field là tên ô của hợp đồng (hotline, moitUrl, …). Không mang giá trị.
type FieldError struct{ Field string }

func (e *FieldError) Error() string { return "websites: ô cài đặt không hợp lệ: " + e.Field }

// SettingsChanged là payload của TopicSettingsChanged (chỉ mã và số, A16).
type SettingsChanged struct {
	WebsiteID uuid.UUID `json:"websiteId"`
	Version   int       `json:"version"`
}

// Settings là thông tin chân trang và trang chính sách của một website. Ô trống: website ẩn ô đó. RegisteredOn dạng
// 2017-04-19. Version 0: chưa lưu lần nào.
type Settings struct {
	Hotline, Email, SupportHours                  string
	ZaloURL, FacebookURL, InstagramURL, TiktokURL string
	Household                                     bool // hộ kinh doanh; false: công ty
	BusinessName, TaxCode                         string
	RegisteredOn, RegisteredAt                    string
	Address, Representative, MoitURL              string
	Version                                       int
}

// settingField là một ô chữ: tên trong hợp đồng, chỗ chứa, luật riêng (nil: chữ tự do).
type settingField struct {
	name  string
	value *string
	valid func(string) bool
}

func (s *Settings) fields() []settingField {
	return []settingField{
		{"hotline", &s.Hotline, nil},
		{"email", &s.Email, emailShape.MatchString},
		{"supportHours", &s.SupportHours, nil},
		{"zaloUrl", &s.ZaloURL, isHTTPS},
		{"facebookUrl", &s.FacebookURL, isHTTPS},
		{"instagramUrl", &s.InstagramURL, isHTTPS},
		{"tiktokUrl", &s.TiktokURL, isHTTPS},
		{"businessName", &s.BusinessName, nil},
		{"taxCode", &s.TaxCode, nil},
		{"registeredOn", &s.RegisteredOn, isDate},
		{"registeredAt", &s.RegisteredAt, nil},
		{"address", &s.Address, nil},
		{"representative", &s.Representative, nil},
		{"moitUrl", &s.MoitURL, isMoit},
	}
}

// ChangedFields trả tên các ô khác nhau giữa before và s, cho nhật ký thao tác (không kèm giá trị: có SĐT, địa chỉ).
func (s Settings) ChangedFields(before Settings) []string {
	out := []string{}
	old := before.fields()
	for i, f := range s.fields() {
		if *f.value != *old[i].value {
			out = append(out, f.name)
		}
	}
	if s.Household != before.Household {
		out = append(out, "household")
	}
	return out
}

// clean bỏ khoảng trắng hai đầu mọi ô rồi kiểm luật; ô sai đầu tiên → *FieldError.
func (s *Settings) clean() error {
	for _, f := range s.fields() {
		v := strings.TrimSpace(*f.value)
		*f.value = v
		if utf8.RuneCountInString(v) > maxSettingLen || !utf8.ValidString(v) || strings.ContainsFunc(v, unicode.IsControl) ||
			(v != "" && f.valid != nil && !f.valid(v)) {
			return &FieldError{Field: f.name}
		}
	}
	return nil
}

// httpsHost trả tên máy của link https (chữ thường); link sai → rỗng.
func httpsHost(link string) string {
	if !strings.HasPrefix(link, "https://") || strings.ContainsFunc(link, unicode.IsSpace) {
		return ""
	}
	u, err := url.Parse(link)
	if err != nil || u.User != nil {
		return ""
	}
	return strings.ToLower(u.Hostname())
}

func isHTTPS(link string) bool { return httpsHost(link) != "" }

// isMoit: link công bố của Bộ Công Thương thuộc online.gov.vn.
func isMoit(link string) bool {
	host := httpsHost(link)
	return host == "online.gov.vn" || strings.HasSuffix(host, ".online.gov.vn")
}

func isDate(v string) bool {
	d, err := time.Parse(time.DateOnly, v)
	return err == nil && d.Year() > 0
}

// GetSettings đọc cài đặt của website site (không khóa); chưa lưu lần nào → Settings rỗng, Version 0. Bên gọi đã kiểm
// website thuộc shop (Get, hay AuthUser.WebsiteID).
func GetSettings(ctx context.Context, tx pgx.Tx, site uuid.UUID) (Settings, error) {
	r, err := store.New(tx).GetWebsiteSettings(ctx, site)
	if errors.Is(err, pgx.ErrNoRows) {
		return Settings{}, nil
	}
	if err != nil {
		return Settings{}, fmt.Errorf("đọc cài đặt website: %w", err)
	}
	return Settings{
		Hotline: r.Hotline, Email: r.Email, SupportHours: r.SupportHours, ZaloURL: r.ZaloUrl, FacebookURL: r.FacebookUrl,
		InstagramURL: r.InstagramUrl, TiktokURL: r.TiktokUrl, Household: r.Household, BusinessName: r.BusinessName,
		TaxCode: r.TaxCode, RegisteredOn: r.RegisteredOn, RegisteredAt: r.RegisteredAt, Address: r.Address,
		Representative: r.Representative, MoitURL: r.MoitUrl, Version: int(r.Version),
	}, nil
}

// SaveSettings lưu cài đặt của website site khi in.Version khớp bản đang có (lệch → ErrVersionConflict), trả bản trước và
// bản sau (đã bỏ khoảng trắng, version mới). Ô sai luật → *FieldError; website của shop khác → ErrNotFound.
func SaveSettings(ctx context.Context, tx pgx.Tx, site uuid.UUID, in Settings, tenant, by uuid.UUID, now time.Time,
) (before, after Settings, err error) {
	if err := in.clean(); err != nil {
		return Settings{}, Settings{}, err
	}
	if _, err := Get(ctx, tx, site); err != nil {
		return Settings{}, Settings{}, err
	}
	before, err = GetSettings(ctx, tx, site)
	if err != nil {
		return Settings{}, Settings{}, err
	}
	if before.Version != in.Version {
		return Settings{}, Settings{}, ErrVersionConflict
	}
	v, err := store.New(tx).SaveWebsiteSettings(ctx, store.SaveWebsiteSettingsParams{
		TenantID: tenant, WebsiteID: site, Hotline: in.Hotline, Email: in.Email, SupportHours: in.SupportHours,
		ZaloUrl: in.ZaloURL, FacebookUrl: in.FacebookURL, InstagramUrl: in.InstagramURL, TiktokUrl: in.TiktokURL,
		Household: in.Household, BusinessName: in.BusinessName, TaxCode: in.TaxCode, RegisteredOn: in.RegisteredOn,
		RegisteredAt: in.RegisteredAt, Address: in.Address, Representative: in.Representative, MoitUrl: in.MoitURL,
		UpdatedBy: by, UpdatedAt: now, Expected: int32(before.Version), //nolint:gosec // G115: version int4 của bảng
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return Settings{}, Settings{}, ErrVersionConflict // người khác lưu giữa lúc đọc và lúc ghi
	}
	if err != nil {
		return Settings{}, Settings{}, fmt.Errorf("lưu cài đặt website: %w", err)
	}
	in.Version = int(v)
	return before, in, nil
}
