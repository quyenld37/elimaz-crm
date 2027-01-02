package cash

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Lượt thanh toán chuyển khoản của đơn (plan thanh-toan-truc-tuyen-may-chu, TT-4): một mã chuyển khoản, một số tiền do CRM
// tính, một hạn; mỗi đơn tối đa một lượt đang chờ. Mọi lệnh ghi khóa đơn (ADR-46 nhóm 7) trước, lượt (nhóm 9) sau, và báo
// màn hình đơn đó (order.changed).

// Nguồn của lượt (CHECK origin, migration 0904).
const (
	// AttemptWebCheckout: khách chọn chuyển khoản khi đặt trên web; quá hạn thì đơn còn chờ bị hủy.
	AttemptWebCheckout = "web_checkout"
	// AttemptOrderLink: link nhân viên tạo trên đơn; quá hạn chỉ đóng lượt.
	AttemptOrderLink = "order_link"
)

// Tình trạng của lượt (CHECK status, migration 0904).
const (
	AttemptPending   = "pending"
	AttemptPaid      = "paid"
	AttemptExpired   = "expired"
	AttemptCancelled = "cancelled"
)

// Lý do lượt đã đóng. CloseShipped (CHECK close_reason, migration 0907): hệ thống hủy link vì đơn đã gửi hãng. ClosePaid
// chỉ AttemptByLink trả, không ghi vào bảng: đơn đã nhận đủ tiền theo đường khác (tiền mặt, gắn tay, lượt khác).
const (
	CloseShipped = "shipped"
	ClosePaid    = "paid"
)

// transferCodeTries: số lần sinh mã khác khi trùng mã đã có của shop (32^8 mã, trùng là rất hiếm).
const transferCodeTries = 5

// ErrPaymentMethodUnavailable là lỗi khi shop đang tắt cách thanh toán này hay chưa có tài khoản nhận tiền dùng được.
var ErrPaymentMethodUnavailable = errors.New("cash: cách thanh toán đang tắt")

// OpenAttemptInput là đơn cần mở lượt và nguồn của lượt. Không có số tiền: luôn tính từ đơn.
type OpenAttemptInput struct {
	OrderID uuid.UUID
	Origin  string
}

// AttemptView là một lượt kèm tài khoản nhận và chuỗi QR. Số tài khoản và chuỗi QR mang kiểu Secret để log luôn che.
type AttemptView struct {
	ID, OrderID, AccountID uuid.UUID
	Origin                 string
	Amount                 int64
	TransferCode, Status   string
	// CloseReason: CloseShipped, ClosePaid, hay rỗng khi Status đã nói đủ.
	CloseReason       string
	ExpiresAt         time.Time
	PaidAt            *time.Time
	CreatedAt         time.Time
	BankBin, BankName string
	AccountNumber     logging.Secret
	AccountName       string
	QRPayload         logging.Secret
	Version           int64
}

// OpenAttempt mở lượt cho đơn in.OrderID trong tx (WriteTx của tenantID), người mở a: số tiền là phần còn phải thu của đơn
// đang khóa, hạn theo cài đặt thanh toán. Đơn đang có lượt chờ còn hạn → trả lại đúng lượt đó; quá hạn mà lịch chưa đóng →
// đóng rồi mở lượt mới. Lỗi: ErrInvalidInput (nguồn lạ), ErrOrderNotFound, ErrCODLockedByShipment, ErrPaymentNotAllowed
// (đơn không ở new, confirmed; hết tiền phải thu), ErrPaymentMethodUnavailable.
func (s *Service) OpenAttempt(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, in OpenAttemptInput, a Actor) (AttemptView, error) {
	if in.Origin != AttemptWebCheckout && in.Origin != AttemptOrderLink {
		return AttemptView{}, fmt.Errorf("%w: nguồn lượt thanh toán %q", ErrInvalidInput, in.Origin)
	}
	snap, err := lockPaymentOrder(ctx, tx, in.OrderID)
	if err != nil {
		return AttemptView{}, err
	}
	amount, err := attemptAmount(snap)
	if err != nil {
		return AttemptView{}, err
	}
	q, now := store.New(tx), s.d.Now().UTC()
	cur, found, err := lockPending(ctx, q, snap.ID)
	switch {
	case err != nil:
		return AttemptView{}, err
	case found && cur.ExpiresAt.After(now):
		return mustLatest(s.LatestAttempt(ctx, tx, snap.ID))
	}
	account, minutes, err := usableAccount(ctx, tx, q, in.Origin)
	if err != nil {
		return AttemptView{}, err
	}
	if found {
		if err := closeAttempts(ctx, q, AttemptExpired, now, cur.ID); err != nil {
			return AttemptView{}, err
		}
	}
	if err := insertAttempt(ctx, q, store.InsertAttemptParams{
		OrderID: snap.ID, AccountID: account, Origin: in.Origin, Amount: amount,
		ExpiresAt: now.Add(time.Duration(minutes) * time.Minute), CreatedBy: paymentActorID(a), CreatedAt: now,
	}); err != nil {
		return AttemptView{}, err
	}
	if err := s.signalOrder(ctx, tx, tenantID, snap.ID); err != nil {
		return AttemptView{}, err
	}
	return mustLatest(s.LatestAttempt(ctx, tx, snap.ID))
}

