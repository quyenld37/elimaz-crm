package pos

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/pos/internal/store"
)

// ReturnLine là số cái trả của một dòng hóa đơn.
type ReturnLine struct {
	SaleLineID uuid.UUID
	Qty        int32
}

// ReturnInput là một lệnh trả hàng của hóa đơn SaleID. RefundAmount là tiền trả khách màn hình đang hiện (tiền hàng trừ Fee), máy
// chủ chỉ dùng để so. Method: cash.MethodCash hay cash.MethodBankTransfer.
type ReturnInput struct {
	SaleID       uuid.UUID
	Lines        []ReturnLine
	Fee          int64
	RefundAmount int64
	Method       string
	Note         string
}

// LogValue chỉ ghi số dòng và số tiền: ghi chú có thể nhắc tới khách.
func (in ReturnInput) LogValue() slog.Value {
	return slog.GroupValue(slog.Int("lines", len(in.Lines)), slog.Int64("fee", in.Fee), slog.Int64("refundAmount", in.RefundAmount))
}

// Return là phiếu trả vừa lập.
type Return struct {
	ID, SaleID, ShiftID uuid.UUID
	Code, Method        string
	Fee, RefundAmount   int64
}

// Return nhận trả hàng tại quầy trong tx của bên gọi: khóa ca đang mở, lập phiếu khách trả của hóa đơn, so tiền trả khách với số
// màn hình gửi, chi tiền ngay, nhập lại kho đủ số (hàng bán được), rồi ghi pos.returns. Lỗi nào cũng để bên gọi lùi cả
// transaction. Không có khóa nghiệp vụ: gửi lại do lớp Idempotency-Key của HTTP chặn.
//
// Lỗi: ErrShiftNotOpen, ErrShiftStale; ErrRefundMismatch; và mọi lỗi của order.Writer.CreateStoreReturn (không có hóa đơn →
// order.ErrNotFound, đơn không bán ở quầy → order.ErrReturnNotAllowed, đã trả hết → order.ErrStoreSaleReturned, quá số còn lại →
// order.ErrReturnQtyExceeds, phí quá tiền hàng → order.ErrReturnFeeExceeds).
func (t Till) Return(ctx context.Context, tx pgx.Tx, u identity.AuthUser, in ReturnInput, now time.Time) (Return, error) {
	in.Note = strings.TrimSpace(in.Note)
	if err := in.check(); err != nil {
		return Return{}, err
	}
	q := store.New(tx)
	shift, err := lockForSale(ctx, q, now)
	if err != nil {
		return Return{}, err
	}
	seller, err := catalog.DefaultSeller(ctx, tx)
	if err != nil {
		return Return{}, fmt.Errorf("người bán của quầy: %w", err)
	}
	lines := make([]order.ReturnLineInput, len(in.Lines))
	for i, l := range in.Lines {
		lines[i] = order.ReturnLineInput{OrderItemID: l.SaleLineID, Quantity: int(l.Qty)}
	}
	r, err := t.Orders.CreateStoreReturn(ctx, tx, seller, in.SaleID, lines, in.Fee, in.Note, orderActor(u), now)
	if err != nil {
		return Return{}, fmt.Errorf("lập phiếu trả: %w", err)
	}
	if r.RefundAmount != in.RefundAmount {
		return Return{}, fmt.Errorf("phiếu trả: %w", ErrRefundMismatch)
	}
	if err := t.payBack(ctx, tx, u, r, in.Method); err != nil {
		return Return{}, err
	}
	if err := t.restock(ctx, tx, u, seller, r, now); err != nil {
		return Return{}, err
	}
	if err := q.InsertReturn(ctx, store.InsertReturnParams{
		ReturnID: r.ID, TenantID: u.TenantID, ShiftID: shift.ID, CashierID: u.UserID, ReturnedAt: now.UTC(), Method: in.Method,
		RefundAmount: r.RefundAmount,
	}); err != nil {
		return Return{}, fmt.Errorf("ghi phiếu trả vào ca: %w", err)
	}
	return Return{
		ID: r.ID, SaleID: in.SaleID, ShiftID: shift.ID, Code: r.Code, Method: in.Method, Fee: r.ReturnFee, RefundAmount: r.RefundAmount,
	}, nil
}

// check kiểm phần không cần database; số dòng, số lượng, dòng trùng do module đơn kiểm.
func (in ReturnInput) check() error {
	if len(in.Lines) == 0 || !moneyOK(in.Fee, in.RefundAmount) || !textOK(in.Note) ||
		in.Method != cash.MethodCash && in.Method != cash.MethodBankTransfer {
		return fmt.Errorf("phiếu trả: %w", ErrInvalidInput)
	}
	return nil
}

// payBack chi tiền trả khách của phiếu r trước khi nhập kho (ADR-46: tiền nhóm 9, tồn nhóm 11). Phí bằng tiền hàng thì không chi.
func (t Till) payBack(ctx context.Context, tx pgx.Tx, u identity.AuthUser, r order.Return, method string) error {
	if r.RefundAmount == 0 {
		return nil
	}
	reference := "Trả hàng " + r.Code + ", tiền mặt"
	if method == cash.MethodBankTransfer {
		reference = "Trả hàng " + r.Code + ", chuyển khoản"
	}
	if err := t.Cash.PayReturnNow(ctx, tx, u.TenantID, r.OrderID, r.ID, r.RefundAmount, reference, cashActor(u)); err != nil {
		return fmt.Errorf("trả tiền khách: %w", err)
	}
	return nil
}

// restock nhập lại kho đủ số của phiếu r, hàng bán được.
func (t Till) restock(ctx context.Context, tx pgx.Tx, u identity.AuthUser, seller uuid.UUID, r order.Return, now time.Time) error {
	var lines []order.ReceiveLine
	for _, it := range r.Items {
		lines = append(lines, order.ReceiveLine{OrderItemID: it.OrderItemID, Condition: order.ConditionSellable})
	}
	if _, err := t.Orders.ReceiveReturn(ctx, tx, seller, r.ID, r.Version, lines, orderActor(u), now); err != nil {
		return fmt.Errorf("nhập lại kho: %w", err)
	}
	return nil
}
