package pancake

import (
	"context"
	"net/http"
	"net/url"
	"strings"

	"elimaz.com.vn/crm/internal/modules/channel"
)

// snippetRunes là số ký tự đầu của bài được giữ (như adapter Facebook).
const snippetRunes = 200

// post là một bài viết của page (đọc thật 27/12/2026, ADR-55). Pancake chỉ biết bài từ lần đầu bài có bình luận.
type post struct {
	ID              string `json:"id"`
	Message         string `json:"message"`
	Type            string `json:"type"`
	StatusType      string `json:"status_type"`
	LiveVideoStatus string `json:"live_video_status"`
	InsertedAt      string `json:"inserted_at"`
	Attachments     struct {
		Data []struct {
			Type string `json:"type"`
			URL  string `json:"url"`
		} `json:"data"`
	} `json:"attachments"`
}

// FetchPost đọc bài postID: 200 ký tự đầu, giờ đăng, loại, link bài (chỉ Facebook: mã page là số thuần), link ảnh đầu tiên
// trên máy chủ Pancake. Pancake không có bài thì trả 200 kèm danh sách rỗng → lỗi lớp permanent (bên gọi coi là bài thiếu).
func (c *Channel) FetchPost(ctx context.Context, acc channel.ChannelAccount, cred channel.Credentials, postID string) (channel.PostInfo, error) {
	var out struct {
		Posts []post `json:"posts"`
	}
	path := "public_api/v1/pages/" + url.PathEscape(acc.ExternalID) + "/posts"
	if err := c.client.Do(ctx, http.MethodGet, path, cred.AccessToken, url.Values{"post_ids": {postID}}, nil, &out); err != nil {
		return channel.PostInfo{}, err
	}
	for _, p := range out.Posts {
		if p.ID == postID {
			return p.info(acc.ExternalID), nil
		}
	}
	return channel.PostInfo{}, &APIError{HTTPStatus: http.StatusNotFound, Message: "Pancake không có bài viết này"}
}

func (p post) info(pageID string) channel.PostInfo {
	kind := p.StatusType
	switch {
	case p.LiveVideoStatus != "" || p.Type == "livestream":
		kind = "live_video"
	case kind == "":
		kind = p.Type
	}
	text := []rune(p.Message)
	out := channel.PostInfo{
		ID: p.ID, Kind: kind, Snippet: string(text[:min(len(text), snippetRunes)]), CreatedTime: parseTime(p.InsertedAt),
	}
	if channel.PlatformOf(Key, pageID) == channel.PlatformFacebook {
		out.Permalink = "https://www.facebook.com/" + url.PathEscape(p.ID)
	}
	for _, a := range p.Attachments.Data {
		if a.Type == "photo" && strings.HasPrefix(a.URL, "https://") {
			out.PictureURL = a.URL
			break
		}
	}
	return out
}
