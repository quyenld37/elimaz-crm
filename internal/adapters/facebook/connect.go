package facebook

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// ErrNoToken báo Meta trả lời không có access_token khi đổi mã hay lấy token Page.
var ErrNoToken = errors.New("facebook: Meta không trả token")

const (
	// pictureField: ảnh đại diện Page 128 px (thẻ chọn Page 56 px trên màn hình 2x), chỉ lấy url.
	pictureField = "picture.width(128).height(128){url}"
	// maxPictureURL: URL ảnh dài hơn bị bỏ (cột channel_accounts.picture_url giới hạn cùng độ dài).
	maxPictureURL = 2048
	// listPagesLimit, listPagesMax: số Page mỗi trang me/accounts và số trang đọc tối đa.
	listPagesLimit = 100
	listPagesMax   = 10
)

type tokenReply struct {
	AccessToken string `json:"access_token"`
}

// ExchangeCode đổi mã đăng nhập Facebook (redirect_uri là OAuthRedirectURL) lấy token người dùng, rồi đổi token đó lấy
// token dài hạn (grant_type=fb_exchange_token): token Page lấy từ token dài hạn không hết hạn.
func (c *Channel) ExchangeCode(ctx context.Context, code string) (logging.Secret, error) {
	q := url.Values{
		"client_id": {c.o.AppID}, "client_secret": {string(c.o.AppSecret)}, "redirect_uri": {c.o.OAuthRedirectURL}, "code": {code},
	}
	short, err := c.oauthToken(ctx, q)
	if err != nil {
		return "", err
	}
	q = url.Values{
		"grant_type": {"fb_exchange_token"}, "client_id": {c.o.AppID}, "client_secret": {string(c.o.AppSecret)},
		"fb_exchange_token": {string(short)},
	}
	return c.oauthToken(ctx, q)
}

func (c *Channel) oauthToken(ctx context.Context, q url.Values) (logging.Secret, error) {
	var out tokenReply
	if _, err := c.client.Do(ctx, http.MethodGet, "oauth/access_token", "", q, nil, &out); err != nil {
		return "", err
	}
	if out.AccessToken == "" {
		return "", ErrNoToken
	}
	return logging.Secret(out.AccessToken), nil
}

type pageReply struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	AccessToken string   `json:"access_token"`
	Tasks       []string `json:"tasks"`
	Category    string   `json:"category"`
	Picture     struct {
		Data struct {
			URL string `json:"url"`
		} `json:"data"`
	} `json:"picture"`
}

func (c *Channel) info(p pageReply) channel.PageInfo {
	has := func(t string) bool { return slices.Contains(p.Tasks, t) || slices.Contains(p.Tasks, "MANAGE") }
	return channel.PageInfo{
		PageID: p.ID, Name: p.Name, Category: p.Category, PictureURL: c.pictureURL(p.Picture.Data.URL),
		CanMessage: has("MESSAGING"), CanModerate: has("MODERATE"),
	}
}

