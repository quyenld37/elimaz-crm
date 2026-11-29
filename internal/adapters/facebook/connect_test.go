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
	if len(node) != 1 || node[0].Query.Get("fields") != "access_token,name,picture.width(128).height(128){url}" {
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

// ListPages (Task 561): hỏi me/accounts kèm category và picture 128 px; trả ảnh (URL https của máy Meta), loại Page.
// URL ảnh không an toàn (http, máy lạ, IP, có user:pass, có access_token, quá 2048 ký tự) → bỏ ảnh, Page vẫn có.
// PageToken đọc ảnh trên node Page (access_token,name,picture…) cho tài khoản kênh.
func TestListPages_PictureCategory(t *testing.T) {
	t.Parallel()
	e := newOutEnv(t)
	const good = "https://scontent.xx.fbcdn.net/v/t39/p128x128/page.jpg?oh=abc&oe=6800"
	bad := map[string]string{
		"2001": "http://scontent.xx.fbcdn.net/page.jpg",
		"2002": "https://evil.example/page.jpg",
		"2003": "https://10.0.0.1/page.jpg",
		"2004": "https://u:p@scontent.xx.fbcdn.net/page.jpg",
		"2005": "https://scontent.xx.fbcdn.net/page.jpg?access_token=EAAB-leak",
		"2006": "https://scontent.xx.fbcdn.net/" + strings.Repeat("a", 2048),
		"2007": "https://scontent.xx.fbcdn.net/%zz",
		"2008": "https://notfbcdn.net/page.jpg",
	}
	ids := []string{"2000"}
	e.fg.AddPage(fakegraph.Page{ID: "2000", Name: "Shop ảnh", Token: "EAAB-page-2000", Category: "Clothing (Brand)", PictureURL: good})
	for id, u := range bad {
		e.fg.AddPage(fakegraph.Page{ID: id, Name: "Shop " + id, Token: "EAAB-page-" + id, PictureURL: u})
		ids = append(ids, id)
	}
	e.fg.AddUser(fakegraph.User{Code: "c1", Token: "EAAB-user-pic", PageIDs: ids})
	pages, err := e.ch.ListPages(t.Context(), "EAAB-user-pic")
	if err != nil || len(pages) != len(ids) {
		t.Fatalf("ListPages: %+v, %v", pages, err)
	}
	if p := pages[0]; p.PageID != "2000" || p.PictureURL != good || p.Category != "Clothing (Brand)" || !p.CanMessage {
		t.Errorf("Page có ảnh = %+v", p)
	}
	for _, p := range pages[1:] {
		if p.PictureURL != "" || p.Name == "" {
			t.Errorf("Page %s ảnh không an toàn vẫn nhận: %q (URL gốc %q)", p.PageID, p.PictureURL, bad[p.PageID])
		}
	}
	f := e.fg.Calls("me/accounts")[0].Query.Get("fields")
	if f != "id,name,tasks,category,picture.width(128).height(128){url}" {
		t.Errorf("fields me/accounts = %q", f)
	}
	_, info, err := e.ch.PageToken(t.Context(), "EAAB-user-pic", "2000")
	if err != nil || info.PictureURL != good || info.Name != "Shop ảnh" {
		t.Errorf("PageToken: %+v, %v", info, err)
	}
	if _, info, err := e.ch.PageToken(t.Context(), "EAAB-user-pic", "2005"); err != nil || info.PictureURL != "" {
		t.Errorf("PageToken ảnh có token: %+v, %v", info, err)
	}
}
