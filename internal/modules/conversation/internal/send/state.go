package send

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/access"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/deps"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/platform/realtime"
)

// conversationRow là phần của hội thoại SendPolicy cần (câu khóa LockConversationForSend cùng cột, đổi kiểu được).
type conversationRow = store.GetConversationForSendRow

// state dựng trạng thái hội thoại cho SendPolicy của tin thường (Purpose message): chỉ xem theo chế độ gửi của Page,
// Human Agent theo cờ của Page; automated: tin do quy tắc tự động gửi (không được dùng thẻ nhân viên).
func state(c conversationRow, acc channel.ChannelAccount, automated bool) channel.ConversationState {
	s := channel.ConversationState{
		Purpose: channel.PurposeMessage, Kind: c.Kind, BlockedByUser: c.BlockedByUser,
		ReadOnly: acc.SendMode != channel.SendModeEnabled, HumanAgentEnabled: acc.HumanAgentEnabled, Automated: automated,
	}
	if c.LastCustomerMessageAt.Valid {
		t := c.LastCustomerMessageAt.Time.UTC()
		s.LastCustomerMessageAt = &t
	}
	return s
}

// Mã lý do của tin failed, expired (cột fail_reason; tệp task-156, Quyết định 3): DenyReason của kênh hoặc mã dưới.
const (
	reasonAuth        = "auth"         // kênh báo token hỏng
	reasonRateLimited = "rate_limited" // kênh báo quá giới hạn, chờ rồi gửi lại
	reasonNotSent     = "not_sent"     // chưa tới được kênh, gửi lại
	reasonRejected    = "rejected"     // kênh từ chối yêu cầu (dữ liệu sai…)
	// reasonNoCustomerMessage: nhắn riêng bị kênh từ chối kiểu cửa sổ gửi mà khách chưa nhắn tin nào (hội thoại hộp thư
	// dựng từ nhắn riêng): chỉ trả lời được khi khách nhắn.
	reasonNoCustomerMessage = "no_customer_message"
	reasonNoAdapter         = "no_adapter"      // tiến trình không có adapter của kênh
	reasonNoAttachment      = "attachment_gone" // ảnh không còn biến thể công khai
	reasonMediaExpired      = "media_expired"   // mã tệp tải thẳng quá hạn hay đã dọn
	reasonInDoubt           = "in_doubt"        // không rõ kênh đã nhận chưa
	reasonExpiredQueued     = "expired"         // quá hạn chờ của lệnh mà chưa gửi được
	reasonAutoDropped       = "auto_dropped"    // tin tự động không rõ đã gửi hay quá 5 phút: đã bỏ
	reasonAutoSkipped       = "auto_skipped"    // tin tự động chưa từng gửi: tin trước nó trong cùng lần nhắn không gửi được
	reasonAutoUnknown       = "auto_unknown"    // tin riêng tự động không rõ đã gửi: đã bỏ, vẫn tính là đã nhắn riêng (HC-3)
)

// failTexts là câu tiếng Việt của từng mã lý do (màn hình hiện dưới tin).
//
//nolint:gochecknoglobals // bảng tra hằng, chỉ đọc
var failTexts = map[string]string{
	string(channel.DenyWindowClosed):        "Đã quá hạn trả lời kể từ tin cuối của khách, chờ khách nhắn lại",
	string(channel.DenyBlockedByUser):       "Khách đã chặn tin nhắn từ Page",
	string(channel.DenyReadOnly):            "Page đang ở chế độ chỉ xem, tin chưa được gửi",
	string(channel.DenyNoPermission):        "Page chưa có quyền gửi tin (cần kết nối lại Page)",
	string(channel.DenyCommentRemoved):      "Comment đã bị xóa",
	string(channel.DenyPrivateReplyUsed):    "Comment này đã được nhắn riêng: Facebook chỉ cho một tin riêng mỗi comment",
	string(channel.DenyPrivateReplyExpired): "Đã quá 7 ngày kể từ lúc comment: Facebook không cho nhắn riêng",
	reasonNoCustomerMessage:                 "Chưa có tin của khách — chỉ trả lời được khi khách nhắn",
	reasonAuth:                              "Token của Page hết hiệu lực: quản trị cần kết nối lại Page",
	reasonRateLimited:                       "Facebook đang giới hạn số tin gửi, thử lại sau ít phút",
	reasonNotSent:                           "Chưa gửi được tới Facebook",
	reasonRejected:                          "Facebook từ chối tin này",
	reasonNoAdapter:                         "Kênh của Page chưa được bật trên máy chủ",
	reasonNoAttachment:                      "Ảnh không còn trên kho tệp",
	reasonMediaExpired:                      "Tệp đã hết hạn, chọn lại tệp",
	string(channel.DenyMediaRejected):       "Facebook không nhận tệp này",
	reasonInDoubt:                           "Không rõ tin đã tới khách chưa",
	reasonExpiredQueued:                     "Quá hạn chờ (tin 3 phút, trả lời comment và nhắn riêng 5 phút) mà chưa gửi được",
	reasonAutoDropped:                       "Tin tự động không gửi kịp hoặc không rõ đã tới khách, đã bỏ (không gửi lại)",
	reasonAutoSkipped:                       "Tin trước trong cùng lần nhắn không gửi được nên tin này cũng bỏ",
	reasonAutoUnknown:                       "Không rõ tin riêng tự động đã tới khách chưa, không gửi lại: xem hộp thư của khách trước khi nhắn",
}

// FailReasonText trả câu tiếng Việt của mã lý do code (fail_reason của tin); mã lạ → câu chung.
func FailReasonText(code string) string {
	if s, ok := failTexts[code]; ok {
		return s
	}
	return "Chưa gửi được tin"
}

// publish phát conversation.changed cho hội thoại id của Page account (đòi conversation.read trên Page, chỉ đi khi tx
// commit; thực thể là mã hội thoại, không nội dung).
func publish(ctx context.Context, tx pgx.Tx, bus realtime.Bus, tenant, account, id uuid.UUID) error {
	if bus == nil {
		return nil
	}
	if err := bus.Publish(ctx, tx, realtime.Signal{
		TenantID: tenant, Topic: deps.TopicConversationChanged, Requires: permRead, Scope: access.PageScope(account),
		Entity: realtime.Entity{Type: deps.EntityConversation, ID: id.String()},
	}); err != nil {
		return fmt.Errorf("báo hiệu hội thoại đổi: %w", err)
	}
	return nil
}