// pictureURL trả raw khi là URL ảnh an toàn để lưu và cho màn hình mở: không quá maxPictureURL, đọc được, qua kiểm tên
// máy của bộ tải tệp (https, không user:pass, không IP, máy thuộc AttachmentHosts), không có tham số access_token; không
// thì rỗng (Page vẫn dùng được, màn hình vẽ chữ viết tắt).
func (c *Channel) pictureURL(raw string) string {
	if raw == "" || len(raw) > maxPictureURL {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || c.client.dl.checkURL(u) != nil || u.Query().Has("access_token") {
		return ""
	}
	return raw
}

// ListPages liệt kê các Page người dùng quản trị (me/accounts, theo trang, tối đa 1 000 Page), kèm quyền nhắn tin
// (task MESSAGING) và kiểm duyệt (MODERATE; task MANAGE gồm cả hai), loại Page và ảnh đại diện 128 px (Task 561).
func (c *Channel) ListPages(ctx context.Context, userToken logging.Secret) ([]channel.PageInfo, error) {
	var pages []channel.PageInfo
	err := c.eachAccount(ctx, userToken, "id,name,tasks,category,"+pictureField, func(p pageReply) bool {
		pages = append(pages, c.info(p))
		return true
	})
	if err != nil {
		return nil, connectGraphError(err)
	}
	return pages, nil
}

// eachAccount đọc cạnh me/accounts của token (người dùng hay system user) theo trang (listPagesLimit Page mỗi trang,
// tối đa listPagesMax trang), gọi fn với từng Page tới khi fn trả false hay hết trang.
func (c *Channel) eachAccount(ctx context.Context, token logging.Secret, fields string, fn func(pageReply) bool) error {
	q := url.Values{"fields": {fields}, "limit": {strconv.Itoa(listPagesLimit)}}
	for range listPagesMax {
		var out struct {
			Data   []pageReply `json:"data"`
			Paging struct {
				Cursors struct {
					After string `json:"after"`
				} `json:"cursors"`
				Next string `json:"next"`
			} `json:"paging"`
		}
		if _, err := c.client.Do(ctx, http.MethodGet, "me/accounts", token, q, nil, &out); err != nil {
			return err
		}
		for _, p := range out.Data {
			if !fn(p) {
				return nil
			}
		}
		if out.Paging.Next == "" || out.Paging.Cursors.After == "" {
			return nil
		}
		q.Set("after", out.Paging.Cursors.After)
	}
	return nil
}

// PageToken lấy token Page pageID bằng token người dùng hay token system user. Quyền (tasks) chỉ có trên cạnh
// me/accounts, không có trên node Page (Graph trả lỗi 100 khi hỏi tasks trên {page-id}, Task 543): đọc me/accounts lọc
// đúng pageID (không có → channel.ErrPageNotAccessible), rồi đọc {page-id}?fields=access_token,name.
func (c *Channel) PageToken(ctx context.Context, token logging.Secret, pageID string) (logging.Secret, channel.PageInfo, error) {
	var tasks []string
	found := false
	err := c.eachAccount(ctx, token, "id,tasks", func(p pageReply) bool {
		if p.ID == pageID {
			tasks, found = p.Tasks, true
		}
		return !found
	})
	switch {
	case notUserToken(err):
		return "", channel.PageInfo{}, fmt.Errorf("token không phải token người dùng hay system user: %w: %w", channel.ErrPageNotAccessible, err)
	case err != nil:
		return "", channel.PageInfo{}, connectGraphError(err)
	case !found:
		return "", channel.PageInfo{}, channel.ErrPageNotAccessible
	}
	var out pageReply
	q := url.Values{"fields": {"access_token,name," + pictureField}}
	if _, err := c.client.Do(ctx, http.MethodGet, pageID, token, q, nil, &out); err != nil {
		return "", channel.PageInfo{}, connectGraphError(err)
	}
	if out.AccessToken == "" {
		return "", channel.PageInfo{}, ErrNoToken
	}
	out.ID, out.Tasks = pageID, tasks
	return logging.Secret(out.AccessToken), c.info(out), nil
}

// notUserToken báo lỗi me/accounts vì token không phải token người dùng hay system user (vd dán nhầm token Page vào ô
// mã system user): Graph trả mã 100 "Tried accessing nonexisting field (accounts) on node type (Page)" — lỗi nhập
// của người dùng, không phải lỗi tích hợp. Graph không có phụ mã riêng cho ca này nên phải đọc thông điệp.
func notUserToken(err error) bool {
	ge, ok := asGraphError(err)
	return ok && ge.Code == 100 && strings.Contains(ge.Message, "nonexisting field (accounts)")
}

// connectGraphError gắn channel.ErrConnectRequestInvalid cho lỗi Graph mã 100 (trường không có, tham số sai — lỗi tích
// hợp của CRM, Task 543), trừ phụ mã 33 (đối tượng không có hay token không đọc được: từ chối thật); lỗi khác giữ
// nguyên. Lỗi gốc đã che token (decodeError).
func connectGraphError(err error) error {
	if ge, ok := asGraphError(err); ok && ge.Code == 100 && ge.Subcode != 33 {
		return fmt.Errorf("%w: %w", channel.ErrConnectRequestInvalid, err)
	}
	return err
}

// Subscribe đăng ký app CRM nhận webhook của Page với fields (nil: đủ 11 trường channel.WebhookFields).
func (c *Channel) Subscribe(ctx context.Context, acc channel.ChannelAccount, cred channel.Credentials, fields []string) error {
	if fields == nil {
		fields = channel.WebhookFields()
	}
	body := map[string]string{"subscribed_fields": strings.Join(fields, ",")}
	_, err := c.client.Do(ctx, http.MethodPost, acc.ExternalID+"/subscribed_apps", cred.AccessToken, nil, body, nil)
	return err
}

// Unsubscribe hủy đăng ký webhook của app CRM trên Page.
func (c *Channel) Unsubscribe(ctx context.Context, acc channel.ChannelAccount, cred channel.Credentials) error {
	_, err := c.client.Do(ctx, http.MethodDelete, acc.ExternalID+"/subscribed_apps", cred.AccessToken, nil, nil, nil)
	return err
}
