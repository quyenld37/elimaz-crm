package inbound_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/pancake"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// Mã OA và mã khách dạng Zalo cấp (số giả).
const (
	zaloOAExt = "388613280878808645"
	zaloUser  = "246845883529197922"
)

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

// zaloCustomer tạo khách đã có danh tính Zalo uid của OA zaloOAExt (như đường nối thẳng cũ để lại), trả id.
func (e *env) zaloCustomer(uid string) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		w := customer.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue(), Realtime: e.bus}
		c, err := w.FindOrCreateByIdentity(e.t.Context(), tx, customer.ChannelIdentity{
			Kind: string(customer.IdentityZaloUID), Scope: zaloOAExt, Value: uid, DisplayName: "Khách cũ",
		}, customer.Actor{Type: customer.ActorSystem}, time.Now().UTC())
		id = c.CustomerID
		return err //nolint:wrapcheck // test
	})
	return id
}

// Chuyển Zalo OA sang Pancake: khách đã có danh tính từ đường nối thẳng cũ nhắn qua Pancake → hội thoại ở tài
// khoản Pancake nhưng vẫn hồ sơ khách cũ, không thêm danh tính. Khách mới → "Khách Zalo", danh tính zalo_uid mã trần.
func TestZaloViaPancake_SameCustomer(t *testing.T) {
	t.Parallel()
	e := newEnvWith(t, nil, withZalo())
	old := e.zaloCustomer(zaloUser)
	e.deliverZaloPancake(zaloUser, "zl_m1")
	const newUser = "7012345678901234567"
	e.deliverZaloPancake(newUser, "zl_m2")
	e.noDeadJobs()

	moved := e.conversation(e.zaloPancake, "zl_"+zaloOAExt+"_"+zaloUser)
	if moved.CustomerID != old {
		t.Errorf("khách qua Pancake %s, mong hồ sơ cũ %s", moved.CustomerID, old)
	}
	fresh := e.conversation(e.zaloPancake, "zl_"+zaloOAExt+"_"+newUser)
	for _, c := range []struct {
		id   uuid.UUID
		user string
	}{{old, zaloUser}, {fresh.CustomerID, newUser}} {
		ids := e.texts(`SELECT kind || '|' || scope || '|' || value FROM customer.customer_identities WHERE customer_id = $1`, c.id)
		if len(ids) != 1 || ids[0] != "zalo_uid|"+zaloOAExt+"|"+c.user {
			t.Errorf("danh tính khách %s: %v", c.user, ids)
		}
	}
	if names := e.texts(`SELECT full_name FROM customer.customers WHERE id = $1`, fresh.CustomerID); len(names) != 1 || names[0] != "Khách Zalo" {
		t.Errorf("tên khách mới: %v", names)
	}
}
