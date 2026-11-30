package fulfillment

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/lists"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
)

// Lịch sử cuộc gọi của khung "Cần gọi lại" (Task 604, QĐ-604-a): đọc callback_task_logs (chỉ ghi thêm) của mọi việc gọi
// lại cùng đơn với một việc, mới nhất trước. Chỉ đọc, không khóa.

// CallbackCallsFilter là trang lịch sử cuộc gọi cần đọc. TaskID: việc đang mở khung gọi (lịch sử là của cả đơn của
// việc đó); SellerID: người bán của API (bắt buộc, ADR-29); Cursor: Next của trang trước ("" trang đầu); Limit ≤ 0 → 50,
// tối đa 100.
type CallbackCallsFilter struct {
	SellerID, TaskID uuid.UUID
	Cursor           string
	Limit            int
}

// CallbackCall là một cuộc gọi đã ghi: ai (ActorID), lúc nào, kết quả, ghi chú (đã che SĐT lúc ghi), hẹn gọi lại.
// Không SĐT, địa chỉ. AttemptNo: lần giao thất bại của việc có cuộc gọi.
type CallbackCall struct {
	ID, TaskID, ActorID uuid.UUID
	AttemptNo           int32
	Outcome, Note       string
	NextCallAt          *time.Time
	CreatedAt           time.Time
}

// CallbackCallsPage là một trang lịch sử cuộc gọi, mới nhất trước, con trỏ trang sau ("" khi hết).
type CallbackCallsPage struct {
	Items []CallbackCall
	Next  string
}

// ListCallbackCalls trả một trang lịch sử cuộc gọi của đơn có việc f.TaskID, trong tx của bên gọi. Việc không có hay
// của người bán khác → ErrCallbackNotFound (CheckSeller; bên ngoài không phân biệt); con trỏ hỏng → ErrInvalidPage.
// Việc chưa có cuộc gọi nào → trang rỗng (Items không nil).
func (s *Service) ListCallbackCalls(ctx context.Context, tx pgx.Tx, f CallbackCallsFilter) (CallbackCallsPage, error) {
	after, err := parseListCursor(f.Cursor)
	if err != nil {
		return CallbackCallsPage{}, err
	}
	if err := CheckSeller(ctx, tx, f.SellerID, ScopeCallback, f.TaskID); err != nil {
		return CallbackCallsPage{}, err
	}
	limit := pageLimit(f.Limit)
	p := store.ListCallbackCallsParams{TaskID: f.TaskID, SellerID: f.SellerID, Lim: int32(limit + 1)} //nolint:gosec // limit ≤ listMax
	p.AfterAt, p.AfterID = cursorAfter(after)
	rows, err := store.New(tx).ListCallbackCalls(ctx, p)
	if err != nil {
		return CallbackCallsPage{}, fmt.Errorf("đọc lịch sử cuộc gọi: %w", err)
	}
	rows, next := trimPage(rows, limit, func(r store.ListCallbackCallsRow) lists.Cursor {
		return lists.Cursor{At: r.CreatedAt.UTC(), ID: r.ID}
	})
	page := CallbackCallsPage{Next: next, Items: make([]CallbackCall, 0, len(rows))}
	for _, r := range rows {
		page.Items = append(page.Items, CallbackCall{
			ID: r.ID, TaskID: r.TaskID, ActorID: r.ActorID, AttemptNo: r.AttemptNo, Outcome: r.Outcome, Note: r.Note,
			NextCallAt: tsPtr(r.NextCallAt), CreatedAt: r.CreatedAt.UTC(),
		})
	}
	return page, nil
}

// trimPage cắt rows (đã đọc limit+1 dòng) về limit dòng và trả con trỏ trang sau ("" khi hết) tính từ dòng cuối.
func trimPage[R any](rows []R, limit int, cursor func(R) lists.Cursor) ([]R, string) {
	if len(rows) <= limit {
		return rows, ""
	}
	rows = rows[:limit]
	return rows, cursor(rows[limit-1]).String()
}
