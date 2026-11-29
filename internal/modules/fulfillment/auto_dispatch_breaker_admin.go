package fulfillment

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
)

// Trạng thái cầu dao của một hãng như màn Tự gửi hãng hiện (Task 602). Máy chủ tính, màn không tự suy từ số lỗi.
const (
	// BreakerClosed: việc nền gọi hãng bình thường (chưa đủ BreakerThreshold lỗi liên tiếp).
	BreakerClosed = "closed"
	// BreakerOpen: đã dừng hãng tới OpenUntil (hay đang có một lượt thử chưa xong): đơn đứng chờ.
	BreakerOpen = "open"
	// BreakerHalfOpen: hết lúc dừng, lượt chạy tới sẽ thử một đơn.
	BreakerHalfOpen = "half_open"
)

// ErrBreakerNotFound báo hãng chưa có dòng cầu dao (chưa từng có lỗi hay thành công nào mà việc nền ghi).
var ErrBreakerNotFound = errors.New("fulfillment: không có cầu dao của hãng này")

// Status là trạng thái của cầu dao lúc now: closed, open hay half_open (cùng phép tính với BreakerAllows: nửa mở là
// lúc việc nền được thử một đơn).
func (b BreakerState) Status(now time.Time) string {
	allow, probe := BreakerAllows(b, now)
	switch {
	case !allow:
		return BreakerOpen
	case probe:
		return BreakerHalfOpen
	}
	return BreakerClosed
}

// ResetAutoDispatchBreaker mở lại hãng carrierKey bằng tay: đóng cầu dao, về 0 lỗi, xóa lúc mở và lượt thử (người có
// quyền Chủ đã xử lý sự cố của hãng). Khóa dòng như việc nền (signal) nên không ghi đè lên một lần ghi đồng thời.
// Trả cầu dao TRƯỚC khi mở lại (để ghi audit). Cầu dao đang đóng vẫn thành công (số lỗi dở dang cũng về 0). Hãng chưa có dòng → ErrBreakerNotFound. Không gửi cảnh báo
// Telegram (QĐ-602-2).
func ResetAutoDispatchBreaker(ctx context.Context, tx pgx.Tx, carrierKey string) (BreakerState, error) {
	q := store.New(tx)
	row, err := q.LockAutoDispatchBreaker(ctx, carrierKey)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return BreakerState{}, fmt.Errorf("mở lại cầu dao %s: %w", carrierKey, ErrBreakerNotFound)
	case err != nil:
		return BreakerState{}, fmt.Errorf("khóa cầu dao tự gửi: %w", err)
	}
	before := breakerOf(row.CarrierKey, row.Failures, row.OpenedAt, row.OpenUntil, row.ProbeAt, row.LastFailure)
	next, _ := BreakerOnSuccess(before)
	if err := q.UpdateAutoDispatchBreaker(ctx, store.UpdateAutoDispatchBreakerParams{
		CarrierKey: carrierKey, Failures: 0, OpenedAt: optTS(next.OpenedAt), OpenUntil: optTS(next.OpenUntil),
		ProbeAt: optTS(next.ProbeAt), LastFailure: optText(next.LastFailure),
	}); err != nil {
		return BreakerState{}, fmt.Errorf("ghi cầu dao tự gửi: %w", err)
	}
	return before, nil
}
