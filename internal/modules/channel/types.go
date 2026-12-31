package channel

import (
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/platform/logging"
)

// Features là các tính năng một kênh hỗ trợ; màn hình và quy tắc tự động ẩn phần kênh không có.
type Features struct {
	Comments, LiveComments, PrivateReply, HideComment, QuickReplies, HumanAgent bool
	// MediaUpload: nhân viên tải ảnh, video thẳng lên kênh để gửi (adapter có MediaUploader; HC-5).
	MediaUpload bool
}

// ChannelAccount là một tài khoản kênh (một Page) của shop; không bao giờ mang token.
//
//nolint:revive // tên theo Interfaces của kế hoạch M4 (Task 143): channel.ChannelAccount là tên chung của 04 mục 4
type ChannelAccount struct {
	ID, TenantID, SellerID    uuid.UUID
	Channel, ExternalID, Name string
	Status, SendMode          string
	HumanAgentEnabled         bool
	BlockedUntil              *time.Time
	Version                   int32
	// StatusReason là lý do của trạng thái degraded, disconnected (rỗng khi active).
	StatusReason string
	// TokenKind: page_user, system_user, rỗng khi chưa có token.
	TokenKind        string
	SubscribedFields []string
	// TokenCheckedAt, LastWebhookAt, LastFeedAt: mốc kiểm token, mốc webhook gần nhất (mọi loại, feed) — Task 150 dùng.
	TokenCheckedAt, LastWebhookAt, LastFeedAt *time.Time
	// LiveSince là lúc Page được mở gửi qua mở gửi (M7, Task 267); nil: chưa qua mở gửi hay đã trả về chỉ xem. Tự động
	// không chạy cho sự kiện xảy ra trước mốc này.
	LiveSince *time.Time
	// PictureURL là ảnh đại diện Page lúc nối gần nhất (URL máy chủ tệp của kênh, có thể hết hạn); rỗng khi không có.
	PictureURL string
}

// Credentials là token của tài khoản kênh, chỉ giải mã ngay trước khi gọi kênh; kiểu Secret tự che khi ghi log.
type Credentials struct {
	AccessToken logging.Secret
}

// Purpose là mục đích của một lần gửi ra kênh.
type Purpose string

// Mục đích gửi.
const (
	PurposeMessage      Purpose = "message"
	PurposePrivateReply Purpose = "private_reply"
	PurposeCommentReply Purpose = "comment_reply"
	PurposeHide         Purpose = "hide"
)

// ConversationState là trạng thái của hội thoại mà SendPolicy cần để quyết định có gửi được không.
type ConversationState struct {
	Purpose                                         Purpose
	Kind                                            string
	LastCustomerMessageAt, CommentCreatedAt         *time.Time
	PrivateReplyUsed, CommentRemoved, BlockedByUser bool
	ReadOnly, HumanAgentEnabled, Automated          bool
	// Platform là nền tảng gốc của Page (PlatformOf): một adapter nhiều nền tảng (Pancake) có luật riêng từng nền tảng.
	Platform Platform
}

// SendMode là cách gửi kênh cho phép (thẻ tin của Meta…).
type SendMode string

// Cách gửi.
const (
	SendStandard        SendMode = "standard"
	SendHumanAgent      SendMode = "human_agent"
	SendPrivateReply    SendMode = "private_reply"
	SendCommentReply    SendMode = "comment_reply"
	SendUtilityTemplate SendMode = "utility_template"
)

// DenyReason là lý do chính sách gửi không cho gửi.
type DenyReason string

// Lý do không cho gửi.
const (
	DenyWindowClosed        DenyReason = "window_closed"
	DenyPrivateReplyUsed    DenyReason = "private_reply_used"
	DenyPrivateReplyExpired DenyReason = "private_reply_expired"
	DenyBlockedByUser       DenyReason = "blocked_by_user"
	DenyNoPermission        DenyReason = "no_permission"
	DenyReadOnly            DenyReason = "read_only"
	DenyCommentRemoved      DenyReason = "comment_removed"
	// DenyMediaRejected: nền tảng không nhận tệp kèm tin (chỉ có ở kết quả gửi, HC-5).
	DenyMediaRejected DenyReason = "media_rejected"
)

