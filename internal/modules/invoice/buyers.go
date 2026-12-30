package invoice

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Thông tin xuất hóa đơn của một đơn (plan hoa-don-dien-tu-may-chu, PR HD-3): nhân viên điền ở tab Xuất hóa đơn của
// form đơn. Mọi ô là dữ liệu cá nhân của người mua: không ghi log, audit. Thứ tự khóa: ADR-46 nhóm 12e, hóa đơn của đơn
// trước invoice.order_buyers.

// Loại người mua của OrderBuyer.Kind.
const (
	BuyerCompany   = "company"   // doanh nghiệp
	BuyerHousehold = "household" // hộ kinh doanh
	BuyerPerson    = "person"    // cá nhân, không bắt buộc mã số thuế
	BuyerSole      = "sole"      // cá nhân kinh doanh
)

const (
	maxBuyerName    = 200
	maxBuyerAddress = 500
	maxBuyerPhone   = 20
	maxBuyerEmail   = 254
)

var buyerTaxCodeRe = regexp.MustCompile(`^([0-9]{10}|[0-9]{13})$`)

// OrderBuyer là thông tin xuất hóa đơn của một đơn. WantsInvoice false: khách không lấy hóa đơn, hóa đơn của đơn ghi
// người mua theo mẫu mặc định của cài đặt.
type OrderBuyer struct {
	WantsInvoice        bool
	Kind, Name, TaxCode string
	Address             logging.Address
	Receiver            string
	Phone               logging.Phone
	Email               string
}

// LogValue che toàn bộ thông tin xuất hóa đơn khi bị ghi log.
func (OrderBuyer) LogValue() slog.Value { return logging.Secret("").LogValue() }

// GetOrderBuyer trả thông tin xuất hóa đơn của đơn orderID (của sellerID) trong tx; đơn chưa điền thì trả bản trống loại
// company. Lỗi: order.ErrNotFound.
func GetOrderBuyer(ctx context.Context, tx pgx.Tx, sellerID, orderID uuid.UUID) (OrderBuyer, error) {
	if _, err := order.Get(ctx, tx, sellerID, orderID); err != nil {
		return OrderBuyer{}, fmt.Errorf("đọc đơn của thông tin xuất hóa đơn: %w", err)
	}
	b, err := orderBuyer(ctx, store.New(tx), orderID)
	if err != nil {
		return OrderBuyer{}, err
	}
	if b == nil {
		return OrderBuyer{Kind: BuyerCompany}, nil
	}
	return *b, nil
}

// PutOrderBuyer lưu thông tin xuất hóa đơn in cho đơn orderID trong tx của bên gọi; đơn đã có hóa đơn chưa gửi hãng thì
// dựng lại hóa đơn đó theo thông tin mới. by là nhân viên lưu. Lỗi: order.ErrNotFound, ErrSettingOutOfRange (tên ô),
// ErrTaxCodeInvalid, ErrIssuedLocked (hóa đơn của đơn đang hoặc đã phát hành).
func PutOrderBuyer(ctx context.Context, tx pgx.Tx, tenantID, sellerID, orderID uuid.UUID, in OrderBuyer, by uuid.UUID,
) (OrderBuyer, error) {
	in, err := cleanBuyer(in)
	if err != nil {
		return OrderBuyer{}, err
	}
	o, err := order.Get(ctx, tx, sellerID, orderID)
	if err != nil {
		return OrderBuyer{}, fmt.Errorf("đọc đơn của thông tin xuất hóa đơn: %w", err)
	}
	q := store.New(tx)
	// Khóa theo đơn trước: consumer đang lập hóa đơn cho đơn này (đã đọc thông tin cũ, chưa commit) thì chờ nó xong,
	// rồi câu khóa hóa đơn dưới đây thấy hóa đơn đó và dựng lại theo thông tin mới.
	if err := q.LockOrderInvoice(ctx, orderID); err != nil {
		return OrderBuyer{}, fmt.Errorf("khóa đơn để lưu thông tin xuất hóa đơn: %w", err)
	}
	inv, err := q.LockSaleInvoiceOfOrder(ctx, orderID)
	found := err == nil
	switch {
	case errors.Is(err, pgx.ErrNoRows):
	case err != nil:
		return OrderBuyer{}, fmt.Errorf("khóa hóa đơn của đơn: %w", err)
	case !editable(inv.Status):
		return OrderBuyer{}, ErrIssuedLocked
	}
	err = q.UpsertOrderBuyer(ctx, store.UpsertOrderBuyerParams{
		TenantID: tenantID, OrderID: orderID, WantsInvoice: in.WantsInvoice, Kind: in.Kind, Name: in.Name,
		TaxCode: in.TaxCode, Address: string(in.Address), Receiver: in.Receiver, Phone: string(in.Phone),
		Email: in.Email, UpdatedBy: &by,
	})
	if err != nil {
		return OrderBuyer{}, fmt.Errorf("lưu thông tin xuất hóa đơn của đơn: %w", err)
	}
	if found {
		if _, err := rebuildLocked(ctx, tx, tenantID, inv.ID, o, &by); err != nil {
			return OrderBuyer{}, err
		}
	}
	return in, nil
}

