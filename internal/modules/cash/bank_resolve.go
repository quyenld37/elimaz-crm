package cash

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/realtime"
)

// Xử lý tay giao dịch ở tab Cần xử lý (plan thanh-toan-truc-tuyen-may-chu, TT-7). Mọi lệnh theo một thứ tự khóa: khóa tư vấn
// theo (tài khoản, số tiền) như Ingest, rồi đơn (ADR-46 nhóm 7), lượt, cuối cùng mới tới dòng giao dịch; dưới khóa kiểm lại
// version, tình trạng, đơn và phiếu thu của dòng. Dòng bị giữ vì nghi trùng có thể vừa được Ingest tự ghi tiền: nhờ khóa tư vấn
// hai đường đi lần lượt, nhờ kiểm lại mà không ghi tiền hai lần. Ghi chú của nhân viên có thể chứa tên, số tài khoản khách:
// chỉ nằm ở resolve_note, không vào log, audit.

// Cách đóng một giao dịch (CHECK resolution, migration 0908, 0911, 0912, 0921).
const (
	ResolutionAttached        = "attached"
	ResolutionOrderRestored   = "order_restored"
	ResolutionRefundOpened    = "refund_opened"
	ResolutionRefundedByHand  = "refunded_manually"
	ResolutionNotOrderMoney   = "not_order_money"
	ResolutionWaitingMore     = "waiting_more"
	ResolutionToCOD           = "to_cod"
	ResolutionRefunded        = "refunded"        // khoản hoàn của đơn đã được ghi trả từ trước
	ResolutionDuplicate       = "duplicate"       // dòng nghi trùng đúng là khoản trùng
	ResolutionAcknowledged    = "acknowledged"    // trả theo mã cũ, nhân viên đã xem
	ResolutionPaidLater       = "paid_later"      // chuyển thiếu, sau đó đơn đủ tiền: hệ thống tự đóng (migration 0912)
	ResolutionExcessRefunded  = "excess_refunded" // chuyển thừa, phần thừa đã hoàn khách đủ; đơn vẫn giữ tiền của nó (migration 0921)
	ResolutionExcessNotDue    = "excess_not_due"  // chuyển thừa, phần thừa được miễn hay không còn phải hoàn (migration 0921)
	resolveNoteMin            = 5
	resolveNoteMax            = 300
	noteRefundedBefore        = "đã hoàn trước đó"
	resolutionsNeedingNoteMsg = "ghi chú xử lý giao dịch từ 5 đến 300 ký tự"
)

// Lỗi của lệnh xử lý giao dịch.
var (
	// ErrBankTxnNotFound: giao dịch không có hay của shop khác.
	ErrBankTxnNotFound = errors.New("cash: không có giao dịch ngân hàng")
	// ErrBankTxnChanged: giao dịch đã đổi từ lúc người bấm đọc (người khác xử lý, hay hệ thống vừa tự ghi tiền).
	ErrBankTxnChanged = errors.New("cash: giao dịch ngân hàng vừa đổi")
	// ErrBankTxnState: giao dịch không ở Cần xử lý, hay lý do của nó không làm được việc này.
	ErrBankTxnState = errors.New("cash: giao dịch không làm được việc này")
	// ErrOrderAlreadyPaid: đơn đã trả đủ, không gắn thêm giao dịch; dòng chuyển thiếu của nó không chờ thêm, không chuyển sang
	// thu hộ, không hoàn (dòng như vậy tự đóng, closeUnderpaid).
	ErrOrderAlreadyPaid = errors.New("cash: đơn đã trả đủ")
	// ErrRefundNotOpen: đơn của giao dịch chưa có khoản phải hoàn đang mở (bộ tính chạy sau vài giây: thử lại được).
	ErrRefundNotOpen = errors.New("cash: đơn chưa có khoản phải hoàn đang mở")
)

// BankTxnRef là giao dịch và version người bấm đã đọc.
type BankTxnRef struct {
	ID      uuid.UUID
	Version int64
}

