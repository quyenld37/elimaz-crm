package facebook_test

import (
	"errors"
	"strconv"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/testkit/fakegraph"
)

// PageToken (Task 543): quyền lấy từ me/accounts (node Page không có tasks), token và tên lấy từ {page-id} với đúng
// access_token,name; Page nằm ở trang thứ hai của me/accounts vẫn thấy; Page không có trong me/accounts → không gọi
// node Page, trả ErrPageNotAccessible.
func TestPageToken_TasksFromAccounts(t *testing.T) {
	t.Parallel()
	e := newOutEnv(t)
	ids := make([]string, 0, 105)
	for i := range 105 {
		id := strconv.Itoa(2000000 + i)
		e.fg.AddPage(fakegraph.Page{ID: id, Name: "Shop " + id, Token: "EAAB-page-n" + id})
		ids = append(ids, id)
	}
	e.fg.AddUser(fakegraph.User{Code: "c1", Token: "EAAB-user-many", PageIDs: ids})
	last := ids[len(ids)-1]
	pt, info, err := e.ch.PageToken(t.Context(), "EAAB-user-many", last)
	if err != nil || pt != logging.Secret("EAAB-page-n"+last) || info.PageID != last || info.Name != "Shop "+last ||
		!info.CanMessage || !info.CanModerate {
		t.Fatalf("PageToken trang hai: %q, %+v, %v", pt, info, err)
	}
	acc := e.fg.Calls("me/accounts")
	if len(acc) != 2 || acc[1].Query.Get("after") == "" || !strings.Contains(acc[0].Query.Get("fields"), "tasks") {
		t.Fatalf("lời gọi me/accounts = %+v", acc)
	}
	node := e.fg.Calls(last)
	if len(node) != 1 || node[0].Query.Get("fields") != "access_token,name" {
		t.Fatalf("lời gọi node Page = %+v", node)
	}
	if _, _, err := e.ch.PageToken(t.Context(), "EAAB-user-many", testPageID); !errors.Is(err, channel.ErrPageNotAccessible) {
		t.Fatalf("Page không có trong me/accounts: %v", err)
	}
	if n := len(e.fg.Calls(testPageID)); n != 0 {
		t.Fatalf("Page không quản trị vẫn gọi node Page %d lần", n)
	}
}

// Lỗi mã 100 của Graph lúc kết nối (sai trường, sai tham số — lỗi tích hợp của CRM) → ErrConnectRequestInvalid, không
// phải từ chối quyền; mã 100 phụ mã 33 (đối tượng không có hay thiếu quyền), mã 200, 190 vẫn là từ chối (permanent,
// policy, auth) và không bị gắn ErrConnectRequestInvalid; token Page dán vào chỗ token người dùng → ErrPageNotAccessible.
// Thông điệp lỗi không chứa token.
func TestPageToken_IntegrationErrors(t *testing.T) {
	t.Parallel()
	e := newOutEnv(t)
	const user = "EAAB-user-int-0123456789"
	e.fg.AddUser(fakegraph.User{Code: "c1", Token: user, PageIDs: []string{testPageID}})
	for name, c := range map[string]struct {
		path    string
		spec    fakegraph.GraphErrorSpec
		invalid bool
		class   channel.ErrorClass
	}{
		"me/accounts sai trường": {"me/accounts", fakegraph.GraphErrorSpec{
			Code: 100, Type: "OAuthException",
			Message: "(#100) Tried accessing nonexisting field (tasks) " + user,
		}, true, channel.ErrorPermanent},
		"node Page sai trường": {testPageID, fakegraph.GraphErrorSpec{
			Code: 100, Type: "OAuthException",
			Message: "(#100) Tried accessing nonexisting field (tasks) on node type (Page)",
		}, true, channel.ErrorPermanent},
		"node Page không có": {testPageID, fakegraph.GraphErrorSpec{
			Code: 100, Subcode: 33, Type: "GraphMethodException",
			Message: "Unsupported get request. Object with ID does not exist",
		}, false, channel.ErrorPermanent},
		"thiếu quyền": {testPageID, fakegraph.GraphErrorSpec{
			Code: 200, Type: "OAuthException",
			Message: "(#200) Requires pages_messaging permission",
		}, false, channel.ErrorPolicy},
		"token hỏng": {"me/accounts", fakegraph.GraphErrorSpec{
			Code: 190, Type: "OAuthException",
			Message: "Error validating access token",
		}, false, channel.ErrorAuth},
	} {
		e.fg.FailNext(c.path, c.spec)
		_, _, err := e.ch.PageToken(t.Context(), user, testPageID)
		if err == nil || errors.Is(err, channel.ErrConnectRequestInvalid) != c.invalid || e.ch.ClassifyError(err) != c.class {
			t.Errorf("%s: %v (lớp %s), muốn lỗi tích hợp = %v, lớp %s", name, err, e.ch.ClassifyError(err), c.invalid, c.class)
		}
		if err != nil && strings.Contains(err.Error(), user) {
			t.Errorf("%s: lỗi lộ token: %v", name, err)
		}
	}
	// Dán nhầm token Page vào ô mã system user: me/accounts trên node Page trả mã 100 (accounts) → từ chối, không phải
	// lỗi tích hợp (máy giả trả như Graph thật).
	_, _, err := e.ch.PageToken(t.Context(), testToken, testPageID)
	if !errors.Is(err, channel.ErrPageNotAccessible) || errors.Is(err, channel.ErrConnectRequestInvalid) {
		t.Errorf("token Page: %v, muốn ErrPageNotAccessible", err)
	}
	e.fg.FailNext("me/accounts", fakegraph.GraphErrorSpec{Code: 100, Type: "OAuthException", Message: "(#100) bad field"})
	if _, err := e.ch.ListPages(t.Context(), user); !errors.Is(err, channel.ErrConnectRequestInvalid) {
		t.Errorf("ListPages lỗi 100: %v, muốn ErrConnectRequestInvalid", err)
	}
}
