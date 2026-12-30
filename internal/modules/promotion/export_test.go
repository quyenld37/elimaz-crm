package promotion

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/promotion/internal/store"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// ErrOrderHasCoupon cho test gói ngoài: đơn đã có lượt mã đang hiệu lực (lỗi lập trình, không ánh xạ HTTP).
var ErrOrderHasCoupon = errOrderHasCoupon

// WithCodeGen trả w sinh mã bằng gen thay cho NewCode (test ca mã sinh trùng).
func WithCodeGen(w Writer, gen func(prefix string) (string, error)) Writer {
	w.newCode = gen
	return w
}

// DueGift cho test gói ngoài: quà sinh nhật đến hạn lúc now (luật ngày của website).
func DueGift(day, month int, saved, now time.Time, s BirthdaySettings) (dueGift, bool) {
	return dueGiftAt(day, month, saved, now, s)
}

// BirthdayRunHandler trả handler của lịch promotion.birthday_run với đồng hồ now.
//
//nolint:ireturn // test: handler chưa xuất, gói ngoài dùng qua queue.Handler
func BirthdayRunHandler(now func() time.Time) queue.Handler {
	return birthdayRunHandler{now: now}
}

// FlashTickHandler trả handler của lịch promotion.flash_tick với đồng hồ now (Writer có Events, Queue mới).
//
//nolint:ireturn // test: handler chưa xuất, gói ngoài dùng qua queue.Handler
func FlashTickHandler(now func() time.Time) queue.Handler {
	return flashTickHandler{w: Writer{Events: events.NewRegistry(), Queue: queue.NewQueue()}, now: now}
}

// ProgramCountSQL, ProgramListSQL cho test kế hoạch chạy.
const ProgramCountSQL = programCountSQL

func ProgramListSQL(f ProgramFilter) (string, []any, error) { return programListSQL(f) }

// PointMove, CreditPoints, DebitPoints cho test gói ngoài: cộng, trừ điểm như đường theo đơn sẽ gọi.
type PointMove = pointMove

func CreditPoints(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, m PointMove) error {
	return credit(ctx, tx, customerID, m)
}

func DebitPoints(ctx context.Context, tx pgx.Tx, members []uuid.UUID, m PointMove, allowShortfall bool) (int, error) {
	return debit(ctx, tx, members, m, allowShortfall)
}

// RedeemDiscount cho test luật tiêu điểm không cần database.
func RedeemDiscount(s LoyaltySettings, in RedeemInput) (int64, error) { return s.redeemDiscount(in) }

// RedeemTake là điểm trả về từng hồ sơ khi trả n điểm từ sổ rows (cũ trước) của một đơn.
func RedeemTake(rows []store.OrderRedeemEntriesRow, n int) (customers []uuid.UUID, points []int) {
	for _, h := range takeHolds(redeemHolds(rows), n) {
		customers, points = append(customers, h.customerID), append(points, h.points)
	}
	return customers, points
}

// PointsConsumer trả consumer cộng, trừ điểm theo đơn với đồng hồ now.
//
//nolint:ireturn // test: consumer chưa xuất, gói ngoài dùng qua events.Consumer
func PointsConsumer(now func() time.Time) events.Consumer { return pointsConsumer{now: now} }

// PointsDelta cho test quy luật của phần chênh.
func PointsDelta(target, points, shortfall int) int { return pointsDelta(target, points, shortfall) }
