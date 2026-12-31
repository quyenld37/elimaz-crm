package automation

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/deps"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/send"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/templates"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// TriggerInboxMessage là Trigger.Kind của tin khách mới trong hộp thư.
const TriggerInboxMessage = "inbox_message"

// Giới hạn của cấu hình greeting (openapi.yaml GreetingConfig, QuickReply; giới hạn của Messenger).
const (
	maxGreetingText   = 640
	maxGreetButtons   = 13
	maxGreetTitle     = 20
	maxGreetPayload   = 1000
	greetingRefPrefix = "greet:"
)

// GreetingQuickReply là một nút trả lời nhanh của tin chào.
type GreetingQuickReply struct {
	Title   string `json:"title"`
	Payload string `json:"payload"`
}

// GreetingConfig là cấu hình greeting: chữ (1–640 ký tự, có thể có {ten_khach}, {ten_page}) và tối đa 13 nút (tiêu đề 1–20 ký tự, payload 1–1 000).
type GreetingConfig struct {
	Kind         string               `json:"kind"`
	Text         string               `json:"text"`
	QuickReplies []GreetingQuickReply `json:"quickReplies"`
}

// valid kiểm giới hạn của cấu hình (hợp đồng đã chặn ở HTTP; đây chặn bên gọi khác).
func (c GreetingConfig) valid() bool {
	if strings.TrimSpace(c.Text) == "" || !templates.AutoTextOK(c.Text) || utf8.RuneCountInString(c.Text) > maxGreetingText || len(c.QuickReplies) > maxGreetButtons {
		return false
	}
	for _, q := range c.QuickReplies {
		if t := utf8.RuneCountInString(q.Title); t == 0 || t > maxGreetTitle {
			return false
		}
		if p := utf8.RuneCountInString(q.Payload); p == 0 || p > maxGreetPayload {
			return false
		}
	}
	return true
}

// OnInboxMessage chạy quy tắc tin chào cho tin khách msgID vừa ghi vào hội thoại hộp thư t.ConversationID (hook của
// đường tin vào, Task 153; trong tx của sự kiện, hội thoại đã khóa). Task 167, Q11: chỉ chào khi đây là lần đầu khách
// nhắn Page — ngoài tin này hội thoại chỉ có tin hệ thống (đến từ quảng cáo) và khách không có hội thoại hộp thư nào
// khác với Page — rồi Run với ExternalRef "greet:<conversation_id>" (một lần mỗi hội thoại, kể cả khi xử lý lại) và
// ghi tin origin automation có nút trả lời nhanh cùng lệnh command.fb.auto_send. Tin lịch sử, của Page: Run bỏ qua.
func OnInboxMessage(ctx context.Context, tx pgx.Tx, d deps.Deps, msgID uuid.UUID, t Trigger) error {
	t.Kind = TriggerInboxMessage
	if t.FromPage || t.IsHistory {
		return nil // không đọc gì thêm (Run cũng bỏ qua)
	}
	rule, err := LoadRule(ctx, tx, t.Account.ID, KindGreeting)
	if err != nil || !rule.Enabled {
		return err
	}
	var c GreetingConfig
	if json.Unmarshal(rule.Config, &c) != nil || !c.valid() {
		return nil // cấu hình đã kiểm khi lưu; đọc lỗi coi như tắt
	}
	g, err := store.New(tx).GreetingEligible(ctx, store.GreetingEligibleParams{MessageID: msgID, ID: t.ConversationID})
	if err != nil {
		return fmt.Errorf("kiểm khách nhắn Page lần đầu: %w", err)
	}
	if !g.Eligible {
		return nil
	}
	t.CustomerID = g.CustomerID
	t.ExternalRef, t.SubjectRef = greetingRefPrefix+t.ConversationID.String(), t.ConversationID.String()
	in := c.input()
	_, err = Run(ctx, tx, d, rule, t, func(ctx context.Context, tx pgx.Tx) (uuid.UUID, error) {
		if strings.Contains(c.Text, "{"+templates.VarCustomerName+"}") {
			id, _, err := d.Queue.Enqueue(ctx, tx, greetKind(), queue.NewJob{
				TenantID: &t.Account.TenantID, Payload: greetPayload{ConversationID: t.ConversationID},
				DedupeKey: t.ConversationID.String(), RunAt: d.Clock()().Add(greetNameWait),
			})
			return id, err //nolint:wrapcheck // queue đã bọc
		}
		if in.Text, err = autoText(ctx, tx, t.ConversationID, c.Text); err != nil {
			return uuid.Nil, err
		}
		return send.EnqueueAuto(ctx, tx, d, t.Account, t.ConversationID, in, d.Clock()())
	})
	return err
}