// peekTxn đọc giao dịch id không khóa cho một lệnh xử lý tay; không có, hay dòng dẫn tới một đơn ngoài giới hạn xem đơn của
// người gọi (đơn của dòng, hoặc đơn của lượt mang mã chuyển khoản của dòng; PQ-5) → ErrBankTxnNotFound, như không có.
func peekTxn(ctx context.Context, q *store.Queries, id uuid.UUID) (store.CashBankTransaction, error) {
	r, err := q.GetBankTransaction(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return r, ErrBankTxnNotFound
	}
	if err != nil {
		return r, fmt.Errorf("đọc giao dịch ngân hàng: %w", err)
	}
	visible, err := q.BankTxnVisibleToCaller(ctx, id)
	if err != nil {
		return r, fmt.Errorf("xét giới hạn xem đơn của giao dịch: %w", err)
	}
	if !visible {
		return r, ErrBankTxnNotFound
	}
	return r, nil
}

// lockReviewTxn khóa giao dịch seen (bản vừa đọc không khóa) cho một lệnh xử lý tay: khóa tư vấn, đơn orderID (uuid.Nil: đơn
// của giao dịch; giao dịch chưa có đơn thì không khóa đơn nào), rồi dòng giao dịch. Trả dòng dưới khóa và ảnh chụp đơn (nil:
// không có đơn). Dòng khác version, đổi đơn hay phiếu thu từ lúc đọc → ErrBankTxnChanged; không ở Cần xử lý hay lý do không
// thuộc reasons → ErrBankTxnState; đơn không có → ErrOrderNotFound.
func lockReviewTxn(ctx context.Context, tx pgx.Tx, q *store.Queries, seen store.CashBankTransaction, version int64, orderID uuid.UUID,
	reasons ...string,
) (store.CashBankTransaction, *order.Snapshot, error) {
	if err := q.LockBankTxnMatch(ctx, store.LockBankTxnMatchParams{AccountID: seen.AccountID, Amount: seen.Amount}); err != nil {
		return seen, nil, fmt.Errorf("khóa ghép giao dịch ngân hàng: %w", err)
	}
	if orderID == uuid.Nil && seen.OrderID.Valid {
		orderID = seen.OrderID.Bytes
	}
	var snap *order.Snapshot
	if orderID != uuid.Nil {
		sn, err := lockPaymentOrder(ctx, tx, orderID)
		if err != nil {
			return seen, nil, err
		}
		snap = &sn
	}
	cur, err := q.LockBankTransaction(ctx, seen.ID)
	if err != nil {
		return seen, nil, fmt.Errorf("khóa giao dịch ngân hàng: %w", err)
	}
	switch {
	case cur.Version != version || cur.OrderID != seen.OrderID || cur.PaymentID != seen.PaymentID:
		return cur, nil, ErrBankTxnChanged
	case cur.State != TxnReview || !slices.Contains(reasons, cur.ReviewReason.String):
		return cur, nil, fmt.Errorf("%w: %s/%s", ErrBankTxnState, cur.State, cur.ReviewReason.String)
	}
	return cur, snap, nil
}

// closeTxn đóng giao dịch id đang khóa với cách đóng resolution, người đóng a, rồi báo màn hình.
func (s *Service) closeTxn(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID, id uuid.UUID, resolution, note string, a Actor,
	now time.Time,
) (BankTxnView, error) {
	r, err := q.ResolveBankTransaction(ctx, store.ResolveBankTransactionParams{
		Resolution: pgtype.Text{String: resolution, Valid: true}, ResolvedBy: a.ID, Now: now, Note: note, ID: id,
	})
	if err != nil {
		return BankTxnView{}, fmt.Errorf("đóng giao dịch ngân hàng: %w", err)
	}
	return bankTxnView(r), s.signalTxn(ctx, tx, tenantID, id)
}

