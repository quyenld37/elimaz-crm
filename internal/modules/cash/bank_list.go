package cash

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Danh sách của màn Xác nhận thanh toán (plan thanh-toan-truc-tuyen-may-chu, TT-7): giao dịch tiền vào và lượt đang chờ khách
// chuyển, cùng một hình dòng. Nội dung chuyển khoản, người chuyển mang kiểu logging.Text.

// Tab của màn Xác nhận thanh toán.
const (
	TxnTabAll     = "all"
	TxnTabWaiting = "waiting"
	TxnTabPaid    = "paid"
	TxnTabReview  = "review"

	// TxnWaiting là tình trạng của dòng lượt đang chờ khách chuyển (chưa có giao dịch nào).
	TxnWaiting = "waiting"

	txnKindAttempt = "attempt"
)

// BankTxnFilter là bộ lọc của danh sách và số đếm. From, To: khoảng giờ [From, To) của tiền về (lượt chờ: lúc tạo). Q: một
// phần mã giao dịch, nội dung hay mã chuyển khoản; OrderCode: một phần mã đơn; Account: một phần số tài khoản người chuyển.
type BankTxnFilter struct {
	From, To             *time.Time
	AmountFrom, AmountTo *int64
	Q, OrderCode         string
	Account              logging.Text
}

// BankTxnCursor là vị trí dòng cuối của trang trước.
type BankTxnCursor struct {
	At time.Time
	ID uuid.UUID
}

// BankTxnItem là một dòng của màn. Lượt đang chờ: State TxnWaiting, ID là mã lượt, At là lúc tạo, ExpiresAt có, các ô của giao
// dịch rỗng. Expected: số đơn cần theo lượt của giao dịch (0: không biết). OrderCancelled: đơn của dòng đang ở đã hủy.
// RefundedBeforeReopen: dòng "đơn đã hủy" còn ở Cần xử lý mà tiền của nó đã hoàn hết cho khách trước khi đơn mở lại (đơn
// mở lại không nhận tiền này; refundedTxns). Chỉ ListBankTxns và GetBankTxnItem điền. RefundRemaining: dòng chuyển thừa, chuyển
// thiếu, đơn đã hủy, đã gửi hãng còn ở Cần xử lý, số tiền của đơn còn phải hoàn khách (0: không có khoản đang mở).
type BankTxnItem struct {
	ID                              uuid.UUID
	Waiting                         bool
	At                              time.Time
	Amount, Expected                int64
	State, ReviewReason, Resolution string
	OrderID                         *uuid.UUID
	OrderCode                       string
	OrderCancelled                  bool
	RefundedBeforeReopen            bool
	RefundRemaining                 int64
	ProviderTxnID                   string
	Content, PayerAccount           logging.Text
	PayerName                       logging.Text
	ResolvedBy                      *uuid.UUID
	ExpiresAt                       *time.Time
	Version                         int64
}

// BankTxnCounts là số dòng của bốn tab theo cùng một bộ lọc.
type BankTxnCounts struct{ All, Waiting, Paid, Review int64 }

func nullTime(t *time.Time) pgtype.Timestamptz {
	if t == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: t.UTC(), Valid: true}
}

func nullInt(n *int64) pgtype.Int8 {
	var v int64
	if n != nil {
		v = *n
	}
	return pgtype.Int8{Int64: v, Valid: n != nil}
}

func bankTxnItem(r store.ListBankTxnRowsRow) BankTxnItem {
	it := BankTxnItem{
		ID: r.ID, Waiting: r.Kind == txnKindAttempt, At: r.At.UTC(), Amount: r.Amount, Expected: r.Expected, State: r.State,
		ReviewReason: r.ReviewReason, Resolution: r.Resolution, OrderCode: r.OrderCode,
		OrderCancelled: r.OrderStatus == order.StatusCancelled, ProviderTxnID: r.ProviderTxnID, Content: logging.Text(r.Content),
		PayerAccount: logging.Text(r.PayerAccount), PayerName: logging.Text(r.PayerName), Version: r.Version,
		RefundRemaining: r.RefundRemaining,
	}
	if r.OrderID.Valid {
		it.OrderID = new(uuid.UUID(r.OrderID.Bytes))
	}
	if r.ResolvedBy.Valid {
		it.ResolvedBy = new(uuid.UUID(r.ResolvedBy.Bytes))
	}
	if it.Waiting {
		it.ExpiresAt = new(r.ExpiresAt.UTC())
	}
	return it
}