// attemptAmount là tiền còn phải thu của đơn snap khi đơn còn nhận chuyển khoản trước.
func attemptAmount(snap order.Snapshot) (int64, error) {
	remaining := remainingOf(snap)
	switch {
	case snap.OrderType == order.OrderTypeCustomerReturn:
		return 0, fmt.Errorf("%w: đơn trả hàng", ErrPaymentNotAllowed)
	case snap.CurrentShipmentID != nil:
		return 0, ErrCODLockedByShipment
	case snap.Status != order.StatusNew && snap.Status != order.StatusConfirmed:
		return 0, fmt.Errorf("%w: đơn %s", ErrPaymentNotAllowed, snap.Status)
	case remaining == 0:
		return 0, fmt.Errorf("%w: đơn không còn tiền phải thu", ErrPaymentNotAllowed)
	}
	return remaining, nil
}

func remainingOf(snap order.Snapshot) int64 { return max(snap.GrandTotal-snap.PrepaidTotal, 0) }

// usableAccount trả tài khoản nhận tiền và hạn (phút) khi công tắc của nguồn origin đang bật và tài khoản dùng được; không
// thì ErrPaymentMethodUnavailable.
func usableAccount(ctx context.Context, tx pgx.Tx, q *store.Queries, origin string) (uuid.UUID, int, error) {
	p, _, err := GetPaySettings(ctx, tx)
	if err != nil {
		return uuid.Nil, 0, err
	}
	if on := map[string]bool{AttemptWebCheckout: p.WebCheckoutEnabled, AttemptOrderLink: p.OrderLinkEnabled}; !on[origin] {
		return uuid.Nil, 0, ErrPaymentMethodUnavailable
	}
	id, err := q.UsableProviderAccount(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, 0, ErrPaymentMethodUnavailable
	}
	if err != nil {
		return uuid.Nil, 0, fmt.Errorf("tìm tài khoản nhận tiền: %w", err)
	}
	return id, p.ExpiresMinutes, nil
}

// insertAttempt chèn lượt p với mã chuyển khoản mới sinh; trùng mã thì sinh mã khác.
func insertAttempt(ctx context.Context, q *store.Queries, p store.InsertAttemptParams) error {
	for range transferCodeTries {
		code, err := NewTransferCode(rand.Reader)
		if err != nil {
			return err
		}
		p.TransferCode = code
		_, err = q.InsertAttempt(ctx, p)
		if err == nil {
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("ghi lượt thanh toán: %w", err)
		}
	}
	return errors.New("cash: không sinh được mã chuyển khoản chưa dùng")
}

// lockPending khóa lượt đang chờ của đơn orderID (đơn đã khóa); không có → found false.
func lockPending(ctx context.Context, q *store.Queries, orderID uuid.UUID) (r store.LockPendingAttemptRow, found bool, err error) {
	r, err = q.LockPendingAttempt(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return r, false, nil
	}
	if err != nil {
		return r, false, fmt.Errorf("khóa lượt thanh toán của đơn: %w", err)
	}
	return r, true, nil
}

func closeAttempts(ctx context.Context, q *store.Queries, status string, now time.Time, ids ...uuid.UUID) error {
	if _, err := q.ClosePendingAttempts(ctx, store.ClosePendingAttemptsParams{Status: status, Now: now, Ids: ids}); err != nil {
		return fmt.Errorf("đóng lượt thanh toán: %w", err)
	}
	return nil
}

func (s *Service) signalOrder(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID) error {
	return s.orderWriter().SignalChanged(ctx, tx, tenantID, orderID) //nolint:wrapcheck // order đã bọc
}

