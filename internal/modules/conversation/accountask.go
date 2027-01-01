package conversation

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/care"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Nhắn xin tài khoản nhận tiền hoàn (màn Cần hoàn khách): cuộc chat để mở và mốc shop đã nhắn xin. Không có bảng riêng:
// mốc đọc từ tin đã gửi, nên nhân viên nào xem cũng ra cùng một kết quả.

// CareChat là hội thoại để nhắn khách. OpenUntil nil: đã hết khung nhắn.
type CareChat = care.Chat

// AccountAsk là một dòng hỏi: khoản hoàn Key của khách gốc Root, đơn OrderCode, ghi lúc Since.
type AccountAsk struct {
	Key, Root uuid.UUID
	OrderCode string
	Since     time.Time
}

// AccountAskState là kết quả của một dòng hỏi. Chat nil: khách chưa có hội thoại hộp thư trên Page người gọi được xem.
// AskedAt nil: chưa có tin xin tài khoản nào tới khách.
type AccountAskState struct {
	Chat    *CareChat
	AskedAt *time.Time
}

// AccountAsks trả, theo Key, cuộc chat để nhắn khách (hội thoại hộp thư khách nhắn gần nhất trên các Page u được đọc,
// cùng cách chọn với Chăm sóc khách) và lần gần nhất shop đã nhắn xin tài khoản: tin đã gửi tới khách từ Since, có mã đơn
// và chữ "tài khoản". Mốc đã nhắn không phụ thuộc Page u được xem (chỉ là mốc giờ), để hai nhân viên không xin trùng.
func AccountAsks(ctx context.Context, tx pgx.Tx, u identity.AuthUser, asks []AccountAsk, now time.Time,
) (map[uuid.UUID]AccountAskState, error) {
	out := make(map[uuid.UUID]AccountAskState, len(asks))
	if len(asks) == 0 {
		return out, nil
	}
	p := store.AccountAsksParams{
		Keys: make([]uuid.UUID, len(asks)), Roots: make([]uuid.UUID, len(asks)),
		Codes: make([]string, len(asks)), Since: make([]time.Time, len(asks)),
	}
	for i, a := range asks {
		p.Keys[i], p.Roots[i], p.Codes[i], p.Since[i] = a.Key, a.Root, a.OrderCode, a.Since
	}
	chats, err := care.Chats(ctx, tx, u, p.Roots, now)
	if err != nil {
		return nil, err //nolint:wrapcheck // care đã bọc
	}
	rows, err := store.New(tx).AccountAsks(ctx, p)
	if err != nil {
		return nil, fmt.Errorf("đọc lần nhắn xin tài khoản: %w", err)
	}
	asked := make(map[uuid.UUID]time.Time, len(rows))
	for _, r := range rows {
		asked[r.Key] = r.AskedAt
	}
	for _, a := range asks {
		s := AccountAskState{Chat: chats[a.Root]}
		if at, ok := asked[a.Key]; ok {
			s.AskedAt = &at
		}
		out[a.Key] = s
	}
	return out, nil
}
