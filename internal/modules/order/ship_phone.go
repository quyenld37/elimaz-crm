package order

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// SĐT người nhận khi người lên đơn, sửa đơn chỉ thấy số đã che nên không gửi số (PR PQ-6): máy chủ tự lấy số đang lưu.

// PhoneSource là nơi lấy SĐT người nhận của đơn sắp tạo cho khách CustomerID (nil: khách mới): CopiedFrom là đơn gốc khi sao
// chép, PhoneFrom là đơn mà số đang che trên màn được lấy ra. Bên gọi đã kiểm người gọi được xem hai đơn này.
type PhoneSource struct {
	CustomerID, CopiedFrom, PhoneFrom *uuid.UUID
}

// Resolve kiểm hai đơn của s và, khi need, trả SĐT người nhận theo thứ tự: CopiedFrom (khi vẫn là đơn của khách này),
// PhoneFrom, rồi customer.ShipPhone. Đơn không có, đã xóa, hay PhoneFrom của khách khác → ErrSourceOrderNotFound; không tìm ra
// số → customer.ErrInvalidPhone. Không need → rỗng.
func (s PhoneSource) Resolve(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, need bool) (logging.Phone, error) {
	copied, _, err := s.orderPhone(ctx, tx, sellerID, s.CopiedFrom)
	if err != nil {
		return "", err
	}
	from, same, err := s.orderPhone(ctx, tx, sellerID, s.PhoneFrom)
	switch {
	case err != nil:
		return "", err
	case s.PhoneFrom != nil && !same:
		return "", ErrSourceOrderNotFound
	case !need:
		return "", nil
	case copied != "":
		return copied, nil
	case from != "":
		return from, nil
	case s.CustomerID == nil:
		return "", customer.ErrInvalidPhone
	}
	return customerShipPhone(ctx, tx, *s.CustomerID)
}

// orderPhone trả SĐT người nhận của đơn id (nil: rỗng) và đơn có phải của khách s.CustomerID (cùng nhóm hồ sơ đã gộp)
// không; của khách khác thì không trả số.
func (s PhoneSource) orderPhone(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, id *uuid.UUID) (phone logging.Phone, same bool, err error) {
	if id == nil {
		return "", false, nil
	}
	o, err := Get(ctx, tx, sellerID, *id)
	if errors.Is(err, ErrNotFound) {
		return "", false, ErrSourceOrderNotFound
	}
	if err != nil || s.CustomerID == nil {
		return "", false, err
	}
	if o.CustomerID != *s.CustomerID {
		want, err := customer.RootOf(ctx, tx, *s.CustomerID)
		if errors.Is(err, customer.ErrNotFound) {
			return "", false, nil
		}
		if err != nil {
			return "", false, fmt.Errorf("đọc gốc của khách lên đơn: %w", err)
		}
		got, err := customer.RootOf(ctx, tx, o.CustomerID)
		if err != nil {
			return "", false, fmt.Errorf("đọc gốc của khách đơn gốc: %w", err)
		}
		if want != got {
			return "", false, nil
		}
	}
	return o.ShipAddress.Phone, true, nil
}

// customerShipPhone là customer.ShipPhone; khách không có số nào → customer.ErrInvalidPhone.
func customerShipPhone(ctx context.Context, tx pgx.Tx, id uuid.UUID) (logging.Phone, error) {
	p, err := customer.ShipPhone(ctx, tx, id)
	if err != nil {
		return "", fmt.Errorf("SĐT giao của khách: %w", err)
	}
	if p == "" {
		return "", customer.ErrInvalidPhone
	}
	return p, nil
}

// keepPhone điền SĐT đang lưu của đơn cur vào địa chỉ sửa khi người sửa không gửi số (EditInput.KeepShipPhone); đơn chưa có
// số (đơn nháp chưa có địa chỉ) thì lấy SĐT giao của khách.
func (r *editRequest) keepPhone(ctx context.Context, tx pgx.Tx, cur Order) error {
	if r.in.ShipAddress == nil || !r.in.KeepShipPhone {
		return nil
	}
	a := *r.in.ShipAddress
	if a.Phone = cur.ShipAddress.Phone; a.Phone == "" {
		var err error
		if a.Phone, err = customerShipPhone(ctx, tx, cur.CustomerID); err != nil {
			return err
		}
	}
	addr, err := cleanAddress(a)
	r.addr = addr
	return err
}
