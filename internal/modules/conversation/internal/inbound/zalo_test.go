package inbound_test

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/pancake"
	"elimaz.com.vn/crm/internal/adapters/zalo"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// Mã trong các fixture Zalo (internal/adapters/zalo/testdata, mẫu theo tài liệu webhook của Zalo).
const (
	zaloOAExt  = "388613280878808645"
	zaloUser   = "246845883529197922"
	zaloAppID  = "325479237414084437"
	zaloMsgIn  = "96d3cdf3af150460909"
	zaloMsgOA  = "465928106db72e8cba7"
	zaloMsgAdm = "ff00ee11dd22cc33"
)

// deliverZalo tách fixture Zalo name bằng adapter thật rồi giao như webhook của nguồn zalo, chạy worker tới hết.
func (e *env) deliverZalo(name string) {
	e.t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "adapters", "zalo", "testdata", name))
	if err != nil {
		e.t.Fatal(err)
	}
	res, err := zalo.New(zalo.Options{AppID: zaloAppID}).Split(raw)
	if err != nil || len(res.Events) != 1 {
		e.t.Fatalf("%s: %v %+v", name, err, res)
	}
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, func(tx pgx.Tx) error {
		_, err := webhooks.EnqueueInbound(e.t.Context(), tx, queue.NewQueue(), e.tenant, zalo.Key, res.Events[0], time.Now().UTC(), webhooks.ViaWebhook)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	e.drain()
}

// Task 671: khách nhắn OA → hội thoại inbox của tài khoản Zalo, khách mới tên tạm "Khách Zalo" với danh tính zalo_uid
// (phạm vi mã OA); tin CRM gửi qua API (không admin_id) → own_echo_unmatched; tin nhân viên gửi từ OA Manager (có
// admin_id) → page_external; giao lại → không thêm tin.
func TestZaloInbound(t *testing.T) {
	t.Parallel()
	e := newEnvWith(t, nil, withZalo())
	e.deliverZalo("user_send_text.json")
	e.deliverZalo("oa_send_text.json")
	e.deliverZalo("oa_send_admin.json")
	e.deliverZalo("user_send_text.json")
	e.noDeadJobs()

	c := e.conversation(e.zaloOA, zaloUser)
	ms := e.messages(c.ID)
	if len(ms) != 3 {
		t.Fatalf("tin = %d, mong 3: %+v", len(ms), ms)
	}
	want := []struct{ dir, origin, ext string }{
		{"in", "customer", zaloMsgIn}, {"out", "own_echo_unmatched", zaloMsgOA}, {"out", "page_external", zaloMsgAdm},
	}
	for i, w := range want {
		if ms[i].Direction != w.dir || ms[i].Origin != w.origin || deref(ms[i].ExternalID) != w.ext {
			t.Errorf("tin %d: %s %s %s, mong %s %s %s", i, ms[i].Direction, ms[i].Origin, deref(ms[i].ExternalID), w.dir, w.origin, w.ext)
		}
	}
	ids := e.texts(`SELECT kind || '|' || scope || '|' || value FROM customer.customer_identities WHERE customer_id = $1`, c.CustomerID)
	if len(ids) != 1 || ids[0] != "zalo_uid|"+zaloOAExt+"|"+zaloUser {
		t.Errorf("danh tính khách: %v", ids)
	}
	if names := e.texts(`SELECT full_name FROM customer.customers WHERE id = $1`, c.CustomerID); len(names) != 1 || names[0] != "Khách Zalo" {
		t.Errorf("tên khách: %v", names)
	}
}

// deliverZaloPancake giao tin mid của khách uid nhắn OA zaloOAExt, tách bằng adapter Pancake thật (dạng mã đọc thật
// 30/12/2026: page "zl_<OA>", hội thoại "zl_<OA>_<khách>", người gửi "zl_<khách>").
func (e *env) deliverZaloPancake(uid, mid string) {
	e.t.Helper()
	page := "zl_" + zaloOAExt
	conv := page + "_" + uid
	raw := `{"page_id":"` + page + `","event_type":"messaging","data":{"conversation":{"id":"` + conv + `","page_id":"` + page +
		`","type":"INBOX","post_id":null,"from":{"id":"zl_` + uid + `","name":"x"}},"message":{"id":"` + mid +
		`","conversation_id":"` + conv + `","type":"INBOX","message":"alo","original_message":"alo","from":{"id":"zl_` + uid +
		`","name":"x"},"inserted_at":"2026-12-30T05:00:00.000000","attachments":[],"parent_id":null}}}`
	res, err := pancake.New(pancake.Options{}).Split([]byte(raw))
	if err != nil || len(res.Events) != 1 {
		e.t.Fatalf("tách gói Pancake: %v %+v", err, res)
	}
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, func(tx pgx.Tx) error {
		_, err := webhooks.EnqueueInbound(e.t.Context(), tx, queue.NewQueue(), e.tenant, pancake.Key, res.Events[0], time.Now().UTC(), webhooks.ViaBackfill)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	e.drain()
}

// Chuyển Zalo OA sang Pancake: khách đã nhắn qua đường nối thẳng nhắn tiếp qua Pancake → hội thoại mới ở tài khoản
// Pancake nhưng vẫn hồ sơ khách cũ, không thêm danh tính. Khách mới → "Khách Zalo", danh tính zalo_uid mã trần.
func TestZaloViaPancake_SameCustomer(t *testing.T) {
	t.Parallel()
	e := newEnvWith(t, nil, withZalo())
	e.deliverZalo("user_send_text.json")
	e.deliverZaloPancake(zaloUser, "zl_m1")
	const newUser = "7012345678901234567"
	e.deliverZaloPancake(newUser, "zl_m2")
	e.noDeadJobs()

	old := e.conversation(e.zaloOA, zaloUser)
	moved := e.conversation(e.zaloPancake, "zl_"+zaloOAExt+"_"+zaloUser)
	if moved.CustomerID != old.CustomerID {
		t.Errorf("khách qua Pancake %s, mong hồ sơ cũ %s", moved.CustomerID, old.CustomerID)
	}
	fresh := e.conversation(e.zaloPancake, "zl_"+zaloOAExt+"_"+newUser)
	for _, c := range []struct {
		id   uuid.UUID
		user string
	}{{old.CustomerID, zaloUser}, {fresh.CustomerID, newUser}} {
		ids := e.texts(`SELECT kind || '|' || scope || '|' || value FROM customer.customer_identities WHERE customer_id = $1`, c.id)
		if len(ids) != 1 || ids[0] != "zalo_uid|"+zaloOAExt+"|"+c.user {
			t.Errorf("danh tính khách %s: %v", c.user, ids)
		}
	}
	if names := e.texts(`SELECT full_name FROM customer.customers WHERE id = $1`, fresh.CustomerID); len(names) != 1 || names[0] != "Khách Zalo" {
		t.Errorf("tên khách mới: %v", names)
	}
}
