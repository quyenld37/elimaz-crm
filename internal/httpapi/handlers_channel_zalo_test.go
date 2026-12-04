package httpapi

import (
	"bytes"
	"context"
	"net/http"
	"net/url"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/channel/channeltest"
	"elimaz.com.vn/crm/internal/platform/logging"
)

const zaloTestOA = "388613280878808645"

// zaloOAFake là adapter Zalo giả của test API: phần nhắn tin của ConnectorAdapter (khóa "zalo") và OAConnector; mã
// "code-ok" đổi ra cặp token của OA zaloTestOA, mã khác bị Zalo từ chối.
type zaloOAFake struct{ *channeltest.ConnectorAdapter }

func (zaloOAFake) AuthorizeURL(state string) (string, error) {
	return "https://oauth.zaloapp.com/v4/oa/permission?state=" + url.QueryEscape(state), nil
}

func (zaloOAFake) ExchangeCode(_ context.Context, code, _ string) (channel.OATokens, error) {
	if code != "code-ok" {
		return channel.OATokens{}, channeltest.ErrConnectAuth
	}
	now := time.Now().UTC()
	return channel.OATokens{Access: "zacc-1", Refresh: "zref-1", AccessExpiresAt: now.Add(25 * time.Hour), RefreshExpiresAt: now.Add(80 * 24 * time.Hour)}, nil
}

func (zaloOAFake) RefreshToken(context.Context, logging.Secret) (channel.OATokens, error) {
	return channel.OATokens{}, channeltest.ErrConnectAuth
}

func (zaloOAFake) OAInfo(context.Context, logging.Secret) (channel.PageInfo, error) {
	return channel.PageInfo{PageID: zaloTestOA, Name: "Elimaz fashion"}, nil
}

func newZaloEnv(t *testing.T) *ccEnv {
	t.Helper()
	return newCCBase(t, zaloOAFake{channeltest.NewConnectorAdapter("zalo")}, time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC), nil)
}

func (e *ccEnv) zaloState() string {
	e.t.Helper()
	return e.startStateAt(ccOwner, "/api/v1/channels/zalo/oauth/start")
}

// Task 673: start trả địa chỉ xin quyền có state 43 ký tự (thiếu channel.manage → 403); connect đổi mã, nối OA
// (kênh zalo, chỉ xem, không token trong câu trả lời); dùng lại state → 400 oauth_state_invalid; mã bị Zalo từ chối
// → 400; oaId khác OA của token → 422 page_not_accessible.
func TestChannelConnect_ZaloOA(t *testing.T) {
	t.Parallel()
	e := newZaloEnv(t)
	if rec := e.post(ccSale, "/api/v1/channels/zalo/oauth/start", ""); rec.Code != http.StatusForbidden {
		t.Errorf("sale start: %d", rec.Code)
	}
	st := e.zaloState()
	if !ccStateRe.MatchString(st) {
		t.Fatalf("state %q", st)
	}
	rec := e.post(ccOwner, "/api/v1/channels/zalo/oauth/connect", `{"code":"code-ok","state":"`+st+`","oaId":"`+zaloTestOA+`"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("connect: %d %s", rec.Code, rec.Body.String())
	}
	body := decodeJSON(t, rec)
	if body["channel"] != "zalo" || body["externalId"] != zaloTestOA || body["sendMode"] != "read_only" {
		t.Errorf("tài khoản: %v", body)
	}
	if bytes.Contains(rec.Body.Bytes(), []byte("zacc")) || bytes.Contains(rec.Body.Bytes(), []byte("zref")) {
		t.Errorf("câu trả lời chứa token: %s", rec.Body.String())
	}
	if rec := e.post(ccOwner, "/api/v1/channels/zalo/oauth/connect", `{"code":"code-ok","state":"`+st+`"}`); rec.Code != http.StatusBadRequest {
		t.Errorf("dùng lại state: %d %s", rec.Code, rec.Body.String())
	}
	if rec := e.post(ccOwner, "/api/v1/channels/zalo/oauth/connect", `{"code":"code-bad","state":"`+e.zaloState()+`"}`); rec.Code != http.StatusBadRequest {
		t.Errorf("mã bị từ chối: %d %s", rec.Code, rec.Body.String())
	}
	if rec := e.post(ccOwner, "/api/v1/channels/zalo/oauth/connect", `{"code":"code-ok","state":"`+e.zaloState()+`","oaId":"1"}`); rec.Code != http.StatusUnprocessableEntity {
		t.Errorf("OA khác: %d %s", rec.Code, rec.Body.String())
	}
}
