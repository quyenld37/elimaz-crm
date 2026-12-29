package send

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/access"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/deps"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/schedules"
)

// Ảnh, video nhân viên gửi thẳng qua kênh (HC-5, ADR-54): CheckMedia (transaction ngắn) → MediaTarget.Upload (gọi kênh,
// ngoài transaction) → SaveMedia (ghi mã tệp) → Send với Input.MediaID. CRM không giữ nội dung, tên tệp, link.

const (
	// Cỡ tối đa của một tệp (byte): tài liệu Pancake ghi ảnh 500 KB, tệp khác 15 MB.
	maxImageSize = 500_000
	maxVideoSize = 15_000_000
	attachVideo  = "video"
	// attachPending: tệp đã lên kênh, CRM chưa có link xem lại (link về cùng bản sao của tin).
	attachPending = "pending"
	// mediaTTL là hạn dùng mã tệp của kênh (tự đặt: tài liệu chỉ nói "có hạn").
	mediaTTL = time.Hour
	// MediaSniffLen là số byte đầu đủ để SniffMedia nhận dạng.
	MediaSniffLen = 12
)

// Lịch dọn mã tệp cũ.
const (
	MediaCleanupSchedule = "conversation.media_cleanup"
	mediaCleanupEvery    = time.Hour
	mediaKeep            = 7 * 24 * time.Hour
)

// Lỗi của đường tải tệp.
var (
	// ErrMediaType: tệp không phải JPEG, PNG, WebP, MP4, MOV (422 file_type_not_allowed).
	ErrMediaType = errors.New("conversation: loại tệp không gửi được")
	// ErrMediaTooLarge: ảnh quá 500.000 byte, video quá 15.000.000 byte (413 body_too_large).
	ErrMediaTooLarge = errors.New("conversation: tệp quá lớn")
	// ErrMediaUnsupported: kênh của Page không nhận, hay chưa bật nhận tệp thẳng (422 media_not_supported).
	ErrMediaUnsupported = errors.New("conversation: kênh không nhận tệp tải thẳng")
)

// MediaType là loại tệp nhận dạng theo nội dung: Kind (image, video), cỡ tối đa, tên trung tính gửi cho kênh.
type MediaType struct {
	Kind     string
	MaxBytes int64
	name     string
}

// SniffMedia nhận dạng loại tệp theo các byte đầu (từ MediaSniffLen byte); không tin tên tệp hay Content-Type. Loại
// khác JPEG, PNG, WebP, MP4, MOV (kể cả HEIC, AVIF, tệp chỉ có tiếng) → ErrMediaType.
func SniffMedia(head []byte) (MediaType, error) {
	image := func(name string) (MediaType, error) {
		return MediaType{Kind: attachImage, MaxBytes: maxImageSize, name: name}, nil
	}
	video := func(name string) (MediaType, error) {
		return MediaType{Kind: attachVideo, MaxBytes: maxVideoSize, name: name}, nil
	}
	switch {
	case len(head) < MediaSniffLen:
		return MediaType{}, ErrMediaType
	case bytes.HasPrefix(head, []byte("\xff\xd8\xff")):
		return image("anh.jpg")
	case bytes.HasPrefix(head, []byte("\x89PNG\r\n\x1a\n")):
		return image("anh.png")
	case string(head[:4]) == "RIFF" && string(head[8:12]) == "WEBP":
		return image("anh.webp")
	case string(head[4:8]) != "ftyp":
		return MediaType{}, ErrMediaType
	}
	brand := string(head[8:12])
	switch {
	case brand == "qt  ":
		return video("video.mov")
	case slices.Contains([]string{"isom", "iso2", "iso3", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "MSNV", "dash"}, brand):
		return video("video.mp4")
	}
	return MediaType{}, ErrMediaType
}

// MediaTarget là nơi nhận tệp: hội thoại đã kiểm được gửi, tài khoản kênh, token.
type MediaTarget struct {
	conv uuid.UUID
	acc  channel.ChannelAccount
	cred channel.Credentials
	ad   channel.MessagingAdapter
	up   channel.MediaUploader
}