func (s *Service) signalTxn(ctx context.Context, tx pgx.Tx, tenantID, id uuid.UUID) error {
	return s.publishEntity(ctx, tx, realtime.Signal{TenantID: tenantID, Topic: SignalBankTxnChanged, Requires: permPaymentRecord}, entityBankTxn, id)
}

// reviewTxn mở một lệnh xử lý tay trên giao dịch ref: đọc (peekTxn, gồm giới hạn xem đơn) rồi khóa (lockReviewTxn) với đơn
// orderID (uuid.Nil: đơn của giao dịch) và các lý do được nhận. Trả câu truy vấn của tx, giờ của lệnh, dòng dưới khóa, ảnh đơn.
func (s *Service) reviewTxn(ctx context.Context, tx pgx.Tx, ref BankTxnRef, orderID uuid.UUID, reasons ...string) (
	q *store.Queries, now time.Time, cur store.CashBankTransaction, snap *order.Snapshot, err error,
) {
	q, now = store.New(tx), s.d.Now().UTC()
	seen, err := peekTxn(ctx, q, ref.ID)
	if err != nil {
		return q, now, seen, nil, err
	}
	cur, snap, err = lockReviewTxn(ctx, tx, q, seen, ref.Version, orderID, reasons...)
	return q, now, cur, snap, err
}

// incomingOf dựng lại giao dịch báo có từ dòng r đã ghi, để đi lại bảng Decide.
func incomingOf(r store.CashBankTransaction) Incoming {
	return Incoming{
		ProviderTxnID: r.ProviderTxnID, Amount: r.Amount, OccurredAt: r.OccurredAt.UTC(), Content: logging.Text(r.Content),
		BankRef: r.BankRef,
	}
}

// placeTxn ghi kết quả gắn tay giao dịch cur vào đơn orderID (phiếu thu payment, lượt attemptID hay uuid.Nil) theo v: khớp
// thì đóng với ResolutionAttached và tên người làm, còn lệch thì ở lại Cần xử lý với lý do mới.
func (s *Service) placeTxn(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID uuid.UUID, cur store.CashBankTransaction,
	orderID, attemptID, payment uuid.UUID, v Verdict, a Actor, now time.Time,
) (BankTxnView, error) {
	set := store.SetBankTransactionOrderParams{
		OrderID: orderID, PaymentID: payment, AttemptID: pgtype.UUID{Bytes: attemptID, Valid: attemptID != uuid.Nil},
		State: TxnReview, ReviewReason: pgtype.Text{String: v.Reason, Valid: true}, ID: cur.ID,
	}
	if v.State == TxnMatched {
		set.State, set.ReviewReason = TxnResolved, cur.ReviewReason
		set.Resolution = pgtype.Text{String: ResolutionAttached, Valid: true}
		set.ResolvedBy = pgtype.UUID{Bytes: a.ID, Valid: true}
		set.ResolvedAt = pgtype.Timestamptz{Time: now, Valid: true}
	}
	r, err := q.SetBankTransactionOrder(ctx, set)
	if err != nil {
		return BankTxnView{}, fmt.Errorf("ghi đơn của giao dịch ngân hàng: %w", err)
	}
	return bankTxnView(r), s.signalTxn(ctx, tx, tenantID, cur.ID)
}