// SyncAttempt khớp lượt đang chờ của đơn orderID sau khi đơn hay tiền đã trả vừa đổi trong cùng tx; before là số còn phải thu
// trước lần đổi. Số không đổi, đơn không có lượt chờ → không làm gì. Đổi thì lượt cũ cancelled (tiền về theo mã cũ vào Cần
// xử lý); lượt web của đơn còn chờ chuyển khoản được cấp lại với số mới, mã mới, giữ hạn cũ và tài khoản cũ (chủ shop chốt
// 30/12/2026), không xét công tắc; không còn tiền phải thu thì gỡ chờ. Lượt của link chỉ hủy, nhân viên tạo lại. Đơn (chưa
// hủy) đã đủ tiền thì dòng chuyển thiếu còn ở Cần xử lý của nó tự đóng (closeUnderpaid), kể cả khi số còn phải thu không đổi.
func (s *Service) SyncAttempt(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID, before int64, a Actor) error {
	snap, err := lockPaymentOrder(ctx, tx, orderID)
	if err != nil {
		return err
	}
	q, now := store.New(tx), s.d.Now().UTC()
	if orderPaid(&snap) { // đơn sửa rẻ đi tới đúng số khách đã trả: không qua applyTotals
		if err := s.closeUnderpaid(ctx, tx, tenantID, orderID, ResolutionPaidLater, now); err != nil {
			return err
		}
	}
	remaining := remainingOf(snap)
	if remaining == before {
		return nil
	}
	cur, found, err := lockPending(ctx, q, orderID)
	if err != nil || !found {
		return err
	}
	if err := closeAttempts(ctx, q, AttemptCancelled, now, cur.ID); err != nil {
		return err
	}
	waiting := cur.Origin == AttemptWebCheckout && snap.Status == order.StatusNew && snap.PendingReason == order.PendingAwaitingPayment
	switch {
	case waiting && remaining > 0:
		if err := insertAttempt(ctx, q, store.InsertAttemptParams{
			OrderID: orderID, AccountID: cur.AccountID, Origin: cur.Origin, Amount: remaining, ExpiresAt: cur.ExpiresAt,
			CreatedBy: paymentActorID(a), CreatedAt: now,
		}); err != nil {
			return err
		}
	case waiting:
		// ClearPending tự báo màn hình.
		if _, err := s.orderWriter().ClearPending(ctx, tx, snap.SellerID, orderID, snap.Version, orderActor(tenantID, a), now); err != nil {
			return fmt.Errorf("gỡ chờ chuyển khoản của đơn: %w", err)
		}
		return nil
	}
	return s.signalOrder(ctx, tx, tenantID, orderID)
}

// LatestAttempt đọc lượt mới nhất của đơn orderID (mọi tình trạng); đơn chưa có lượt hay của shop khác → nil.
func (*Service) LatestAttempt(ctx context.Context, tx pgx.Tx, orderID uuid.UUID) (*AttemptView, error) {
	r, err := store.New(tx).LatestAttempt(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil //nolint:nilnil // không có lượt là kết quả hợp lệ
	}
	if err != nil {
		return nil, fmt.Errorf("đọc lượt thanh toán của đơn: %w", err)
	}
	return attemptView(r)
}

// attemptView dựng lượt từ dòng r, kèm chuỗi QR.
func attemptView(r store.LatestAttemptRow) (*AttemptView, error) {
	qr, err := BuildVietQR(r.BankBin, r.AccountNumber, r.Amount, r.TransferCode)
	if err != nil {
		return nil, fmt.Errorf("dựng mã QR của lượt %s: %w", r.ID, err)
	}
	v := &AttemptView{
		ID: r.ID, OrderID: r.OrderID, AccountID: r.AccountID, Origin: r.Origin, Amount: r.Amount, TransferCode: r.TransferCode,
		Status: r.Status, CloseReason: r.CloseReason, ExpiresAt: r.ExpiresAt.UTC(), CreatedAt: r.CreatedAt.UTC(),
		BankBin: r.BankBin, BankName: r.BankName,
		AccountNumber: logging.Secret(r.AccountNumber), AccountName: r.AccountName, QRPayload: logging.Secret(qr), Version: r.Version,
	}
	if r.PaidAt.Valid {
		v.PaidAt = new(r.PaidAt.Time.UTC())
	}
	return v, nil
}

// mustLatest đổi kết quả LatestAttempt của đơn chắc chắn vừa có lượt (cùng tx) thành giá trị.
func mustLatest(v *AttemptView, err error) (AttemptView, error) {
	switch {
	case err != nil:
		return AttemptView{}, err
	case v == nil:
		return AttemptView{}, errors.New("cash: lượt thanh toán vừa ghi không đọc lại được")
	}
	return *v, nil
}

// PaymentDeadlines trả hạn của lượt đang chờ theo mã đơn trong ids; đơn không có lượt chờ thì vắng.
func (*Service) PaymentDeadlines(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]time.Time, error) {
	rows, err := store.New(tx).PaymentDeadlines(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc hạn chuyển khoản của các đơn: %w", err)
	}
	out := make(map[uuid.UUID]time.Time, len(rows))
	for _, r := range rows {
		out[r.OrderID] = r.ExpiresAt.UTC()
	}
	return out, nil
}
