package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type websiteJSON struct {
	ID         uuid.UUID `json:"id"`
	Code       string    `json:"code"`
	Blocks     []string  `json:"blocks"`
	IsDefault  bool      `json:"isDefault"`
	Paused     bool      `json:"paused"`
	LastSeenAt *string   `json:"lastSeenAt"`
}

// sites gọi listWebsites bằng email, đòi 200.
func (e *staffAPIEnv) sites(email string) []websiteJSON {
	e.t.Helper()
	rec := e.do(http.MethodGet, "/api/v1/websites", email, "", "")
	var out struct {
		Items []websiteJSON `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
		e.t.Fatalf("listWebsites của %s: %d %s", email, rec.Code, rec.Body.String())
	}
	return out.Items
}

// Mỗi quyền của màn Website mở được danh sách; quyền khác, hay không quyền nào, thì 403 ở cả hai đường đọc. Shop khác không
// thấy và không mở được website của shop này.
func TestListWebsites_Permissions(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	site := e.sites(staffA)[0].ID.String()
	for i, perm := range websiteReaders() {
		email := "w" + string(rune('0'+i)) + "@elimaz.test"
		e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, email, "active"), []string{string(perm)}, "all", "")
		if got := e.sites(email); len(got) != 1 || got[0].Code != "elimaz" || !got[0].IsDefault || len(got[0].Blocks) != 6 {
			t.Errorf("%s: %+v", perm, got)
		}
		expect(t, string(perm), e.do(http.MethodGet, "/api/v1/websites/"+site, email, "", ""), http.StatusOK, "")
	}
	const other = "khac@elimaz.test"
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, other, "active"), []string{"order.read", "catalog.read"}, "all", "")
	e.staff.User(t, e.tenant, "trong@elimaz.test", "active")
	for _, email := range []string{other, "trong@elimaz.test"} {
		for _, path := range []string{"/api/v1/websites", "/api/v1/websites/" + site} {
			expect(t, email+" "+path, e.do(http.MethodGet, path, email, "", ""), http.StatusForbidden, codeForbidden)
		}
	}

	b := e.staff.Tenant(t, "B")
	e.staff.Grant(t, b, e.staff.User(t, b, "chu-b@elimaz.test", "active"), []string{"website.manage"}, "all", "")
	if got := e.sites("chu-b@elimaz.test"); len(got) != 1 || got[0].ID.String() == site {
		t.Errorf("shop B thấy website: %+v", got)
	}
	expect(t, "shop B mở website của A", e.do(http.MethodGet, "/api/v1/websites/"+site, "chu-b@elimaz.test", "", ""),
		http.StatusNotFound, codeNotFound)
}

// lastSeenAt trống khi website chưa gọi, có khi khóa đã dùng, trống lại khi khóa đó bị thu hồi; paused theo trạng thái nhận
// đơn. Khóa của website shop khác: tạo và xem đều 404.
func TestListWebsites_LastSeen(t *testing.T) {
	t.Parallel()
	e := newKeyAPIEnv(t)
	if w := e.sites(staffA)[0]; w.LastSeenAt != nil || w.Paused {
		t.Fatalf("website chưa gọi, đang nhận đơn: %+v", w)
	}
	id, _, _ := e.mustCreate(`{"websiteId":"` + e.sites(staffA)[0].ID.String() + `","name":"Web","permissions":["web.catalog.read"]}`)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), `UPDATE identity.service_keys SET last_used_at = '2026-12-27T03:00:00Z'`); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), `INSERT INTO ord.web_intake (tenant_id, website_id, paused, reason)
			SELECT tenant_id, id, true, 'Kiểm kho' FROM platform.websites WHERE tenant_id = $1 AND is_default`, e.tenant)
		return err //nolint:wrapcheck // test
	})
	if w := e.sites(staffA)[0]; w.LastSeenAt == nil || !strings.HasPrefix(*w.LastSeenAt, "2026-12-27T03:00:00") || !w.Paused {
		t.Fatalf("khóa đã dùng, đang tạm dừng: %+v", w)
	}
	expect(t, "thu hồi", e.do(http.MethodPost, "/api/v1/identity/service-keys/"+id+"/revoke", staffA, uuid.NewString(), `{"version":1}`),
		http.StatusOK, "")
	if w := e.sites(staffA)[0]; w.LastSeenAt != nil {
		t.Fatalf("khóa thu hồi không được tính: %+v", w)
	}

	const path = "/api/v1/identity/service-keys"
	expect(t, "xem khóa của website lạ", e.do(http.MethodGet, path+"?websiteId="+uuid.NewString(), staffA, "", ""),
		http.StatusNotFound, codeNotFound)
	code, out := e.create(uuid.NewString(), `{"websiteId":"`+uuid.NewString()+`","name":"X","permissions":["web.catalog.read"]}`)
	if code != http.StatusNotFound || out["error"] != codeNotFound {
		t.Fatalf("tạo khóa cho website lạ: %d %v", code, out)
	}
}