// ExportLimit là số dòng nhiều nhất của một tệp xuất.
const ExportLimit = 10000

// ListBankTxns đọc dòng của tab (TxnTabAll…) theo bộ lọc f, mới nhất trước, limit dòng sau before (nil: từ đầu); next có khi
// còn trang sau. Đơn ngoài phạm vi xem của người gọi thì không có dòng. Tab lạ → ErrInvalidInput.
func (*Service) ListBankTxns(ctx context.Context, tx pgx.Tx, tab string, f BankTxnFilter, before *BankTxnCursor, limit int) (
	items []BankTxnItem, next *BankTxnCursor, err error,
) {
	limit = min(max(limit, 1), maxListLimit)
	items, err = listTxnRows(ctx, tx, tab, f, before, limit+1)
	if err != nil {
		return nil, nil, err
	}
	if len(items) > limit {
		items = items[:limit]
		next = &BankTxnCursor{At: items[limit-1].At, ID: items[limit-1].ID}
	}
	return items, next, markRefunded(ctx, store.New(tx), items)
}

// refundedTxns là các giao dịch của đơn orderID (đang không hủy) mà tiền đã hoàn hết cho khách trước khi đơn mở lại
// (store.RefundedTxnsOfOrder).
func refundedTxns(ctx context.Context, q *store.Queries, orderID uuid.UUID) ([]uuid.UUID, error) {
	ids, err := q.RefundedTxnsOfOrder(ctx, orderID)
	if err != nil {
		return nil, fmt.Errorf("đọc giao dịch đã hoàn của đơn mở lại: %w", err)
	}
	return ids, nil
}

// markRefunded điền RefundedBeforeReopen cho các dòng "đơn đã hủy" còn ở Cần xử lý mà đơn đã được mở lại (ca hiếm: mỗi đơn
// như vậy một câu đọc).
func markRefunded(ctx context.Context, q *store.Queries, items []BankTxnItem) error {
	seen := map[uuid.UUID][]uuid.UUID{}
	for i, it := range items {
		if it.State != TxnReview || it.ReviewReason != ReviewOrderCancelled || it.OrderCancelled || it.OrderID == nil {
			continue
		}
		ids, ok := seen[*it.OrderID]
		if !ok {
			var err error
			if ids, err = refundedTxns(ctx, q, *it.OrderID); err != nil {
				return err
			}
			seen[*it.OrderID] = ids
		}
		items[i].RefundedBeforeReopen = slices.Contains(ids, it.ID)
	}
	return nil
}

// ExportBankTxns đọc tối đa ExportLimit dòng mới nhất của tab theo bộ lọc f, cho tệp xuất.
func (*Service) ExportBankTxns(ctx context.Context, tx pgx.Tx, tab string, f BankTxnFilter) ([]BankTxnItem, error) {
	return listTxnRows(ctx, tx, tab, f, nil, ExportLimit)
}

func listTxnRows(ctx context.Context, tx pgx.Tx, tab string, f BankTxnFilter, before *BankTxnCursor, limit int) ([]BankTxnItem, error) {
	if tab != TxnTabAll && tab != TxnTabWaiting && tab != TxnTabPaid && tab != TxnTabReview {
		return nil, fmt.Errorf("%w: tab giao dịch %q", ErrInvalidInput, tab)
	}
	p := store.ListBankTxnRowsParams{
		Tab: tab, FromAt: nullTime(f.From), ToAt: nullTime(f.To), AmountFrom: nullInt(f.AmountFrom), AmountTo: nullInt(f.AmountTo),
		Q: f.Q, OrderCode: f.OrderCode, Account: string(f.Account), Lim: int32(limit), //nolint:gosec // limit ≤ ExportLimit + 1
	}
	if before != nil {
		p.BeforeAt, p.BeforeID = nullTime(&before.At), db.NullUUID(&before.ID)
	}
	rows, err := store.New(tx).ListBankTxnRows(ctx, p)
	if err != nil {
		return nil, fmt.Errorf("đọc giao dịch ngân hàng: %w", err)
	}
	items := make([]BankTxnItem, 0, len(rows))
	for _, r := range rows {
		items = append(items, bankTxnItem(r))
	}
	return items, nil
}