// AttachBankTxn gắn giao dịch không khớp ref vào đơn orderID trong tx (WriteTx của tenantID), người làm a: ghi phiếu thu của
// hệ thống rồi đi lại bảng Decide với đơn đó (đủ → đóng; thiếu, thừa, đơn đã hủy, đã gửi hãng → ở lại Cần xử lý với lý do
// mới, tiền vẫn ghi như lúc tự khớp). Lỗi: ErrBankTxnNotFound, ErrBankTxnChanged, ErrBankTxnState (không phải dòng không
// khớp), ErrOrderNotFound (không có, hay ngoài giới hạn xem đơn của người gọi), ErrPaymentNotAllowed (đơn trả hàng), ErrOrderAlreadyPaid.
func (s *Service) AttachBankTxn(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, ref BankTxnRef, orderID uuid.UUID, a Actor) (BankTxnView, error) {
	if visible, err := store.New(tx).OrderVisibleToCaller(ctx, orderID); err != nil {
		return BankTxnView{}, fmt.Errorf("xét giới hạn xem đơn: %w", err)
	} else if !visible {
		return BankTxnView{}, ErrOrderNotFound
	}
	q, now, cur, snap, err := s.reviewTxn(ctx, tx, ref, orderID, ReviewUnmatched)
	if err != nil {
		return BankTxnView{}, err
	}
	if snap.OrderType == order.OrderTypeCustomerReturn {
		return BankTxnView{}, fmt.Errorf("%w: đơn trả hàng", ErrPaymentNotAllowed)
	}
	sums, err := q.OrderTotals(ctx, orderID)
	if err != nil {
		return BankTxnView{}, fmt.Errorf("đọc tổng phiếu của đơn: %w", err)
	}
	if sums.Paid >= snap.GrandTotal {
		return BankTxnView{}, ErrOrderAlreadyPaid
	}
	payment, v, err := s.receive(ctx, tx, q, tenantID, orderID, uuid.Nil, incomingOf(cur), cur.Provider+":"+cur.ProviderTxnID, now)
	if err != nil {
		return BankTxnView{}, err
	}
	return s.placeTxn(ctx, tx, q, tenantID, cur, orderID, uuid.Nil, payment, v, a, now)
}

// RecordHeldBankTxn ghi tiền của dòng bị giữ vì nghi trùng ref vào đơn (nhân viên đã đối chiếu sao kê: đây là khoản riêng),
// theo đúng bảng Decide như lúc tiền vừa về. Mã chuyển khoản không tra ra lượt nào → dòng thành "không khớp đơn nào", không
// ghi tiền. Dòng vừa được Ingest tự ghi tiền (đường kia báo đúng nó) → ErrBankTxnChanged, không ghi lần hai. Lỗi khác:
// ErrBankTxnNotFound, ErrBankTxnState.
func (s *Service) RecordHeldBankTxn(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, ref BankTxnRef, a Actor) (BankTxnView, error) {
	q, now := store.New(tx), s.d.Now().UTC()
	seen, err := peekTxn(ctx, q, ref.ID)
	if err != nil {
		return BankTxnView{}, err
	}
	var orderID, attemptID uuid.UUID
	if seen.TransferCode.Valid {
		at, err := q.AttemptByTransferCode(ctx, seen.TransferCode.String)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return BankTxnView{}, fmt.Errorf("tìm lượt thanh toán theo mã: %w", err)
		}
		if err == nil {
			orderID, attemptID = at.OrderID, at.ID
		}
	}
	cur, _, err := lockReviewTxn(ctx, tx, q, seen, ref.Version, orderID, ReviewPossibleDuplicate)
	if err != nil {
		return BankTxnView{}, err
	}
	if cur.PaymentID.Valid { // CHECK của bảng đã chặn; giữ để không bao giờ ghi lần hai
		return BankTxnView{}, ErrBankTxnChanged
	}
	if orderID == uuid.Nil {
		r, err := q.SetBankTransactionVerdict(ctx, store.SetBankTransactionVerdictParams{
			ID: cur.ID, TransferCode: cur.TransferCode, State: TxnReview, ReviewReason: pgtype.Text{String: ReviewUnmatched, Valid: true}, Bump: true,
		})
		if err != nil {
			return BankTxnView{}, fmt.Errorf("ghi kết quả của giao dịch ngân hàng: %w", err)
		}
		return bankTxnView(r), s.signalTxn(ctx, tx, tenantID, cur.ID)
	}
	payment, v, err := s.receive(ctx, tx, q, tenantID, orderID, attemptID, incomingOf(cur), cur.Provider+":"+cur.ProviderTxnID, now)
	if err != nil {
		return BankTxnView{}, err
	}
	return s.placeTxn(ctx, tx, q, tenantID, cur, orderID, attemptID, payment, v, a, now)
}

