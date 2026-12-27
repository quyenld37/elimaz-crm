package web_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/content"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// twoSites: website mặc định có một banner và đang nhận đơn; website phụ có banner khác và đang tạm dừng. Trả mã hai
// banner và khóa web.catalog.read của website phụ.
func (e *env) twoSites() (mine, theirs uuid.UUID, otherSiteKey string) {
	e.t.Helper()
	imgs, _ := e.bannerImages(2)
	banner := func(img uuid.UUID) content.Banner {
		return content.Banner{
			ID: uuid.New(), Enabled: true, Kind: content.KindImage, ImageDesktop: img, Alt: "Ảnh", LinkKind: content.LinkOffers,
		}
	}
	a, b := banner(imgs[0]), banner(imgs[1])
	other := e.staff.AddSite(e.t, e.tenant, "phu")
	e.saveBanners([]content.Banner{a})
	e.saveBannersAt(other, []content.Banner{b})
	e.app(func(tx pgx.Tx) error {
		_, err := order.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue()}.SetWebIntake(e.t.Context(), tx, other, true,
			"Sửa trang", 1, order.Actor{TenantID: e.tenant, UserID: e.owner.UserID}, time.Now())
		return err //nolint:wrapcheck // test
	})
	return a.ID, b.ID, e.serviceKeyAt(other, "web.catalog.read")
}

// checkSite: khóa key đọc banner chỉ thấy want (không thấy not) và trạng thái nhận đơn paused.
func (e *env) checkSite(key string, want, not uuid.UUID, paused string) {
	e.t.Helper()
	rec := e.get(key, bannersPath)
	if body := rec.Body.String(); rec.Code != http.StatusOK || !strings.Contains(body, want.String()) || strings.Contains(body, not.String()) {
		e.t.Fatalf("banner: %d %s, mong chỉ %s", rec.Code, body, want)
	}
	if rec := e.get(key, intakePath); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"paused":`+paused+`}` {
		e.t.Fatalf("nhận đơn: %d %s, mong paused %s", rec.Code, rec.Body, paused)
	}
}

// Khóa của website nào đọc nội dung và trạng thái nhận đơn của website đó.
func TestWebKey_ReadsOwnSite(t *testing.T) {
	t.Parallel()
	e := newEnv(t, nil)
	mine, theirs, otherKey := e.twoSites()
	e.checkSite(e.key, mine, theirs, "false")
	e.checkSite(otherKey, theirs, mine, "true")
}

// Bộ đệm thật: hai website không lấy bản đệm của nhau; đọc lại website đầu vẫn từ bộ đệm (không đọc lại PostgreSQL).
func TestWebCache_PerSite(t *testing.T) {
	t.Parallel()
	_, conn := valkeyCache(t)
	e := newEnv(t, conn)
	mine, theirs, otherKey := e.twoSites()
	e.checkSite(e.key, mine, theirs, "false")
	e.checkSite(otherKey, theirs, mine, "true")
	e.rc.take()
	e.checkSite(e.key, mine, theirs, "false")
	if n, src := e.rc.take(); n != 0 {
		t.Fatalf("đọc lại từ nguồn %d lần (%v), mong từ bộ đệm", n, src)
	}
}