// GetBankTxnItem đọc một dòng (giao dịch hay lượt đang chờ) theo mã; không có, của shop khác, đơn ngoài phạm vi xem →
// ErrBankTxnNotFound.
func (*Service) GetBankTxnItem(ctx context.Context, tx pgx.Tx, id uuid.UUID) (BankTxnItem, error) {
	rows, err := store.New(tx).ListBankTxnRows(ctx, store.ListBankTxnRowsParams{Tab: TxnTabAll, OnlyID: db.NullUUID(&id), Lim: 1})
	if err != nil {
		return BankTxnItem{}, fmt.Errorf("đọc giao dịch ngân hàng: %w", err)
	}
	if len(rows) == 0 {
		return BankTxnItem{}, ErrBankTxnNotFound
	}
	items := []BankTxnItem{bankTxnItem(rows[0])}
	if err := markRefunded(ctx, store.New(tx), items); err != nil {
		return BankTxnItem{}, err
	}
	return items[0], nil
}

// CountBankTxns đếm dòng của bốn tab theo bộ lọc f.
func (*Service) CountBankTxns(ctx context.Context, tx pgx.Tx, f BankTxnFilter) (BankTxnCounts, error) {
	r, err := store.New(tx).CountBankTxnRows(ctx, store.CountBankTxnRowsParams{
		FromAt: nullTime(f.From), ToAt: nullTime(f.To), AmountFrom: nullInt(f.AmountFrom), AmountTo: nullInt(f.AmountTo),
		Q: f.Q, OrderCode: f.OrderCode, Account: string(f.Account),
	})
	if err != nil {
		return BankTxnCounts{}, fmt.Errorf("đếm giao dịch ngân hàng: %w", err)
	}
	return BankTxnCounts{All: r.Total, Waiting: r.Waiting, Paid: r.Paid, Review: r.Review}, nil
}

// ConnectionStatus là tình trạng nối với nhà cung cấp báo có, cho băng đầu màn Xác nhận thanh toán. Không có số tài khoản,
// khóa hay tên nhà cung cấp: ai mở được màn cũng đọc được.
type ConnectionStatus struct {
	Connected         bool
	Since             *time.Time // mất kết nối từ lần kiểm lỗi đầu tiên của đợt này
	Cause             string     // Cause*; rỗng khi đang nối
	LastTransactionAt *time.Time // lúc ghi giao dịch gần nhất
}

// Nguyên nhân mất kết nối cho băng đầu màn (ConnectionStatus.Cause), suy từ mã kết quả lần kiểm gần nhất.
const (
	CauseUnavailable    = "unavailable"     // CRM không hỏi được nhà cung cấp
	CauseCredentials    = "credentials"     // nhà cung cấp không nhận khóa API
	CauseAccountMissing = "account_missing" // nhà cung cấp không có tài khoản nhận
	CauseBankInactive   = "bank_inactive"   // tài khoản ngân hàng mất kết nối bên nhà cung cấp
)

// lostCause đổi mã kết quả kiểm (<nhà cung cấp>_<hậu tố>) sang nguyên nhân; mã lạ coi như chưa hỏi được.
func lostCause(code string) string {
	for _, c := range []string{CauseCredentials, CauseAccountMissing, CauseBankInactive} {
		if strings.HasSuffix(code, "_"+c) {
			return c
		}
	}
	return CauseUnavailable
}

// PaymentConnection đọc tình trạng nối: mất kết nối khi một tài khoản đang dùng có lost_since (lịch cash.check_providers và
// nút Kiểm tra kết nối ghi, xem provider_health.go). Shop chưa có tài khoản, hay tài khoản chưa kiểm lần nào, thì không báo mất.
func (*Service) PaymentConnection(ctx context.Context, tx pgx.Tx) (ConnectionStatus, error) {
	r, err := store.New(tx).PaymentConnection(ctx)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return ConnectionStatus{}, fmt.Errorf("đọc tình trạng nối nhà cung cấp thanh toán: %w", err)
	}
	out := ConnectionStatus{Connected: r.Since.Unix() <= 0}
	if !out.Connected {
		out.Since, out.Cause = new(r.Since.UTC()), lostCause(r.Result)
	}
	if r.LastTxnAt.Unix() > 0 {
		out.LastTransactionAt = new(r.LastTxnAt.UTC())
	}
	return out, nil
}
