package customer

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer/internal/store"
)

// walkInName là tên hồ sơ của hóa đơn quầy không ghi khách.
const walkInName = "Khách lẻ"

// walkIn trả hồ sơ "Khách lẻ" của cửa hàng, chưa có thì tạo. Không khóa dòng: mọi hóa đơn không ghi khách dùng chung hồ sơ
// này, khóa thì chúng phải chờ nhau. Hồ sơ không có danh tính, không vào danh sách, thống kê, gộp (migration 0889).
func walkIn(ctx context.Context, tx pgx.Tx, now time.Time) (uuid.UUID, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return uuid.Nil, fmt.Errorf("sinh mã khách lẻ: %w", err)
	}
	q := store.New(tx)
	if err := q.EnsureWalkIn(ctx, store.EnsureWalkInParams{
		ID: id, FullName: walkInName, NameSearch: NormalizeName(walkInName), Now: now,
	}); err != nil {
		return uuid.Nil, fmt.Errorf("tạo hồ sơ khách lẻ: %w", err)
	}
	if id, err = q.GetWalkIn(ctx); err != nil {
		return uuid.Nil, fmt.Errorf("đọc hồ sơ khách lẻ: %w", err)
	}
	return id, nil
}

// IsWalkIn cho biết id có phải hồ sơ "Khách lẻ" không: hồ sơ gom mọi hóa đơn quầy không ghi khách nên chỉ số, điểm của nó
// không có nghĩa.
func IsWalkIn(ctx context.Context, tx pgx.Tx, id uuid.UUID) (bool, error) {
	is, err := store.New(tx).IsWalkIn(ctx, id)
	if err != nil {
		return false, fmt.Errorf("kiểm hồ sơ khách lẻ: %w", err)
	}
	return is, nil
}
