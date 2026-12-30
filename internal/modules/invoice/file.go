package invoice

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// File tải tệp hóa đơn có mã tham chiếu ref của tenantID từ hãng (plan hoa-don-dien-tu-may-chu, PR HD-4): đọc tài khoản
// hãng trong một transaction ngắn rồi gọi hãng ngoài transaction. Bên gọi đã kiểm người gọi được xem hóa đơn và hóa đơn
// đã phát hành (ErrNotIssued là của bên gọi). Lỗi: ErrEntityMissing (chưa có pháp nhân hay tài khoản hãng),
// ErrProviderUnavailable (hãng không bật, không mở được mật khẩu, hãng không trả tệp; lỗi của hãng không chép lên vì có
// thể mang dữ liệu người mua).
func (s *Service) File(ctx context.Context, tenantID uuid.UUID, ref string) (name string, body []byte, err error) {
	if s.d.DB == nil {
		return "", nil, ErrProviderUnavailable
	}
	var ent store.GetEntityRow
	err = tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) (err error) {
		ent, err = store.New(tx).GetEntity(ctx) // RetryTx có thể chạy lại: gán lại cả dòng
		return err                              //nolint:wrapcheck // bọc ở dưới
	})
	switch {
	case errors.Is(err, pgx.ErrNoRows), err == nil && len(ent.CredentialEnc) == 0:
		return "", nil, ErrEntityMissing
	case err != nil:
		return "", nil, fmt.Errorf("đọc pháp nhân để tải tệp hóa đơn: %w", err)
	}
	acc, provider, err := s.accountOf(tenantID, ent)
	if err != nil {
		return "", nil, ErrProviderUnavailable
	}
	if name, body, err = provider.File(ctx, acc, ref); err != nil {
		return "", nil, ErrProviderUnavailable
	}
	return name, body, nil
}
