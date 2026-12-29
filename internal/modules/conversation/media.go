package conversation

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/send"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
)

// Ảnh, video nhân viên gửi thẳng qua kênh (HC-5, ADR-54): SniffMedia → CheckMedia → MediaTarget.Upload (ngoài
// transaction) → SaveMedia → SendMessage với MediaID. Hiện thực ở internal/send/media.go.

// MediaType là loại tệp nhận dạng theo nội dung.
type MediaType = send.MediaType

// MediaTarget là hội thoại đã kiểm được gửi tệp.
type MediaTarget = send.MediaTarget

// Media là tệp đã lên kênh, chờ gửi.
type Media = send.Media

// MediaSniffLen là số byte đầu SniffMedia cần.
const MediaSniffLen = send.MediaSniffLen

// MediaCleanupSchedule là lịch theo tenant xóa mã tệp cũ quá 7 ngày.
const MediaCleanupSchedule = send.MediaCleanupSchedule

// Lỗi của đường tải tệp thẳng.
var (
	// ErrMediaType: không phải JPEG, PNG, WebP, MP4, MOV (422 file_type_not_allowed).
	ErrMediaType = send.ErrMediaType
	// ErrMediaTooLarge: ảnh quá 500.000 byte, video quá 15.000.000 byte (413 body_too_large).
	ErrMediaTooLarge = send.ErrMediaTooLarge
	// ErrMediaUnsupported: kênh của Page không nhận, hay chưa bật nhận tệp thẳng (422 media_not_supported).
	ErrMediaUnsupported = send.ErrMediaUnsupported
)

// SniffMedia nhận dạng loại tệp theo các byte đầu (xem send.SniffMedia).
func SniffMedia(head []byte) (MediaType, error) {
	return send.SniffMedia(head) //nolint:wrapcheck // sentinel của phần
}

// CheckMedia kiểm nhân viên u gửi được tệp vào hội thoại, trong tx chỉ đọc của bên gọi (xem send.CheckMedia).
func CheckMedia(ctx context.Context, tx pgx.Tx, env SendEnv, keys *fieldcrypt.Keyring, u identity.AuthUser, conversationID uuid.UUID,
	now time.Time,
) (MediaTarget, error) {
	return send.CheckMedia(ctx, tx, env, keys, u, conversationID, now) //nolint:wrapcheck // sentinel của phần
}

// SaveMedia ghi mã tệp kênh vừa trả, trong tx tenant của bên gọi (xem send.SaveMedia).
func SaveMedia(ctx context.Context, tx pgx.Tx, u identity.AuthUser, t MediaTarget, typ MediaType, contentID string, size int64,
	now time.Time,
) (Media, error) {
	return send.SaveMedia(ctx, tx, u, t, typ, contentID, size, now) //nolint:wrapcheck // sentinel của phần
}

// UploadLabel là nhãn lỗi của kênh khi MediaTarget.Upload hỏng, để ghi log (xem send.UploadLabel).
func UploadLabel(err error) string { return send.UploadLabel(err) }
