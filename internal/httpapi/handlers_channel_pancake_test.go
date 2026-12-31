package httpapi

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/channel/channeltest"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

const (
	pkPage  = "1487000000000001"
	pkToken = "pk-token-bi-mat"
)

// pancakeFake là adapter Pancake giả: đúng pkToken thì đọc được trang (tên "Nàng thử"); "ban" là lỗi tạm; mã khác bị từ chối.
type pancakeFake struct{ *channeltest.ConnectorAdapter }

func (pancakeFake) HealthCheck(_ context.Context, _ channel.ChannelAccount, cred channel.Credentials) (channel.Health, error) {
	switch cred.AccessToken {
	case pkToken:
		return channel.Health{TokenValid: true, PermissionsOK: true, WebhookSubscribed: true, PageName: "Nàng thử"}, nil
	case "ban":
		return channel.Health{}, errors.New("pancake bận")
	}
	return channel.Health{}, nil
}

func newPancakeEnv(t *testing.T) *ccEnv {
	t.Helper()
	return newCCBase(t, pancakeFake{channeltest.NewConnectorAdapter(channel.ChannelPancake)}, time.Date(2027, 1, 1, 3, 0, 0, 0, time.UTC), nil)
}

// Kiểm mã: đúng → nền tảng, tên; sai → 422; lỗi tạm → 503; thiếu quyền → 403; không ghi tài khoản nào.
func TestPancakePage_Check(t *testing.T) {
	t.Parallel()
	e := newPancakeEnv(t)
	const path = "/api/v1/channels/pancake/check"
	rec := e.post(ccOwner, path, `{"pageId":"`+pkPage+`","token":"`+pkToken+`"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("kiểm: %d %s", rec.Code, rec.Body.String())
	}
	if b := decodeJSON(t, rec); b["platform"] != "facebook" || b["name"] != "Nàng thử" {
		t.Errorf("kết quả kiểm: %v", b)
	}
	expect(t, "bị từ chối", e.post(ccOwner, path, `{"pageId":"`+pkPage+`","token":"sai"}`), http.StatusUnprocessableEntity, "page_not_accessible")
	expect(t, "bị từ chối", e.post(ccOwner, path, `{"pageId":"`+pkPage+`","token":"ban"}`), http.StatusServiceUnavailable, "retry_later")
	if rec := e.post(ccSale, path, `{"pageId":"`+pkPage+`","token":"`+pkToken+`"}`); rec.Code != http.StatusForbidden {
		t.Errorf("nhân viên không có channel.manage: %d", rec.Code)
	}
	if n := e.pancakeAccounts(); n != 0 {
		t.Errorf("kiểm mã mà có %d tài khoản kênh", n)
	}
}

// Nối trang: chỉ xem, không token trong câu trả lời hay audit; nối lại cùng trang không thêm tài khoản, vẫn kéo lại tin
// (trang có thể đã mất kết nối từ lần trước); mã sai → không lưu gì.
func TestPancakePage_Connect(t *testing.T) {
	t.Parallel()
	e := newPancakeEnv(t)
	const path = "/api/v1/channels/pancake/pages"
	expect(t, "bị từ chối", e.post(ccOwner, path, `{"pageId":"`+pkPage+`","token":"sai","name":"A"}`), http.StatusUnprocessableEntity, "page_not_accessible")
	expect(t, "bị từ chối", e.post(ccOwner, path, `{"pageId":"`+pkPage+`","token":"`+pkToken+`","name":"  "}`), http.StatusUnprocessableEntity, "invalid_input")
	if n := e.pancakeAccounts(); n != 0 {
		t.Fatalf("bị từ chối mà có %d tài khoản kênh", n)
	}
	if rec := e.post(ccSale, path, `{"pageId":"`+pkPage+`","token":"`+pkToken+`","name":"A"}`); rec.Code != http.StatusForbidden {
		t.Errorf("nhân viên không có channel.manage: %d", rec.Code)
	}
	for _, name := range []string{" Nàng thử ", "Nàng thử 2"} {
		rec := e.post(ccOwner, path, `{"pageId":"`+pkPage+`","token":"`+pkToken+`","name":"`+name+`"}`)
		if rec.Code != http.StatusOK {
			t.Fatalf("nối: %d %s", rec.Code, rec.Body.String())
		}
		if bytes.Contains(rec.Body.Bytes(), []byte(pkToken)) {
			t.Error("câu trả lời chứa mã truy cập")
		}
		b := decodeJSON(t, rec)
		if b["channel"] != "pancake" || b["externalId"] != pkPage || b["sendMode"] != "read_only" || b["status"] != "active" {
			t.Errorf("tài khoản: %v", b)
		}
	}
	if n := e.pancakeAccounts(); n != 1 {
		t.Errorf("có %d tài khoản kênh, muốn 1", n)
	}
	backfills := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM platform.jobs WHERE kind = $1`, channel.BackfillKind)
	leaked := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs a WHERE a::text LIKE '%' || $1 || '%'`, pkToken)
	if backfills != 2 || leaked != 0 {
		t.Errorf("lệnh kéo tin = %d (muốn 2), dòng audit có mã truy cập = %d (muốn 0)", backfills, leaked)
	}
}

// Trang đang gửi thật thay mã: vẫn gửi thật. Trang của shop khác → 409, không thêm tài khoản.
func TestPancakePage_Reconnect(t *testing.T) {
	t.Parallel()
	e := newPancakeEnv(t)
	const path = "/api/v1/channels/pancake/pages"
	e.staff.ChannelAccount(t, e.tenant, channel.ChannelPancake, pkPage, "Nàng thử")
	e.staff.ExecSQL(t, e.tenant, `UPDATE channel.channel_accounts SET send_mode = 'enabled', status = 'degraded' WHERE external_id = $1`, pkPage)
	rec := e.post(ccOwner, path, `{"pageId":"`+pkPage+`","token":"`+pkToken+`","name":"Nàng thử"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("nối lại: %d %s", rec.Code, rec.Body.String())
	}
	if b := decodeJSON(t, rec); b["sendMode"] != "enabled" || b["status"] != "active" {
		t.Errorf("sau khi thay mã: %v", b)
	}
	other := e.staff.Tenant(t, "B")
	if err := tenancy.WithTenant(t.Context(), e.staff.App, other, func(tx pgx.Tx) error {
		return tenancy.PutRoute(t.Context(), tx, "pancake_page", "2000")
	}); err != nil {
		t.Fatal(err)
	}
	expect(t, "trang của shop khác", e.post(ccOwner, path, `{"pageId":"2000","token":"`+pkToken+`","name":"A"}`),
		http.StatusConflict, "page_connected_elsewhere")
	if n := e.pancakeAccounts(); n != 1 {
		t.Errorf("có %d tài khoản kênh, muốn 1", n)
	}
}

func (e *ccEnv) pancakeAccounts() int {
	e.t.Helper()
	return e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM channel.channel_accounts WHERE channel = $1`, channel.ChannelPancake)
}
