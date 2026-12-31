package cash

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
)

// Tiền đặt cọc, chuyển khoản lưu cùng form đơn (PR 15 Đơn hàng, chủ shop duyệt 28/12/2026): bên gọi gửi tổng mong muốn,
// module ghi phiếu chênh lệch vào sổ chỉ ghi thêm.

// ErrPrepaidExceedsTotal là lỗi tiền khách trả trước (kể cả sau khi sửa đơn rẻ đi) lớn hơn tổng đơn.
var ErrPrepaidExceedsTotal = errors.New("cash: tiền trả trước vượt tổng đơn")

// ErrPrepaidBelowBankReceipts là lỗi khi tiền chuyển khoản đặt lại nhỏ hơn số hệ thống đã ghi từ ngân hàng: tiền đó có thật.
var ErrPrepaidBelowBankReceipts = errors.New("cash: tiền chuyển khoản nhỏ hơn số ngân hàng đã báo có")

// Prepaid là tổng tiền đặt cọc, tổng tiền chuyển khoản của một đơn (đồng, không âm).
type Prepaid struct{ Deposit, BankTransfer int64 }

// PrepaidChange là tiền trả trước lúc trước và sau một lần SetPrepaid; hai số bằng nhau là không đổi gì.
type PrepaidChange struct{ Before, After Prepaid }

// Changed báo lần đặt này có ghi phiếu.
func (c PrepaidChange) Changed() bool { return c.Before != c.After }

// add cộng một phiếu vào tiền đang có. Chi hoàn trừ vào chuyển khoản trước rồi tới cọc đang có lúc đó, phần dư là hoàn tiền
// mặt nên bỏ qua: tiền ghi sau lần hoàn (đơn hủy, đã hoàn, rồi mở lại) không bị lần hoàn cũ trừ.
func (p Prepaid) add(method string, amount int64) Prepaid {
	switch method {
	case MethodDeposit:
		p.Deposit += amount
	case MethodBankTransfer:
		p.BankTransfer += amount
	case MethodRefund:
		bank := min(-amount, p.BankTransfer)
		p.BankTransfer -= bank
		p.Deposit -= min(-amount-bank, p.Deposit)
	}
	return p
}

// GetPrepaid đọc tiền đặt cọc, chuyển khoản đang còn của đơn orderID; đơn chưa có phiếu hay không có → 0.
func (*Service) GetPrepaid(ctx context.Context, tx pgx.Tx, orderID uuid.UUID) (Prepaid, error) {
	p, _, err := prepaidOf(ctx, tx, orderID)
	return p, err
}

// prepaidOf đọc tiền trả trước đang còn của đơn và phần chuyển khoản do hệ thống ghi từ ngân hàng còn trong đó (receipts).
func prepaidOf(ctx context.Context, tx pgx.Tx, orderID uuid.UUID) (p Prepaid, receipts int64, err error) {
	rows, err := store.New(tx).PrepaidEntries(ctx, orderID)
	if err != nil {
		return Prepaid{}, 0, fmt.Errorf("đọc tiền trả trước của đơn: %w", err)
	}
	for _, r := range rows {
		p = p.add(r.Method, r.Amount)
		if r.Method == MethodBankTransfer && r.ActorType == ActorSystem && r.Amount > 0 {
			receipts += r.Amount
		}
		receipts = min(receipts, p.BankTransfer) // tiền đã hoàn không còn phải giữ
	}
	return p, receipts, nil
}