// resolveRule là lý do Cần xử lý mà một cách đóng nhận, và có bắt buộc ghi chú không.
type resolveRule struct {
	reasons []string
	note    bool
}

func resolveRules() map[string]resolveRule {
	return map[string]resolveRule{
		ResolutionRefundOpened:   {reasons: []string{ReviewOrderCancelled, ReviewOrderShipped, ReviewOverpaid, ReviewUnderpaid}},
		ResolutionRefundedByHand: {reasons: []string{ReviewUnmatched}, note: true},
		ResolutionNotOrderMoney:  {reasons: []string{ReviewUnmatched}, note: true},
		ResolutionWaitingMore:    {reasons: []string{ReviewUnderpaid}},
		ResolutionDuplicate:      {reasons: []string{ReviewPossibleDuplicate}},
		ResolutionAcknowledged:   {reasons: []string{ReviewOldCode, ReviewOrderCancelled}},
	}
}

// ResolveBankTxn đóng giao dịch ref đang ở Cần xử lý với cách đóng resolution, người làm a, không ghi thêm tiền:
//   - refund_opened (đơn đã hủy, đã gửi hãng, chuyển thừa, chuyển thiếu): đơn phải có khoản phải hoàn đang mở; không có mà
//     khoản hoàn đã được ghi trả sau lúc giao dịch tới thì chỉ đóng giao dịch với ResolutionRefunded (chủ shop 30/12/2026;
//     chuyển thừa của đơn chưa hủy: ResolutionExcessRefunded);
//     không có gì → ErrRefundNotOpen.
//   - refunded_manually, not_order_money (chỉ dòng không khớp): bắt buộc ghi chú 5 đến 300 ký tự → ErrReasonRequired.
//   - waiting_more (chỉ chuyển thiếu, đơn chưa hủy); duplicate (chỉ dòng nghi trùng: không ghi tiền); acknowledged (dòng trả
//     theo mã cũ; hay dòng "đơn đã hủy" mà đơn đã được mở lại ở chỗ khác: tiền đã nằm trong đơn, không còn gì để khôi phục
//     hay hoàn, không cho đóng kiểu này khi đơn còn hủy). Dòng "đơn đã hủy" mà tiền đã hoàn hết cho khách trước khi đơn mở
//     lại (store.RefundedTxnsOfOrder): tiền không nằm trong đơn, giao dịch đóng với ResolutionRefunded.
//
// Dòng chuyển thiếu mà đơn (chưa hủy) đã đủ tiền → ErrOrderAlreadyPaid: không chờ thêm, không hoàn (dòng cũ, hay chạy đua
// với lần tự đóng). Lỗi khác: ErrInvalidInput (cách đóng lạ), ErrBankTxnNotFound, ErrBankTxnChanged, ErrBankTxnState.
func (s *Service) ResolveBankTxn(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, ref BankTxnRef, resolution, note string, a Actor) (BankTxnView, error) {
	rule, ok := resolveRules()[resolution]
	if !ok {
		return BankTxnView{}, fmt.Errorf("%w: cách đóng giao dịch %q", ErrInvalidInput, resolution)
	}
	note = strings.TrimSpace(note)
	if n := utf8.RuneCountInString(note); rule.note && (n < resolveNoteMin || n > resolveNoteMax) {
		return BankTxnView{}, fmt.Errorf("%w: %s", ErrReasonRequired, resolutionsNeedingNoteMsg)
	}
	if !rule.note {
		note = ""
	}
	q, now, cur, snap, err := s.reviewTxn(ctx, tx, ref, uuid.Nil, rule.reasons...)
	if err != nil {
		return BankTxnView{}, err
	}
	if cur.ReviewReason.String == ReviewUnderpaid && orderPaid(snap) {
		return BankTxnView{}, ErrOrderAlreadyPaid
	}
	if resolution, note, err = resolveCheck(ctx, q, cur, snap, resolution, note); err != nil {
		return BankTxnView{}, err
	}
	return s.closeTxn(ctx, tx, q, tenantID, cur.ID, resolution, note, a, now)
}

