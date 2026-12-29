package refunds

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
)

// replacementState là phần của đơn thay thế quyết định tiền món trả được bù tới đâu: tổng đơn grand, phiếu cấn trừ credit,
// mọi phiếu paid (gồm credit), có vận đơn hiện hành (shipped), phiếu đổi đã mở nghĩa vụ hoàn (settled).
type replacementState struct {
	status              string
	grand, credit, paid int64
	shipped, settled    bool
}

// owed là phần tiền hoàn cuối final của phiếu đổi đã nhận mà đơn thay thế không bù (gồm phần đã chi): cấn trừ chỉ tính tới
// tổng đơn hiện tại (đơn sửa rẻ đi sau khi cấn trừ thì dư ra), đơn đã hủy hay giao hỏng đã về kho thì không bù gì. Đơn đang
// chờ hãng hủy coi như đã hủy; riêng lúc mở nghĩa vụ thì chờ hãng trả lời (syncExchange).
func (s replacementState) owed(final int64) int64 {
	switch {
	case s.status == order.StatusCancelled || s.status == order.StatusCancelRequested || s.status == order.StatusReturned:
		return surplus(final, 0)
	case s.credit > 0:
		return surplus(final, creditAmount(s.credit, s.grand, s.paid-s.credit))
	case s.settled || s.shipped ||
		(s.status != order.StatusDraft && s.status != order.StatusNew && s.status != order.StatusConfirmed):
		return surplus(final, 0)
	}
	return surplus(final, creditAmount(final, s.grand, s.paid))
}

// Owed là khoản shop phải hoàn của phiếu đổi đã tạo đơn thay thế orderID (người bán sellerID), theo tình trạng hiện tại của
// đơn đó. Đơn không phải đơn thay thế, hay kho chưa nhận phiếu → 0. Không khóa: gọi sau lần ghi đã khóa đơn thay thế.
func Owed(ctx context.Context, tx pgx.Tx, sellerID, orderID uuid.UUID) (int64, error) {
	q := store.New(tx)
	r, err := q.ExchangeReturnOfReplacement(ctx, orderID)
	if err != nil {
		return 0, notFoundIsNone(err, "đọc phiếu đổi của đơn", pgx.ErrNoRows)
	}
	if r.Status != order.ReturnRestocked && r.Status != order.ReturnClosed {
		return 0, nil
	}
	o, err := order.Get(ctx, tx, sellerID, orderID)
	if errors.Is(err, order.ErrNotFound) { // đã xóa: như đã hủy
		return surplus(r.RefundAmount, 0), nil
	}
	if err != nil {
		return 0, fmt.Errorf("đọc đơn thay thế: %w", err)
	}
	s, err := stateOf(ctx, q, r, orderID,
		replacementState{status: o.Status, grand: o.GrandTotal, shipped: o.CurrentShipmentID != nil})
	if err != nil {
		return 0, err
	}
	return s.owed(r.RefundAmount), nil
}

// stateOf thêm phần tiền vào s (status, grand, shipped của đơn thay thế orderID của phiếu đổi r). Đơn thay thế giao một phần:
// grand chỉ còn phần khách nhận trừ COD hãng đã thu, phần cấn trừ vượt số đó là tiền món cũ khách chưa dùng.
func stateOf(ctx context.Context, q *store.Queries, r store.ExchangeReturnOfReplacementRow, orderID uuid.UUID,
	s replacementState,
) (replacementState, error) {
	var err error
	if s.credit, err = q.ExchangeCredit(ctx, store.ExchangeCreditParams{OrderID: orderID, Reference: creditRef(r.ID)}); err != nil {
		return s, fmt.Errorf("đọc phiếu cấn trừ: %w", err)
	}
	sums, err := q.OrderTotals(ctx, orderID)
	if err != nil {
		return s, fmt.Errorf("đọc tổng phiếu của đơn thay thế: %w", err)
	}
	d, err := q.PartialDelivery(ctx, orderID)
	if err != nil {
		return s, fmt.Errorf("đọc phần giao một phần của đơn thay thế: %w", err)
	}
	s.grand -= d.Undelivered + d.Collected
	s.paid = sums.Cash + s.credit // gồm cả phần cấn trừ đã trả lại khách: owed là tổng phải hoàn, chưa trừ phần đã chi
	if s.settled, err = q.ExchangeObligationExists(ctx, store.ExchangeObligationExistsParams{OrderID: r.OrderID, ReturnID: r.ID}); err != nil {
		return s, fmt.Errorf("đọc nghĩa vụ hoàn của phiếu đổi: %w", err)
	}
	return s, nil
}

// Origins trả các đơn mà orderID thay thế, gần nhất trước (đổi nhiều lần: đơn gốc của đơn gốc…); đơn thường → rỗng.
func Origins(ctx context.Context, tx pgx.Tx, orderID uuid.UUID) ([]uuid.UUID, error) {
	q := store.New(tx)
	var out []uuid.UUID
	for {
		r, err := q.ExchangeReturnOfReplacement(ctx, orderID)
		if errors.Is(err, pgx.ErrNoRows) {
			return out, nil
		}
		if err != nil {
			return nil, fmt.Errorf("đọc phiếu đổi của đơn thay thế: %w", err)
		}
		orderID = r.OrderID
		out = append(out, orderID)
	}
}
