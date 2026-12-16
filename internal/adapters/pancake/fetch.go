package pancake

import (
	"context"
	"iter"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// maxConvPages: số trang hội thoại (60 hội thoại mỗi trang) tối đa của một lần hỏi bù; hỏi bù định kỳ chỉ cần trang đầu.
const maxConvPages = 5

func convListPath(pageID string) string {
	return "public_api/v2/pages/" + url.PathEscape(pageID) + "/conversations"
}

func messagesPath(pageID, convID string) string {
	return "public_api/v1/pages/" + url.PathEscape(pageID) + "/conversations/" + url.PathEscape(convID) + "/messages"
}

// Backfill đọc sự kiện từ since: hội thoại cập nhật từ since (mới nhất trước, tối đa maxConvPages trang), rồi 30 tin
// gần nhất của mỗi hội thoại đó, chỉ giữ tin từ since. Dừng ở lỗi đầu tiên (sự kiện đã trả vẫn dùng được). Mỗi hội
// thoại tốn 1 lời gọi; Pancake giới hạn 5 lời gọi mỗi giây mỗi page (429 → lỗi rate_limited cho bên gọi chờ).
func (c *Channel) Backfill(ctx context.Context, acc channel.ChannelAccount, cred channel.Credentials, since time.Time) iter.Seq2[webhooks.InboundEvent, error] {
	return func(yield func(webhooks.InboundEvent, error) bool) {
		convs, err := c.recentConversations(ctx, acc.ExternalID, cred, since)
		if err != nil {
			yield(webhooks.InboundEvent{}, err)
			return
		}
		for _, conv := range convs {
			msgs, err := c.messages(ctx, acc.ExternalID, cred, conv.ID)
			if err != nil {
				yield(webhooks.InboundEvent{}, err)
				return
			}
			evs, err := convEvents(conv, msgs, since)
			if err != nil {
				yield(webhooks.InboundEvent{}, err)
				return
			}
			for _, e := range evs {
				if !yield(e, nil) {
					return
				}
			}
		}
	}
}

// convEvents là sự kiện của các tin msgs (của hội thoại conv) từ since, khóa chống trùng có đuôi ":backfill".
func convEvents(conv conversation, msgs []message, since time.Time) ([]webhooks.InboundEvent, error) {
	var out []webhooks.InboundEvent
	for _, m := range msgs {
		if parseTime(m.InsertedAt).Before(since) {
			continue
		}
		evs, err := messageEvents(conv, m)
		if err != nil {
			return nil, err
		}
		for _, e := range evs {
			e.DedupeKey += ":" + webhooks.ViaBackfill
			out = append(out, e)
		}
	}
	return out, nil
}

// recentConversations đọc hội thoại của page cập nhật từ since, mới nhất trước.
func (c *Channel) recentConversations(ctx context.Context, pageID string, cred channel.Credentials, since time.Time) ([]conversation, error) {
	var out []conversation
	last := ""
	for range maxConvPages {
		q := url.Values{
			"since":    {strconv.FormatInt(since.Unix(), 10)},
			"until":    {strconv.FormatInt(c.o.Now().Add(time.Minute).Unix(), 10)},
			"order_by": {"updated_at"},
			"fields":   {"id,type,page_id,post_id,from,updated_at"},
		}
		if last != "" {
			q.Set("last_conversation_id", last)
		}
		var page struct {
			Conversations []conversation `json:"conversations"`
		}
		if err := c.client.Do(ctx, http.MethodGet, convListPath(pageID), cred.AccessToken, q, nil, &page); err != nil {
			return nil, err
		}
		for _, cv := range page.Conversations {
			if cv.PageID == "" {
				cv.PageID = pageID
			}
			if parseTime(cv.UpdatedAt).Before(since) {
				return out, nil
			}
			out = append(out, cv)
		}
		if len(page.Conversations) < 60 {
			return out, nil
		}
		last = page.Conversations[len(page.Conversations)-1].ID
	}
	return out, nil
}

// messages đọc 30 tin gần nhất của hội thoại convID.
func (c *Channel) messages(ctx context.Context, pageID string, cred channel.Credentials, convID string) ([]message, error) {
	var out struct {
		Messages []message `json:"messages"`
	}
	if err := c.client.Do(ctx, http.MethodGet, messagesPath(pageID, convID), cred.AccessToken, nil, nil, &out); err != nil {
		return nil, err
	}
	return out.Messages, nil
}

// FetchProfile đọc tên khách userID của page qua API đọc tin (trường conv_from); ảnh đại diện là đường công khai của
// Pancake (chuyển hướng tới ảnh trên CDN của Pancake), chỉ cho hội thoại kiểu Facebook (có PSID).
func (c *Channel) FetchProfile(ctx context.Context, acc channel.ChannelAccount, cred channel.Credentials, userID string) (channel.Profile, error) {
	var out struct {
		ConvFrom party `json:"conv_from"`
	}
	path := messagesPath(acc.ExternalID, conversationOf(acc.ExternalID, userID))
	if err := c.client.Do(ctx, http.MethodGet, path, cred.AccessToken, nil, nil, &out); err != nil {
		return channel.Profile{}, err
	}
	p := channel.Profile{Name: out.ConvFrom.Name}
	if conversationOf(acc.ExternalID, userID) != userID {
		p.AvatarURL = c.o.BaseURL + "/v1/pages/" + url.PathEscape(acc.ExternalID) + "/avatar/" + url.PathEscape(userID)
	}
	return p, nil
}