// resolveCheck xét điều kiện riêng của từng cách đóng trên dòng cur đã khóa và ảnh đơn snap (nil: dòng chưa có đơn). Trả cách
// đóng và ghi chú sẽ ghi: refund_opened mà khoản hoàn đã trả từ trước, hay acknowledged trên dòng "đơn đã hủy" mà tiền đã
// hoàn hết trước khi đơn mở lại, đổi thành ResolutionRefunded.
func resolveCheck(ctx context.Context, q *store.Queries, cur store.CashBankTransaction, snap *order.Snapshot, resolution, note string) (string, string, error) {
	switch resolution {
	case ResolutionAcknowledged:
		if cur.ReviewReason.String != ReviewOrderCancelled {
			break
		}
		if snap == nil || snap.Status == order.StatusCancelled {
			return resolution, note, fmt.Errorf("%w: đơn còn hủy, khôi phục đơn hoặc hoàn tiền", ErrBankTxnState)
		}
		refunded, err := refundedTxns(ctx, q, snap.ID)
		if err != nil {
			return resolution, note, err
		}
		if slices.Contains(refunded, cur.ID) { // tiền đã trả lại khách trước khi đơn mở lại: không nằm trong đơn, dòng không vào Đã thanh toán
			resolution, note = ResolutionRefunded, noteRefundedBefore
		}
	case ResolutionWaitingMore:
		if snap == nil || snap.Status == order.StatusCancelled {
			return resolution, note, fmt.Errorf("%w: đơn đã hủy, không còn chờ chuyển thêm", ErrBankTxnState)
		}
	case ResolutionRefundOpened:
		if snap == nil {
			return resolution, note, fmt.Errorf("%w: giao dịch chưa có đơn", ErrBankTxnState)
		}
		return refundOpenedCheck(ctx, q, cur, snap, note)
	}
	return resolution, note, nil
}

// refundOpenedCheck là resolveCheck của refund_opened trên đơn snap: khoản hoàn đang mở → giữ refund_opened; đã trả từ sau lúc
// giao dịch tới → đã hoàn trước đó; không có gì → ErrRefundNotOpen.
func refundOpenedCheck(ctx context.Context, q *store.Queries, cur store.CashBankTransaction, snap *order.Snapshot, note string) (string, string, error) {
	st, err := q.OrderRefundState(ctx, store.OrderRefundStateParams{Since: cur.CreatedAt, OrderID: snap.ID})
	switch {
	case err != nil:
		return ResolutionRefundOpened, note, fmt.Errorf("đọc khoản phải hoàn của đơn: %w", err)
	case st.HasOpen:
		return ResolutionRefundOpened, note, nil
	case !st.PaidSince:
		return ResolutionRefundOpened, note, ErrRefundNotOpen
	case cur.ReviewReason.String == ReviewOverpaid && snap.Status != order.StatusCancelled:
		return ResolutionExcessRefunded, noteRefundedBefore, nil // chỉ phần thừa được hoàn, đơn vẫn giữ tiền của nó
	}
	return ResolutionRefunded, noteRefundedBefore, nil
}