// SendPolicy là câu trả lời của adapter: có gửi được không, gửi kiểu gì, tới lúc nào, còn mấy lần.
type SendPolicy struct {
	Allowed   bool
	Mode      SendMode
	Until     *time.Time
	Remaining *int
	Reason    DenyReason
	// FreeUntil: mốc hết miễn phí khi kênh tính phí phần sau của cửa sổ (Zalo OA: 48 giờ sau tương tác cuối, Task 671);
	// nil khi kênh không tính phí hay đã qua mốc. Until vẫn là mốc hết cửa sổ gửi.
	FreeUntil *time.Time
}

// QuickReply là một nút trả lời nhanh kèm tin.
type QuickReply struct {
	Title, Payload string
}

// OutboundCommand là một lần gửi ra kênh (tin, trả lời comment, nhắn riêng, ẩn/hiện comment).
type OutboundCommand struct {
	Purpose                Purpose
	RecipientID, CommentID string
	// PostID, CommenterID là bài và người viết comment (mã của kênh), chỉ có khi nhắn riêng: Pancake đòi cả hai.
	PostID, CommenterID string
	Text                string
	ImageURL            string
	// ContentID là mã tệp đã tải thẳng lên kênh (MediaUploader); thay cho Text, ImageURL.
	ContentID    string
	QuickReplies []QuickReply
	Mode         SendMode
	// ClientRef là mã của CRM gắn vào tin (metadata) để khớp echo với lần gửi (Q23).
	ClientRef string
	// Hidden: ẩn (true) hay hiện (false) comment khi Purpose là hide.
	Hidden *bool
}

// OutcomeStatus là kết quả một lần gửi: đã gửi, bị từ chối, chắc chắn chưa gửi, không rõ.
type OutcomeStatus string

// Kết quả gửi.
const (
	OutcomeSent     OutcomeStatus = "sent"
	OutcomeRejected OutcomeStatus = "rejected"
	OutcomeNotSent  OutcomeStatus = "not_sent"
	OutcomeUnknown  OutcomeStatus = "unknown"
)

// SendOutcome là kết quả chi tiết của Send. Detail đã lọc dữ liệu cá nhân. RetryAfter: not_sent → chờ chừng này rồi
// mới gửi lại; sent → kênh xin giãn lần gửi sau của tài khoản chừng này (mức dùng cao, Task 156).
type SendOutcome struct {
	Status                  OutcomeStatus
	ExternalID, RecipientID string
	Reason                  DenyReason
	Code, Subcode           int // mã và subcode lỗi Graph của kênh (0 khi không có)
	RetryAfter              time.Duration
	Detail                  string
	// Late (chỉ khi unknown, có thể nil): kênh vẫn đang xử lý lời gọi; adapter gửi vào đây đúng một kết quả khi kênh trả
	// lời hay khi thôi chờ hẳn (khi đó lại là unknown). Bên nhận được phép không đọc.
	Late <-chan SendOutcome
}

// LookupQuery hỏi kênh một lần gửi "không rõ" đã tới chưa.
type LookupQuery struct {
	Purpose         Purpose
	CommentID, Text string
	After           time.Time
	WantHidden      *bool
}

// LookupResult là câu trả lời của Lookup.
type LookupResult struct {
	Status     OutcomeStatus
	ExternalID string
}

// ErrorClass là lớp của lỗi từ kênh (quyết định thử lại, cảnh báo).
type ErrorClass string

// Lớp lỗi.
const (
	ErrorNotSentRetry ErrorClass = "not_sent_retry"
	ErrorRateLimited  ErrorClass = "rate_limited"
	ErrorAuth         ErrorClass = "auth"
	ErrorPolicy       ErrorClass = "policy"
	ErrorPermanent    ErrorClass = "permanent"
	ErrorUnknown      ErrorClass = "unknown"
)

// Health là kết quả kiểm sức khỏe tài khoản kênh.
type Health struct {
	TokenValid, PermissionsOK, WebhookSubscribed bool
	MissingPermissions, MissingFields            []string
	// PictureURL là URL ảnh đại diện mới của Page khi cần thay URL đang lưu (hết hạn, sắp hết hạn, tải lỗi, chưa có
	// ảnh); rỗng: giữ URL đang lưu (Task 605). Chỉ đặt khi token còn hiệu lực, URL đã qua kiểm máy chủ của kênh.
	PictureURL string
	// PageName là tên trang kênh cho biết kèm lần kiểm (gợi ý lúc nối, CheckPancake); rỗng: không biết.
	PageName string
}
