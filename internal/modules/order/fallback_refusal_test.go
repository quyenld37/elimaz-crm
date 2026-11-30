package order_test

import (
	"fmt"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Task 612: nhập đơn dự phòng nhận biết thiếu hàng bằng *order.OutOfStockError (errors.As, kể cả khi bị bọc), không
// bằng lỗi của kho; lỗi kho chưa đổi hay sentinel trần không mang biến thể thì không được nhận là dòng thiếu hàng.
func TestFallbackRefusal_OutOfStockByOrderError(t *testing.T) {
	t.Parallel()
	v := uuid.New()
	oos := &order.OutOfStockError{VariantID: v, Available: 0}

	for name, err := range map[string]error{
		"trực tiếp": oos,
		"bị bọc":    fmt.Errorf("tạo đơn dòng L2: %w", oos),
	} {
		code, got, ok := order.FallbackRefusal(err)
		if !ok || code != order.FallbackErrOutOfStock || got == nil || *got != v {
			t.Errorf("%s: (%q, %v, %v), mong (out_of_stock, %s, true)", name, code, got, ok, v)
		}
	}

	for name, err := range map[string]error{
		"lỗi kho chưa đổi":    &inventory.InsufficientError{VariantID: v, Available: 0},
		"sentinel không biến": order.ErrOutOfStock,
	} {
		if code, got, ok := order.FallbackRefusal(err); ok {
			t.Errorf("%s: không được nhận là từ chối dòng, có (%q, %v)", name, code, got)
		}
	}
}
