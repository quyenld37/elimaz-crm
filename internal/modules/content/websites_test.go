package content_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/content"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/testkit"
)

func newBanner(title string) content.Banner {
	return content.Banner{ID: uuid.New(), Enabled: true, Kind: content.KindNew, Title: title}
}

// Lưu, xóa hết banner của website mặc định không đụng website kia: danh sách, thứ tự, revision của website kia giữ
// nguyên; hai website cùng lưu tới revision 1 mà sự kiện không trùng nhau.
func TestSaveBanners_OtherSiteUntouched(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	other := e.staff.AddSite(t, e.tenant, "phu")
	a, b, c := newBanner("Phụ một"), newBanner("Phụ hai"), newBanner("Chính")
	if _, err := e.saveAt(other, []content.Banner{a, b}, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := e.save([]content.Banner{c}, 0); err != nil {
		t.Fatal(err)
	}
	if ch, err := e.save(nil, 1); err != nil || len(ch.Before.Banners) != 1 || ch.Before.Banners[0].ID != c.ID {
		t.Fatalf("xóa hết banner website mặc định: %+v %v", ch, err)
	}
	if s := e.get(); s.Revision != 2 || len(s.Banners) != 0 {
		t.Fatalf("website mặc định: %+v", s)
	}
	if s := e.getAt(other); s.Revision != 1 || len(s.Banners) != 2 || s.Banners[0].ID != a.ID || s.Banners[1].ID != b.ID {
		t.Fatalf("website phụ bị đổi: %+v", s)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM platform.domain_events WHERE topic = $1 AND seq = 1`,
		content.TopicBannersChanged); n != 2 {
		t.Fatalf("sự kiện revision 1: %d, mong mỗi website một", n)
	}
}

// Như trên cho bộ phối: lưu và xóa hết ở website mặc định, bộ và món của website kia còn nguyên.
func TestSaveLooks_OtherSiteUntouched(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	other := e.staff.AddSite(t, e.tenant, "phu")
	product, photo := e.piece(uuid.Nil)
	mk := func(name string) content.Look {
		return content.Look{
			ID: uuid.New(), OnHome: true, Name: name, PhotoFileID: photo,
			Items: []content.LookItem{{ProductID: product, Color: "Đen", X: 40, Y: 20}},
		}
	}
	keep := mk("Bộ của phụ")
	if _, err := e.saveLooksAt(other, []content.Look{keep}, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := e.saveLooks([]content.Look{mk("Bộ của chính")}, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := e.saveLooks(nil, 1); err != nil {
		t.Fatal(err)
	}
	if s := e.looks(); s.Revision != 2 || len(s.Looks) != 0 {
		t.Fatalf("website mặc định: %+v", s)
	}
	if s := e.looksAt(other); s.Revision != 1 || len(s.Looks) != 1 || s.Looks[0].ID != keep.ID || len(s.Looks[0].Items) != 1 {
		t.Fatalf("website phụ bị đổi: %+v", s)
	}
}

// Mã banner, mã bộ phối duy nhất trong cả shop: gửi mã đang thuộc website khác → lỗi dữ liệu gửi lên (422), không phải
// lỗi máy chủ; hai website giữ nguyên.
func TestSave_IDOfOtherSite(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	other := e.staff.AddSite(t, e.tenant, "phu")
	b := newBanner("Của phụ")
	product, photo := e.piece(uuid.Nil)
	l := content.Look{
		ID: uuid.New(), Name: "Bộ của phụ", PhotoFileID: photo,
		Items: []content.LookItem{{ProductID: product, Color: "Đen", X: 40, Y: 20}},
	}
	if _, err := e.saveAt(other, []content.Banner{b}, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := e.saveLooksAt(other, []content.Look{l}, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := e.save([]content.Banner{newBanner("Của chính"), b}, 0); !errors.Is(err, content.ErrInvalidBanner) {
		t.Errorf("banner mang mã của website khác: %v, mong ErrInvalidBanner", err)
	}
	if _, err := e.saveLooks([]content.Look{l}, 0); !errors.Is(err, content.ErrInvalidLook) {
		t.Errorf("bộ phối mang mã của website khác: %v, mong ErrInvalidLook", err)
	}
	if s, o := e.get(), e.getAt(other); s.Revision != 0 || len(s.Banners) != 0 || o.Revision != 1 || len(o.Banners) != 1 {
		t.Errorf("banner bị đổi: chính %+v, phụ %+v", s, o)
	}
	if s, o := e.looks(), e.looksAt(other); s.Revision != 0 || len(s.Looks) != 0 || o.Revision != 1 || len(o.Looks) != 1 {
		t.Errorf("bộ phối bị đổi: chính %+v, phụ %+v", s, o)
	}
}

// Migration 0854 trên dữ liệu cũ (8 banner, 6 bộ phối, tạm dừng nhận đơn, phí dự phòng; hai shop): mọi dòng về website
// mặc định của đúng shop, giữ thứ tự, revision, version, món của bộ phối; RLS được ép lại ở cả bảy bảng.
func TestMigration_WebsiteScoped(t *testing.T) {
	t.Parallel()
	_, ownerURL, appURL := testkit.CreateDatabase(t)
	testkit.MigrateBefore(t, ownerURL, "0854")
	owner := testkit.OpenDB(t, ownerURL)
	s := &testkit.Staff{App: testkit.OpenDB(t, appURL), Owner: owner}
	tenants := []uuid.UUID{s.Tenant(t, "A"), s.Tenant(t, "B")}
	for _, tenant := range tenants {
		s.Exec(t, tenant, func(tx pgx.Tx) error { return seedShopScoped(t, tx, tenant) })
	}
	if _, err := db.Migrate(t.Context(), ownerURL); err != nil {
		t.Fatalf("migrate 0854: %v", err)
	}
	for _, tenant := range tenants {
		testkit.InTenant(t, s.App, tenant, func(tx pgx.Tx) error { return checkSiteScoped(t, tx) })
	}
	var forced int
	if err := owner.Pool.QueryRow(t.Context(), `SELECT count(*) FROM pg_class WHERE relforcerowsecurity AND oid IN (
		'platform.websites'::regclass, 'content.home_banner_sets'::regclass, 'content.home_banners'::regclass,
		'content.look_sets'::regclass, 'content.looks'::regclass, 'ord.web_intake'::regclass,
		'fulfillment.channel_carrier_settings'::regclass)`).Scan(&forced); err != nil || forced != 7 {
		t.Errorf("RLS phải được ép ở 7 bảng: %d %v", forced, err)
	}
}

// seedShopScoped ghi dữ liệu dạng cũ (chưa có website_id) của shop tenant.
func seedShopScoped(t *testing.T, tx pgx.Tx, tenant uuid.UUID) error {
	t.Helper()
	for _, sql := range []string{
		`INSERT INTO content.home_banner_sets (tenant_id, revision) VALUES ($1, 12)`,
		`INSERT INTO content.home_banners (id, tenant_id, position, enabled, kind, title)
			SELECT gen_random_uuid(), $1, i, true, 'new', 'Banner ' || i FROM generate_series(0, 7) AS i`,
		`INSERT INTO content.look_sets (tenant_id, revision) VALUES ($1, 5)`,
		`INSERT INTO content.looks (id, tenant_id, position, on_home, name, photo_file_id)
			SELECT gen_random_uuid(), $1, i, true, 'Bộ ' || i, gen_random_uuid() FROM generate_series(0, 5) AS i`,
		`INSERT INTO content.look_items (tenant_id, look_id, product_id, color, x_pct, y_pct, position)
			SELECT tenant_id, id, gen_random_uuid(), 'Đen', 40, 20, 0 FROM content.looks WHERE tenant_id = $1`,
		`INSERT INTO ord.web_intake (tenant_id, paused, reason, version) VALUES ($1, true, 'Nghỉ Tết', 4)`,
		`INSERT INTO fulfillment.channel_carrier_settings (tenant_id, channel, fallback_fee, version) VALUES ($1, 'web', 30000, 7)`,
	} {
		if _, err := tx.Exec(t.Context(), sql, tenant); err != nil {
			return err //nolint:wrapcheck // test
		}
	}
	return nil
}

func checkSiteScoped(t *testing.T, tx pgx.Tx) error {
	t.Helper()
	var site uuid.UUID
	if err := tx.QueryRow(t.Context(), `SELECT id FROM platform.websites WHERE is_default`).Scan(&site); err != nil {
		return err //nolint:wrapcheck // test
	}
	bs, err := content.GetBanners(t.Context(), tx, site)
	if err != nil {
		return err //nolint:wrapcheck // test
	}
	if bs.Revision != 12 || len(bs.Banners) != 8 || bs.Banners[0].Title != "Banner 0" || bs.Banners[7].Title != "Banner 7" {
		t.Errorf("banner sau migration: revision %d, %d banner", bs.Revision, len(bs.Banners))
	}
	ls, err := content.GetLooks(t.Context(), tx, site)
	if err != nil {
		return err //nolint:wrapcheck // test
	}
	if ls.Revision != 5 || len(ls.Looks) != 6 || ls.Looks[5].Name != "Bộ 5" || len(ls.Looks[5].Items) != 1 {
		t.Errorf("bộ phối sau migration: revision %d, %d bộ", ls.Revision, len(ls.Looks))
	}
	var intake, fee int
	if err := tx.QueryRow(t.Context(), `SELECT
		(SELECT version FROM ord.web_intake WHERE website_id = $1 AND paused AND reason = 'Nghỉ Tết'),
		(SELECT version FROM fulfillment.channel_carrier_settings WHERE website_id = $1 AND fallback_fee = 30000)`, site).
		Scan(&intake, &fee); err != nil || intake != 4 || fee != 7 {
		t.Errorf("nhận đơn version %d, hãng version %d (%v), mong 4 và 7", intake, fee, err)
	}
	return nil
}