// SetPrepaid đưa tổng cọc, tổng chuyển khoản của đơn orderID về đúng want trong tx (WriteTx của tenantID), người ghi a: khóa
// đơn (nhóm 7) → tăng thì thêm phiếu dương, giảm thì thêm phiếu âm cùng phương thức → order.ApplyPaymentTotals. Gọi sau khi
// đơn đã tính lại tổng. Đúng bằng số đang có thì không ghi gì, kể cả khi đơn đã gửi hãng.
//
// Lỗi (bên gọi lùi cả tx): số âm hay quá giới hạn → ErrInvalidInput; đơn không có → ErrOrderNotFound; có đổi mà đơn đã có
// vận đơn hiện hành → ErrCODLockedByShipment, đơn trả hàng hay không ở draft, new, confirmed → ErrPaymentNotAllowed; tiền
// khách trả vượt tổng đơn, kể cả khi tiền giữ nguyên mà đơn rẻ đi → ErrPrepaidExceedsTotal; chuyển
// khoản nhỏ hơn số hệ thống đã ghi từ ngân hàng → ErrPrepaidBelowBankReceipts.
func (s *Service) SetPrepaid(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID, want Prepaid, a Actor) (PrepaidChange, error) {
	if want.Deposit < 0 || want.BankTransfer < 0 || want.Deposit > maxMoney || want.BankTransfer > maxMoney-want.Deposit {
		return PrepaidChange{}, fmt.Errorf("%w: tiền trả trước %d, %d", ErrInvalidInput, want.Deposit, want.BankTransfer)
	}
	snap, err := lockPaymentOrder(ctx, tx, orderID)
	if err != nil {
		return PrepaidChange{}, err
	}
	cur, receipts, err := prepaidOf(ctx, tx, orderID)
	if err != nil {
		return PrepaidChange{}, err
	}
	c := PrepaidChange{Before: cur, After: want}
	open := snap.OrderType != order.OrderTypeCustomerReturn &&
		(snap.Status == order.StatusDraft || snap.Status == order.StatusNew || snap.Status == order.StatusConfirmed)
	switch {
	case !c.Changed() && (snap.CurrentShipmentID != nil || !open):
		return c, nil
	case snap.CurrentShipmentID != nil:
		return PrepaidChange{}, ErrCODLockedByShipment
	case !open:
		return PrepaidChange{}, fmt.Errorf("%w: đơn %s", ErrPaymentNotAllowed, snap.Status)
	case want.BankTransfer < receipts:
		return PrepaidChange{}, fmt.Errorf("%w: đặt %d, ngân hàng đã báo %d", ErrPrepaidBelowBankReceipts, want.BankTransfer, receipts)
	}
	sums, err := store.New(tx).OrderTotals(ctx, orderID)
	if err != nil {
		return PrepaidChange{}, fmt.Errorf("đọc tổng phiếu của đơn: %w", err)
	}
	delta := want.Deposit + want.BankTransfer - cur.Deposit - cur.BankTransfer
	// Cash không tính tiền món đổi đã cấn trừ: phần cấn trừ thừa có khoản hoàn riêng, không chặn lần sửa đơn.
	if sums.Cash+delta > snap.GrandTotal || delta > 0 && sums.Paid+delta > snap.GrandTotal {
		return PrepaidChange{}, fmt.Errorf("%w: đã trả %d, đổi %d, tổng đơn %d", ErrPrepaidExceedsTotal, sums.Paid, delta, snap.GrandTotal)
	}
	if !c.Changed() {
		return c, nil
	}
	now := s.d.Now().UTC()
	if err := s.writePrepaid(ctx, tx, tenantID, orderID, c, a, now); err != nil {
		return PrepaidChange{}, err
	}
	return c, s.applyTotals(ctx, tx, tenantID, snap, max(sums.Paid+delta, 0), a, now)
}

// writePrepaid ghi phiếu chênh lệch của c: tăng là phiếu thu kèm payment.received, giảm là phiếu sửa âm cùng phương thức.
func (s *Service) writePrepaid(
	ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID, c PrepaidChange, a Actor, now time.Time,
) error {
	q := store.New(tx)
	for _, m := range []struct {
		method string
		amount int64
	}{
		{MethodDeposit, c.After.Deposit - c.Before.Deposit},
		{MethodBankTransfer, c.After.BankTransfer - c.Before.BankTransfer},
	} {
		if m.amount == 0 {
			continue
		}
		p, err := q.InsertPayment(ctx, store.InsertPaymentParams{
			OrderID: orderID, Method: m.method, Amount: m.amount, ReceivedAt: now, ActorType: a.Type, ActorID: paymentActorID(a),
			IsCorrection: m.amount < 0,
		})
		if err != nil {
			return fmt.Errorf("ghi phiếu trả trước: %w", err)
		}
		if m.amount < 0 {
			continue
		}
		if err := s.emitReceived(ctx, tx, tenantID, p); err != nil {
			return err
		}
	}
	return nil
}

// emitReceived phát payment.received của phiếu thu p.
func (s *Service) emitReceived(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, p store.CashPayment) error {
	return s.emit(ctx, tx, events.Event{
		TenantID: tenantID, AggregateType: aggregatePayment, AggregateID: p.ID.String(), Seq: 1, Topic: TopicPaymentReceived,
		Payload: PaymentReceived{PaymentID: p.ID, OrderID: p.OrderID, Method: p.Method, Amount: p.Amount},
	})
}
