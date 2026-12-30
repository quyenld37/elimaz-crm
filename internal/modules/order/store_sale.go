package order

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order/internal/store"
)

// Hóa đơn bán tại quầy: đơn kênh store, khách trả đủ tiền và cầm hàng về ngay, không địa chỉ, không vận đơn
// (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-3). Chỉ module pos gọi hai hàm dưới, trong cùng một transaction.

// StoreSaleInput là một hóa đơn tại quầy. Customer.WalkIn: hóa đơn không ghi khách. CareBy là nhân viên bán hàng.
type StoreSaleInput struct {
	IdempotencyKey  uuid.UUID
	Customer        customer.OrderCustomerInput
	Lines           []LineInput
	OrderDiscount   int64
	CouponCode      string
	TrafficSourceID *uuid.UUID
	CareBy          *uuid.UUID
}

// CreateStoreSale tạo hóa đơn kênh store ở confirmed bằng cùng các bước với Create, khác hai chỗ: không cần địa chỉ, không
// được bán vượt tồn (*OutOfStockError). Luật giảm giá như đơn nhân viên lên (ADR-56): dòng nêu chiến dịch mà còn giảm tay →
// ErrInvalidInput; giảm cả đơn thì được. Người bán, kho là mặc định của shop. Bên gọi thu đủ tiền (cash.RecordPayment) rồi gọi CompleteStoreSale trong cùng transaction.
func (w Writer) CreateStoreSale(ctx context.Context, tx pgx.Tx, in StoreSaleInput, a Actor, now time.Time) (CreateResult, error) {
	return w.create(ctx, tx, CreateInput{
		IdempotencyKey: in.IdempotencyKey, Channel: ChannelStore, Customer: in.Customer, Lines: in.Lines,
		OrderDiscount: in.OrderDiscount, CouponCode: in.CouponCode, TrafficSourceID: in.TrafficSourceID, CareBy: in.CareBy,
		Intent: IntentConfirmed, counter: true,
	}, nil, a, now)
}

// CompleteStoreSale giao hàng tại quầy: trừ tồn hàng đang giữ rồi đưa đơn confirmed → delivered (sự kiện order.delivered).
// Đường delivered chung đòi vận đơn; hàm này chỉ nhận đơn kênh store, đang confirmed, không vận đơn, đã thu đủ tiền — khác
// → ErrInvalidTransition; không có đơn, đơn đã xóa → ErrNotFound.
func (w Writer) CompleteStoreSale(ctx context.Context, tx pgx.Tx, sellerID, orderID uuid.UUID, a Actor, now time.Time) error {
	stock, err := w.stock()
	if err != nil {
		return err
	}
	d := shipmentStep{q: store.New(tx), stock: stock, who: inventory.Actor{Type: a.stockKind(), ID: a.UserID}}
	if d.o, err = lockLiveOrder(ctx, d.q, sellerID, orderID); err != nil {
		return err
	}
	if d.o.Channel != ChannelStore || d.o.Status != StatusConfirmed || d.o.CurrentShipmentID.Valid || d.o.CodAmount != 0 {
		return fmt.Errorf("%w: chỉ hoàn tất hóa đơn tại quầy đã thu đủ tiền", ErrInvalidTransition)
	}
	if d.items, err = d.q.OrderItemIDs(ctx, store.OrderItemIDsParams{SellerID: sellerID, OrderID: orderID}); err != nil {
		return fmt.Errorf("đọc dòng hóa đơn: %w", err)
	}
	if err := stock.StartTransitByItems(ctx, tx, d.items, d.who); err != nil {
		return fmt.Errorf("xuất hàng tại quầy: %w", err)
	}
	if err := stock.ConsumeByItems(ctx, tx, d.items, d.who); err != nil {
		return fmt.Errorf("trừ tồn tại quầy: %w", err)
	}
	return w.finishDelivered(ctx, tx, d, transitionOpt{}, a, now)
}
