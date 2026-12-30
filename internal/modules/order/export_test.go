package order

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order/internal/pricing"
	"elimaz.com.vn/crm/internal/modules/order/internal/state"
)

// PriceWith cho test gói order_test tính tiền đơn có mã, điểm; bases: nền mã của đơn có dòng cấm mã (nil khi không có).
func PriceWith(in pricing.Input, before pricing.Totals, bases []int64) (pricing.Totals, error) {
	return priceWith(in, before, bases)
}

// NextReturnCode cho test gói order_test gọi hàm sinh mã phiếu trả (chỉ có trong test).
func NextReturnCode(ctx context.Context, tx pgx.Tx) (string, error) { return nextReturnCode(ctx, tx) }

// ApplyTransition cho test gói order_test gọi đường đổi trạng thái duy nhất (Task M2-16; task sau gọi qua hàm nghiệp
// vụ của mình).
func ApplyTransition(ctx context.Context, tx pgx.Tx, w Writer, o *Order, to, pending, reason string, a Actor,
	now time.Time,
) error {
	return w.applyTransition(ctx, tx, o, state.Status(to), pending, reason, a, now)
}

// MergeLines cho test gói order_test gọi hàm gộp dòng cùng biến thể (mutation testing, Task 403).
func MergeLines(items []LineInput) ([]LineInput, error) { return mergeLines(items) }

// SetFallbackHooks đặt móc test của lệnh nhập đơn dự phòng: afterOrder sau mỗi đơn đã commit, inOrderTx cuối
// transaction của một đơn; budget > 0 thay ngân sách một lượt.
func (i *FallbackImporter) SetFallbackHooks(afterOrder func(n int) error, inOrderTx func(ctx context.Context) error,
	budget time.Duration,
) {
	i.afterOrder, i.inOrderTx = afterOrder, inOrderTx
	if budget > 0 {
		i.budget = budget
	}
}

// FallbackRefusal cho test gói order_test gọi đổi lỗi order.Create sang mã dòng của nhập đơn dự phòng (Task 612).
func FallbackRefusal(err error) (string, *uuid.UUID, bool) { return fallbackRefusal(err) }