// input đổi cấu hình sang tin tự động (chữ chưa điền biến).
func (c GreetingConfig) input() send.AutoInput {
	in := send.AutoInput{Text: c.Text, QuickReplies: make([]channel.QuickReply, 0, len(c.QuickReplies))}
	for _, q := range c.QuickReplies {
		in.QuickReplies = append(in.QuickReplies, channel.QuickReply{Title: q.Title, Payload: q.Payload})
	}
	return in
}

// KindPrepareGreeting là việc hẹn gửi tin chào có {ten_khach}.
const KindPrepareGreeting = "task.conversation.greeting"

// greetNameWait là thời gian chờ lệnh đọc hồ sơ (command.fb.fetch_profile, ghi cùng lúc với tin đầu) lấy tên khách: điền
// ngay thì khách mới luôn chỉ có tên tạm. Quá giờ chưa có tên → gọi là "bạn".
const greetNameWait = 10 * time.Second

// greetPayload là payload của việc hẹn: chỉ mã hội thoại (không nội dung).
type greetPayload struct {
	ConversationID uuid.UUID `json:"conversationId"`
}

func greetKind() queue.Kind { return prepareKindOf(KindPrepareGreeting) }

// greetHandler là việc hẹn gửi tin chào: đọc lại quy tắc (vừa tắt hay sửa hỏng → dropped), điền biến, ghi tin và lệnh gửi qua
// send.Automated (Page vừa chuyển chỉ xem, khách vừa chặn → skipped_policy), gắn mã lệnh vào lượt "greet:".
type greetHandler struct{ d deps.Deps }

func (greetHandler) Kind() queue.Kind { return greetKind() }

// Handle chạy việc hẹn j (xem greetHandler).
func (h greetHandler) Handle(ctx context.Context, j queue.Job, tx pgx.Tx) (json.RawMessage, error) {
	var p greetPayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.ConversationID == uuid.Nil {
		return nil, fmt.Errorf("%w: payload việc hẹn gửi tin chào", queue.ErrPermanent)
	}
	return nil, continueRun(ctx, tx, j.ID, func() (Outcome, uuid.UUID, error) { return h.queue(ctx, tx, p.ConversationID) })
}

// queue ghi tin chào vào hội thoại conv; trả kết quả lượt và mã lệnh (enqueued) hay kết quả bỏ.
func (h greetHandler) queue(ctx context.Context, tx pgx.Tx, conv uuid.UUID) (Outcome, uuid.UUID, error) {
	page, err := store.New(tx).ConversationPage(ctx, conv)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return OutcomeDropped, uuid.Nil, nil
	case err != nil:
		return OutcomeNone, uuid.Nil, fmt.Errorf("đọc Page của hội thoại để chào: %w", err)
	}
	rule, err := LoadRule(ctx, tx, page, KindGreeting)
	if err != nil {
		return OutcomeNone, uuid.Nil, err
	}
	var c GreetingConfig
	if !rule.Enabled || json.Unmarshal(rule.Config, &c) != nil || !c.valid() {
		return OutcomeDropped, uuid.Nil, nil
	}
	in := c.input()
	in.Text, err = autoText(ctx, tx, conv, c.Text)
	var id uuid.UUID
	if err == nil {
		id, err = automated(ctx, tx, h.d, conv, in, h.d.Clock()())
	}
	if se, ok := errors.AsType[*skipError](err); ok {
		return se.outcome, uuid.Nil, nil
	}
	if err != nil {
		return OutcomeNone, uuid.Nil, err
	}
	return OutcomeEnqueued, id, nil
}

// OnTerminal: việc hẹn chết (hết lượt) → lượt failed; quá hạn → dropped.
func (greetHandler) OnTerminal(ctx context.Context, j queue.Job, status string, tx pgx.Tx) error {
	return settleRun(ctx, tx, j.ID, status)
}

// autoText điền tên khách, tên trang vào chữ của tin tự động; thiếu giá trị hay có biến lạ (quy tắc lưu
// trước khi có biến) → Skip(skipped_policy): lỗi ở đây sẽ lùi cả tin khách vừa vào.
func autoText(ctx context.Context, tx pgx.Tx, conv uuid.UUID, text string) (string, error) {
	out, err := templates.RenderText(ctx, tx, conv, text)
	if _, missing := errors.AsType[*templates.VariableMissingError](err); missing || errors.Is(err, templates.ErrUnknownVariable) {
		return "", Skip(OutcomeSkippedPolicy)
	}
	return out, err //nolint:wrapcheck // templates đã bọc việc đang làm
}