// ConvertBankTxnToCOD đóng giao dịch chuyển thiếu ref bằng cách thu phần còn lại khi giao: lượt đang chờ của đơn bị hủy (mã QR
// thôi nhận tiền), đơn hết chờ chuyển khoản, thu hộ là phần còn phải thu (đã tính lúc tiền về). Lỗi: ErrBankTxnNotFound,
// ErrBankTxnChanged, ErrBankTxnState (không phải chuyển thiếu, đơn đã hủy), ErrOrderAlreadyPaid (đơn đã đủ tiền),
// ErrCODLockedByShipment.
func (s *Service) ConvertBankTxnToCOD(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, ref BankTxnRef, a Actor) (BankTxnView, error) {
	q, now, cur, snap, err := s.reviewTxn(ctx, tx, ref, uuid.Nil, ReviewUnderpaid)
	switch {
	case err != nil:
		return BankTxnView{}, err
	case snap == nil || snap.Status == order.StatusCancelled:
		return BankTxnView{}, fmt.Errorf("%w: đơn đã hủy", ErrBankTxnState)
	case orderPaid(snap):
		return BankTxnView{}, ErrOrderAlreadyPaid
	case snap.CurrentShipmentID != nil:
		return BankTxnView{}, ErrCODLockedByShipment
	}
	pending, found, err := lockPending(ctx, q, snap.ID)
	if err != nil {
		return BankTxnView{}, err
	}
	if found {
		if err := closeAttempts(ctx, q, AttemptCancelled, now, pending.ID); err != nil {
			return BankTxnView{}, err
		}
	}
	if snap.Status == order.StatusNew && snap.PendingReason == order.PendingAwaitingPayment {
		// ClearPending tự báo màn hình.
		if _, err := s.orderWriter().ClearPending(ctx, tx, snap.SellerID, snap.ID, snap.Version, orderActor(tenantID, a), now); err != nil {
			return BankTxnView{}, fmt.Errorf("gỡ chờ chuyển khoản của đơn: %w", err)
		}
	} else if err := s.signalOrder(ctx, tx, tenantID, snap.ID); err != nil {
		return BankTxnView{}, err
	}
	return s.closeTxn(ctx, tx, q, tenantID, cur.ID, ResolutionToCOD, "", a, now)
}

// RestoreOrderFromBankTxn khôi phục đơn đã hủy của giao dịch ref (tiền về sau khi đơn hủy, hay chuyển thiếu rồi đơn quá hạn)
// bằng ReopenOrder: đơn về Đã xác nhận, giữ lại hàng, khoản phải hoàn do hủy được khép, tiền đã nhận gắn vào đơn, phần còn
// thiếu thành thu hộ. Mã giảm giá của đơn giữ nguyên, không kiểm lại, không trừ thêm lượt (chủ shop 30/12/2026). Trả giao dịch
// đã đóng và đơn sau khôi phục. Lỗi: ErrBankTxnNotFound, ErrBankTxnChanged, ErrBankTxnState (lý do khác, đơn không còn ở đã
// hủy), và lỗi của order.Writer.Reopen (*order.OutOfStockError kể đủ món thiếu, order.ErrAddressIncomplete…).
func (s *Service) RestoreOrderFromBankTxn(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, ref BankTxnRef, a Actor) (BankTxnView, order.Order, error) {
	q, now, cur, snap, err := s.reviewTxn(ctx, tx, ref, uuid.Nil, ReviewOrderCancelled, ReviewUnderpaid)
	switch {
	case err != nil:
		return BankTxnView{}, order.Order{}, err
	case snap == nil || snap.Status != order.StatusCancelled:
		return BankTxnView{}, order.Order{}, fmt.Errorf("%w: đơn không ở đã hủy", ErrBankTxnState)
	}
	// Đóng dòng trước khi mở lại đơn: đơn mở lại mà đủ tiền thì ReopenOrder tự đóng mọi dòng chuyển thiếu còn mở của nó, kể cả
	// dòng này. Mở lại hỏng thì bên gọi lùi cả transaction.
	v, err := s.closeTxn(ctx, tx, q, tenantID, cur.ID, ResolutionOrderRestored, "", a, now)
	if err != nil {
		return BankTxnView{}, order.Order{}, err
	}
	o, err := s.ReopenOrder(ctx, tx, snap.SellerID, snap.ID, order.ReopenInput{Version: snap.Version, KeepCoupon: true}, orderActor(tenantID, a))
	if err != nil {
		return BankTxnView{}, order.Order{}, err
	}
	return v, o, nil
}