// CheckMedia kiểm nhân viên u gửi được tệp vào hội thoại hộp thư conversationID lúc now, trong tx chỉ đọc của bên gọi,
// không khóa: quyền conversation.reply trên Page (không có → access.ErrNotFound), Page chỉ xem → ErrReadOnly, SendPolicy
// → *NotAllowedError, kênh không nhận tệp → ErrMediaUnsupported, chưa có token → *NotAllowedError no_permission.
func CheckMedia(ctx context.Context, tx pgx.Tx, env Env, keys *fieldcrypt.Keyring, u identity.AuthUser, conversationID uuid.UUID,
	now time.Time,
) (MediaTarget, error) {
	c, err := store.New(tx).GetConversationForSend(ctx, conversationID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return MediaTarget{}, access.ErrNotFound
	case err != nil:
		return MediaTarget{}, fmt.Errorf("đọc hội thoại để gửi tệp: %w", err)
	}
	if err := access.Require(u, permReply, c.ChannelAccountID); err != nil {
		return MediaTarget{}, err //nolint:wrapcheck // sentinel của access
	}
	if c.Kind != kindInbox {
		return MediaTarget{}, ErrInvalidInput
	}
	acc, err := channel.Account(ctx, tx, c.ChannelAccountID)
	if err != nil {
		return MediaTarget{}, err //nolint:wrapcheck // channel đã bọc việc đang làm
	}
	// Thẻ nhân viên hỏi lại lúc gửi tin: ở đây chỉ cần còn một cách gửi.
	if err := allowed(env.Registry, c, acc, true, false, now.UTC()); err != nil {
		return MediaTarget{}, env.countBlocked(acc.ID, err)
	}
	t := MediaTarget{conv: c.ID, acc: acc, ad: adapterOf(env.Registry, acc)}
	var ok bool
	if t.up, ok = t.ad.(channel.MediaUploader); !ok || !t.ad.Features().MediaUpload {
		return MediaTarget{}, ErrMediaUnsupported
	}
	t.cred, err = channel.CredentialsFor(ctx, tx, keys, acc.ID)
	switch {
	case errors.Is(err, channel.ErrNoKeyring), errors.Is(err, channel.ErrNoCredentials):
		return MediaTarget{}, &NotAllowedError{Reason: channel.DenyNoPermission}
	case err != nil:
		return MediaTarget{}, err //nolint:wrapcheck // channel đã bọc việc đang làm
	}
	return t, nil
}

// Upload đưa tệp data loại typ lên kênh (ngoài transaction), trả mã tệp của kênh. Kênh từ chối tệp →
// ErrAttachmentRejected; token hỏng → *NotAllowedError no_permission; lỗi tạm, không rõ → db.ErrRetryLater (tải lại an
// toàn: khách chưa nhận gì). Lỗi không mang nội dung trả lời của kênh.
func (t MediaTarget) Upload(ctx context.Context, typ MediaType, data []byte) (string, error) {
	id, err := t.up.UploadMedia(ctx, t.acc, t.cred, typ.Kind, typ.name, data)
	if err == nil {
		return id, nil
	}
	out := &uploadError{err: db.ErrRetryLater}
	if l, ok := errors.AsType[labeled](err); ok {
		out.label = l.Label()
	}
	switch t.ad.ClassifyError(err) {
	case channel.ErrorAuth:
		out.err = &NotAllowedError{Reason: channel.DenyNoPermission}
	case channel.ErrorPolicy, channel.ErrorPermanent:
		out.err = ErrAttachmentRejected
	case channel.ErrorNotSentRetry, channel.ErrorRateLimited, channel.ErrorUnknown:
	}
	return "", out
}

// labeled là lỗi của adapter có nhãn ngắn, không mang nội dung trả lời của kênh (pancake.APIError).
type labeled interface {
	error
	Label() string
}

// uploadError là lỗi của MediaTarget.Upload, kèm nhãn lỗi của kênh để ghi log.
type uploadError struct {
	err   error
	label string
}

func (e *uploadError) Error() string { return "tải tệp lên kênh: " + e.err.Error() }

func (e *uploadError) Unwrap() error { return e.err }

// UploadLabel là nhãn lỗi của kênh trong lỗi của MediaTarget.Upload (mã kênh trả, "http_502", "transport"…); không có → "".
func UploadLabel(err error) string {
	if e, ok := errors.AsType[*uploadError](err); ok {
		return e.label
	}
	return ""
}

// Media là tệp đã lên kênh, chờ gửi: ID dùng ở Input.MediaID tới ExpiresAt.
type Media struct {
	ID        uuid.UUID
	Kind      string
	ExpiresAt time.Time
}