// orderBuyer đọc thông tin xuất hóa đơn của đơn; nil khi chưa điền.
func orderBuyer(ctx context.Context, q *store.Queries, orderID uuid.UUID) (*OrderBuyer, error) {
	r, err := q.GetOrderBuyer(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil //nolint:nilnil // chưa điền không phải lỗi
	}
	if err != nil {
		return nil, fmt.Errorf("đọc thông tin xuất hóa đơn của đơn: %w", err)
	}
	return &OrderBuyer{
		WantsInvoice: r.WantsInvoice, Kind: r.Kind, Name: r.Name, TaxCode: r.TaxCode, Address: logging.Address(r.Address),
		Receiver: r.Receiver, Phone: logging.Phone(r.Phone), Email: r.Email,
	}, nil
}

// cleanBuyer cắt khoảng trắng và kiểm từng ô. Khách lấy hóa đơn thì phải có tên; mã số thuế 10 hoặc 13 chữ số, chỉ loại
// person được bỏ trống.
func cleanBuyer(b OrderBuyer) (OrderBuyer, error) {
	b.Name, b.TaxCode, b.Receiver = strings.TrimSpace(b.Name), strings.TrimSpace(b.TaxCode), strings.TrimSpace(b.Receiver)
	b.Address = logging.Address(strings.TrimSpace(string(b.Address)))
	b.Phone, b.Email = logging.Phone(strings.TrimSpace(string(b.Phone))), strings.TrimSpace(b.Email)
	checks := []struct {
		field string
		ok    bool
	}{
		{"kind", slices.Contains([]string{BuyerCompany, BuyerHousehold, BuyerPerson, BuyerSole}, b.Kind)},
		{"name", utf8.RuneCountInString(b.Name) <= maxBuyerName && (b.Name != "" || !b.WantsInvoice)},
		{"address", utf8.RuneCountInString(string(b.Address)) <= maxBuyerAddress},
		{"receiver", utf8.RuneCountInString(b.Receiver) <= maxBuyerName},
		{"phone", utf8.RuneCountInString(string(b.Phone)) <= maxBuyerPhone},
		{"email", utf8.RuneCountInString(b.Email) <= maxBuyerEmail},
	}
	for _, c := range checks {
		if !c.ok {
			return OrderBuyer{}, &SettingOutOfRangeError{Field: c.field}
		}
	}
	needTax := b.WantsInvoice && b.Kind != BuyerPerson
	if (b.TaxCode != "" || needTax) && !buyerTaxCodeRe.MatchString(b.TaxCode) {
		return OrderBuyer{}, ErrTaxCodeInvalid
	}
	return b, nil
}
