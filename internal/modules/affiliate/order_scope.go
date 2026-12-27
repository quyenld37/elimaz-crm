package affiliate

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
)

// ScopeOrders trả đơn của hoa hồng hay ghi nhận mã id, rỗng khi không có. Lớp HTTP dùng để xét giới hạn xem đơn (PR PQ-5).
func ScopeOrders(ctx context.Context, tx pgx.Tx, id uuid.UUID) (orders []uuid.UUID, err error) {
	if orders, err = store.New(tx).ScopeOrders(ctx, id); err != nil {
		err = fmt.Errorf("đọc đơn của hoa hồng, ghi nhận: %w", err)
	}
	return orders, err
}