// SaveMedia ghi mã tệp contentID kênh vừa trả cho t, trong tx tenant của bên gọi. Hội thoại không còn → access.ErrNotFound.
func SaveMedia(ctx context.Context, tx pgx.Tx, u identity.AuthUser, t MediaTarget, typ MediaType, contentID string, size int64,
	now time.Time,
) (Media, error) {
	now = now.UTC()
	m := Media{Kind: typ.Kind, ExpiresAt: now.Add(mediaTTL)}
	var err error
	m.ID, err = store.New(tx).InsertOutgoingMedia(ctx, store.InsertOutgoingMediaParams{
		ContentID: contentID, Kind: typ.Kind, Size: size, CreatedBy: u.UserID, CreatedAt: now, ExpiresAt: m.ExpiresAt,
		ConversationID: t.conv,
	})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return Media{}, access.ErrNotFound
	case err != nil:
		return Media{}, fmt.Errorf("ghi mã tệp gửi khách: %w", err)
	}
	return m, nil
}

// mediaAttachment là cột attachments của tin gửi tệp id trong hội thoại convID. Tệp không có, của hội thoại hay tenant
// khác → access.ErrNotFound. Tệp hết hạn vẫn nhận: lệnh gửi báo lỗi dưới tin (reasonMediaExpired).
func mediaAttachment(ctx context.Context, tx pgx.Tx, convID, id uuid.UUID) ([]Attachment, error) {
	kind, err := store.New(tx).GetOutgoingMediaKind(ctx, store.GetOutgoingMediaKindParams{ID: id, ConversationID: convID})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return nil, access.ErrNotFound
	case err != nil:
		return nil, fmt.Errorf("đọc tệp đã tải lên kênh: %w", err)
	}
	return []Attachment{{Index: 0, Type: kind, Status: attachPending, MediaID: &id}}, nil
}

// attach đặt phần đính kèm của tin m vào cmd: tệp tải thẳng → mã của kênh (hết hạn hay đã dọn → reasonMediaExpired); ảnh
// trong kho → đường dẫn biến thể (imageURL).
func (c sendCommand) attach(ctx context.Context, tx pgx.Tx, m store.GetOutgoingMessageRow, cmd *channel.OutboundCommand, now time.Time,
) (refusal string, err error) {
	var atts []Attachment
	if err := json.Unmarshal(m.Attachments, &atts); err != nil || len(atts) == 0 {
		return "", nil //nolint:nilerr // cột hỏng hay rỗng = không có tệp
	}
	if atts[0].MediaID == nil {
		cmd.ImageURL, err = c.imageURL(ctx, tx, atts[0].FileID)
		return "", err
	}
	cmd.ContentID, err = store.New(tx).GetSendableMedia(ctx, store.GetSendableMediaParams{
		ID: *atts[0].MediaID, ConversationID: m.ConversationID, Now: now,
	})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return reasonMediaExpired, nil
	case err != nil:
		return "", fmt.Errorf("đọc mã tệp của tin: %w", err)
	}
	return "", nil
}

// echoLink là link của kênh trong cột attachments raw của bản sao tin (tệp đầu tiên có link); không có → NULL.
func echoLink(raw []byte) pgtype.Text {
	var items []deps.PendingAttachment
	if json.Unmarshal(raw, &items) != nil {
		return pgtype.Text{}
	}
	for _, it := range items {
		if it.URL != "" {
			return pgtype.Text{String: it.URL, Valid: true}
		}
	}
	return pgtype.Text{}
}

func mediaCleanupKind() queue.Kind {
	return queue.Kind{Name: "task." + MediaCleanupSchedule, Policy: queue.Policy{MaxAttempts: 1, ExpiresAfter: mediaCleanupEvery}}
}

func mediaCleanupSchedule() schedules.Schedule {
	return schedules.Schedule{Name: MediaCleanupSchedule, Every: mediaCleanupEvery, PerTenant: true, Kind: mediaCleanupKind()}
}

// mediaCleanup xóa mã tệp ghi quá 7 ngày của tenant của việc, trong tx của worker; kết quả {"deleted": n}.
type mediaCleanup struct{ d deps.Deps }

func (mediaCleanup) Kind() queue.Kind { return mediaCleanupKind() }

func (h mediaCleanup) Handle(ctx context.Context, j queue.Job, tx pgx.Tx) (json.RawMessage, error) {
	if j.TenantID == nil {
		return nil, fmt.Errorf("%w: việc dọn mã tệp thiếu tenant", queue.ErrPermanent)
	}
	n, err := store.New(tx).DeleteOldOutgoingMedia(ctx, h.d.Clock()().UTC().Add(-mediaKeep))
	if err != nil {
		return nil, fmt.Errorf("dọn mã tệp cũ: %w", err)
	}
	return fmt.Appendf(nil, `{"deleted":%d}`, n), nil
}
