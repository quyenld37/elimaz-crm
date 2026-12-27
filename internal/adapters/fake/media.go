package fake

import (
	"context"
	"strconv"

	"elimaz.com.vn/crm/internal/modules/channel"
)

// UploadedMedia là một tệp kênh giả đã nhận (chỉ loại, tên, cỡ; không giữ nội dung).
type UploadedMedia struct {
	ContentID, Kind, Name string
	Size                  int
}

// FailMedia làm các lần UploadMedia sau trả err (nil: nhận lại bình thường).
func (a *Chat) FailMedia(err error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.mediaErr = err
}

// Media trả bản sao các lần tải tệp đã tới kênh giả (cả lần bị từ chối: ContentID rỗng), theo thứ tự.
func (a *Chat) Media() []UploadedMedia {
	a.mu.Lock()
	defer a.mu.Unlock()
	return append([]UploadedMedia(nil), a.media...)
}

// UploadMedia ghi nhận một tệp và trả mã content-<n>, hay lỗi đặt bằng FailMedia.
func (a *Chat) UploadMedia(_ context.Context, _ channel.ChannelAccount, _ channel.Credentials, kind, name string, data []byte) (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	m := UploadedMedia{Kind: kind, Name: name, Size: len(data)}
	if a.mediaErr == nil {
		m.ContentID = "content-" + strconv.Itoa(len(a.media)+1)
	}
	a.media = append(a.media, m)
	return m.ContentID, a.mediaErr
}
