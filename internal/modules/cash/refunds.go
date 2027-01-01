package cash

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/cash/internal/refunds"
	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
)

// Nghĩa vụ hoàn tiền cho khách (kế hoạch M3, Task M3-30; Q-2, TI09/AT17): consumer RefundsConsumerName mở nghĩa vụ
// khi đơn có tiền đã thu bị hủy hay kho nhận phiếu khách trả; nghĩa vụ chỉ đóng khi đã chi đủ (PayRefund) hoặc người
// có quyền cash.refunds.waive miễn kèm lý do (WaiveRefund). Không mã hóa chính sách mất cọc nào (Q07 còn mở).

// Nguồn và trạng thái của nghĩa vụ (CHECK cash.refund_obligations).
const (
	RefundOrderCancel     = refunds.SourceOrderCancel
	RefundCustomerReturn  = refunds.SourceCustomerReturn
	RefundExchange        = refunds.SourceExchange
	RefundPartialDelivery = refunds.SourcePartialDelivery
	RefundOrderExcess     = refunds.SourceOrderExcess

	RefundOpen   = "open"
	RefundPaid   = "paid"
	RefundWaived = "waived"
)

// RefundsConsumerName là tên consumer mở nghĩa vụ hoàn (việc event.cash_refunds); đổi tên làm mất tiến độ.
const RefundsConsumerName = refunds.ConsumerName

const maxWaiveReasonLen = 1000

// Lỗi của nghĩa vụ hoàn.
var (
	// ErrObligationNotFound: nghĩa vụ không có hay của tenant khác.
	ErrObligationNotFound = errors.New("cash: không có nghĩa vụ hoàn")
	// ErrObligationClosed: nghĩa vụ đã chi đủ hay đã miễn.
	ErrObligationClosed = errors.New("cash: nghĩa vụ hoàn đã đóng")
	// ErrRefundAccountChanged: tài khoản nhận hoàn của khách lúc ghi khác tài khoản người ghi đã xem.
	ErrRefundAccountChanged = errors.New("cash: tài khoản nhận hoàn vừa đổi")
	// ErrRefundExceedsRemaining: số chi vượt số còn phải hoàn.
	ErrRefundExceedsRemaining = errors.New("cash: số chi vượt số còn phải hoàn")
	// ErrReasonRequired: miễn hoàn không có lý do.
	ErrReasonRequired = errors.New("cash: miễn hoàn cần lý do")
)

// RefundObligation là một nghĩa vụ hoàn tiền kèm mã đơn.
type RefundObligation struct {
	ID, OrderID        uuid.UUID
	OrderCode          string
	ReturnID           *uuid.UUID
	Source, Status     string
	Amount, PaidAmount int64
	WaiveReason        string
	CreatedAt          time.Time
	Version            int64
	// CustomerID là khách của đơn (ord.orders_v); nil khi không đọc được đơn.
	CustomerID *uuid.UUID
}

// RefundAccount là ảnh chụp tài khoản khách đã nhận tiền của một phiếu chi hoàn bằng chuyển khoản: mã dòng tài khoản bên
// customer (số đầy đủ nằm ở đó, đã mã hóa), ngân hàng, chủ tài khoản, 4 số cuối. Ghi log chỉ ra mã dòng.
type RefundAccount struct {
	AccountID                        uuid.UUID
	BankBIN, BankName, Holder, Last4 string
}

// LogValue chỉ để lại mã dòng tài khoản.
func (r RefundAccount) LogValue() slog.Value {
	return slog.StringValue("refund_account:" + r.AccountID.String())
}

// String che giá trị để không lọt vào lỗi.
func (r RefundAccount) String() string { return "refund_account:" + r.AccountID.String() }

// lockObligation khóa đơn của nghĩa vụ id (nhóm 7) rồi nghĩa vụ (nhóm 9), trả nghĩa vụ và trạng thái đơn dưới
// khóa. Không có → ErrObligationNotFound.
func lockObligation(ctx context.Context, tx pgx.Tx, id uuid.UUID,
) (ob store.CashRefundObligation, orderStatus string, err error) {
	q := store.New(tx)
	head, err := q.RefundObligationOrder(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ob, "", ErrObligationNotFound
	}
	if err != nil {
		return ob, "", fmt.Errorf("đọc nghĩa vụ hoàn: %w", err)
	}
	snap, err := lockPaymentOrder(ctx, tx, head.OrderID)
	if err != nil {
		return ob, "", err
	}
	// Đơn thay thế khóa sau đơn gốc (id tăng dần) và trước nghĩa vụ, như consumer: đơn thay thế rồi nghĩa vụ.
	replacement, err := replacementOf(ctx, q, store.CashRefundObligation{Source: head.Source, ReturnID: head.ReturnID})
	if err != nil {
		return ob, "", err
	}
	if replacement != uuid.Nil {
		if _, err := lockPaymentOrder(ctx, tx, replacement); err != nil {
			return ob, "", err
		}
	}
	if ob, err = q.LockRefundObligation(ctx, id); err != nil {
		return ob, "", fmt.Errorf("khóa nghĩa vụ hoàn: %w", err)
	}
	return ob, snap.Status, nil
}

// PayRefund ghi một lần chi amount (> 0) cho nghĩa vụ obligationID trong tx (WriteTx của tenantID), người chi a: khóa
// đơn (nhóm 7) rồi nghĩa vụ (nhóm 9); nghĩa vụ không open → ErrObligationClosed; vượt số còn phải hoàn →
// ErrRefundExceedsRemaining (câu UPDATE cũng có điều kiện paid_amount + amount ≤ amount, status open); chi đủ → paid;
// chèn phiếu refund số âm gắn nghĩa vụ. Đơn đã hủy hay giao hỏng đã về kho: tổng phiếu của đơn đẩy về đơn
// (ApplyPaymentTotals, max(tổng, 0)) và khi chi đủ mà tổng về 0 thì đơn refunded (MarkRefunded). Đơn còn chạy: chi phần
// trả thừa (order_excess) thì đẩy tiền còn lại về đơn, chi phiếu khách trả thì tiền của đơn giữ nguyên (Quyết định 1 của
// Task M3-30). Khoản exchange: đẩy lại tiền của đơn thay thế (pushReplacement). Đầu vào sai → ErrInvalidInput; không có → ErrObligationNotFound. Trả nghĩa vụ sau khi chi.
func (s *Service) PayRefund(ctx context.Context, tx pgx.Tx, tenantID, obligationID uuid.UUID, amount int64, reference string,
	a Actor,
) (RefundObligation, error) {
	return s.payRefund(ctx, tx, tenantID, obligationID, amount, reference, nil, a)
}

// PayRefundTo là PayRefund cho lần chi bằng chuyển khoản tới tài khoản to của khách: ảnh chụp to ghi vào phiếu chi trong
// cùng câu INSERT, nên khách đổi tài khoản sau đó thì phiếu vẫn giữ tài khoản đã chuyển. Bên gọi đã khóa khách (ADR-46
// nhóm 5) trước khi vào đây. to thiếu trường → ErrInvalidInput.
func (s *Service) PayRefundTo(ctx context.Context, tx pgx.Tx, tenantID, obligationID uuid.UUID, amount int64, reference string,
	to RefundAccount, a Actor,
) (RefundObligation, error) {
	if to.AccountID == uuid.Nil || to.BankBIN == "" || to.BankName == "" || to.Holder == "" || to.Last4 == "" {
		return RefundObligation{}, fmt.Errorf("%w: thiếu tài khoản nhận tiền hoàn", ErrInvalidInput)
	}
	return s.payRefund(ctx, tx, tenantID, obligationID, amount, reference, &to, a)
}

// RefundCustomer trả khách của đơn của nghĩa vụ obligationID (không khóa gì), để bên gọi khóa khách trước khi chi. Không
// có nghĩa vụ (hay của tenant khác) → ErrObligationNotFound.
func (*Service) RefundCustomer(ctx context.Context, tx pgx.Tx, obligationID uuid.UUID) (uuid.UUID, error) {
	id, _, err := refundCustomer(ctx, tx, obligationID)
	return id, err
}

// OpenRefundCustomer như RefundCustomer nhưng chỉ cho nghĩa vụ đang mở: tài khoản nhận hoàn của khách chỉ được lưu, xem
// qua khoản còn phải hoàn. Nghĩa vụ đã chi đủ hay đã miễn → ErrObligationClosed.
func (*Service) OpenRefundCustomer(ctx context.Context, tx pgx.Tx, obligationID uuid.UUID) (uuid.UUID, error) {
	id, status, err := refundCustomer(ctx, tx, obligationID)
	if err == nil && status != RefundOpen {
		return uuid.Nil, ErrObligationClosed
	}
	return id, err
}

func refundCustomer(ctx context.Context, tx pgx.Tx, obligationID uuid.UUID) (customerID uuid.UUID, status string, err error) {
	row, err := store.New(tx).RefundObligationCustomer(ctx, obligationID)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, "", ErrObligationNotFound
	}
	if err != nil {
		return uuid.Nil, "", fmt.Errorf("đọc khách của nghĩa vụ hoàn: %w", err)
	}
	return row.CustomerID, row.Status, nil
}

func (s *Service) payRefund(ctx context.Context, tx pgx.Tx, tenantID, obligationID uuid.UUID, amount int64, reference string,
	to *RefundAccount, a Actor,
) (RefundObligation, error) {
	switch {
	case amount <= 0 || amount > maxMoney:
		return RefundObligation{}, fmt.Errorf("%w: số chi %d", ErrInvalidInput, amount)
	case utf8.RuneCountInString(reference) > maxReferenceLen:
		return RefundObligation{}, fmt.Errorf("%w: mã tham chiếu quá %d ký tự", ErrInvalidInput, maxReferenceLen)
	}
	ob, status, err := lockObligation(ctx, tx, obligationID)
	if err != nil {
		return RefundObligation{}, err
	}
	switch {
	case ob.Status != RefundOpen:
		return RefundObligation{}, fmt.Errorf("%w: %s", ErrObligationClosed, ob.Status)
	case ob.PaidAmount+amount > ob.Amount:
		return RefundObligation{}, fmt.Errorf("%w: còn %d, chi %d", ErrRefundExceedsRemaining, ob.Amount-ob.PaidAmount, amount)
	}
	q, now := store.New(tx), s.d.Now().UTC()
	paid, err := q.PayRefundObligation(ctx, store.PayRefundObligationParams{Pay: amount, Now: now, ID: obligationID})
	if errors.Is(err, pgx.ErrNoRows) {
		return RefundObligation{}, ErrRefundExceedsRemaining
	}
	if err != nil {
		return RefundObligation{}, fmt.Errorf("ghi số đã chi của nghĩa vụ: %w", err)
	}
	pay := store.InsertPaymentParams{
		OrderID: ob.OrderID, Method: MethodRefund, Amount: -amount, Reference: reference, ReceivedAt: now,
		RefundObligationID: pgtype.UUID{Bytes: obligationID, Valid: true}, ActorType: a.Type, ActorID: paymentActorID(a),
	}
	if to != nil {
		pay.RefundAccountID = pgtype.UUID{Bytes: to.AccountID, Valid: true}
		text := func(v string) pgtype.Text { return pgtype.Text{String: v, Valid: true} }
		pay.RefundBankBin, pay.RefundBankName = text(to.BankBIN), text(to.BankName)
		pay.RefundAccountHolder, pay.RefundAccountLast4 = text(to.Holder), text(to.Last4)
	}
	if _, err := q.InsertPayment(ctx, pay); err != nil {
		return RefundObligation{}, fmt.Errorf("ghi phiếu chi hoàn: %w", err)
	}
	closed := status == order.StatusCancelled || status == order.StatusReturned
	switch {
	case ob.Source == RefundOrderCancel || closed:
		err = s.settleClosed(ctx, tx, tenantID, ob.OrderID, paid.Status == RefundPaid, a, now)
	case ob.Source == RefundOrderExcess:
		err = s.pushPaid(ctx, tx, tenantID, ob.OrderID, a, now)
	}
	if err == nil && ob.Source == RefundExchange {
		err = s.pushReplacement(ctx, tx, tenantID, ob, a, now)
	}
	if err == nil {
		err = s.excessChanged(ctx, tx, tenantID, ob)
	}
	if err != nil {
		return RefundObligation{}, err
	}
	return getObligation(ctx, q, obligationID)
}

// excessChanged đóng dòng chuyển thừa của đơn khi khoản ob vừa trả hay miễn là phần thừa, hoặc tiền đơn hủy, và không còn gì phải
// hoàn nữa (closeOverpaid), cùng tx với lần trả hay miễn.
func (s *Service) excessChanged(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, ob store.CashRefundObligation) error {
	if ob.Source != RefundOrderExcess && ob.Source != RefundOrderCancel {
		return nil
	}
	return s.closeOverpaid(ctx, tx, tenantID, ob.OrderID)
}

// PayReturnNow trả tiền amount (> 0) của phiếu khách trả returnID (đơn orderID) ngay trong tx tạo phiếu (trả hàng tại quầy): khóa đơn,
// mở nghĩa vụ customer_return rồi chi đủ bằng PayRefund. Nghĩa vụ có khóa (đơn, nguồn, phiếu), nên consumer nghe
// order.returned sau đó thấy đã có và không mở thêm. Phiếu đã có nghĩa vụ → ErrObligationClosed.
func (s *Service) PayReturnNow(ctx context.Context, tx pgx.Tx, tenantID, orderID, returnID uuid.UUID, amount int64, reference string,
	a Actor,
) error {
	if _, err := lockPaymentOrder(ctx, tx, orderID); err != nil {
		return err
	}
	q, ret := store.New(tx), pgtype.UUID{Bytes: returnID, Valid: true}
	n, err := q.InsertRefundObligation(ctx, store.InsertRefundObligationParams{
		OrderID: orderID, ReturnID: ret, Source: RefundCustomerReturn, Amount: amount,
	})
	if err != nil {
		return fmt.Errorf("mở nghĩa vụ hoàn của phiếu trả: %w", err)
	}
	if n == 0 {
		return fmt.Errorf("%w: phiếu trả %s", ErrObligationClosed, returnID)
	}
	ob, err := q.LockRefundOf(ctx, store.LockRefundOfParams{OrderID: orderID, Source: RefundCustomerReturn, ReturnID: ret})
	if err != nil {
		return fmt.Errorf("khóa nghĩa vụ hoàn của phiếu trả: %w", err)
	}
	_, err = s.PayRefund(ctx, tx, tenantID, ob.ID, amount, reference, a)
	return err
}

// pushPaid đẩy tiền khách còn trả cho đơn orderID (đang thu tiền) về đơn sau khi chi hoàn phần trả thừa. Đơn đã giao mà lần
// đẩy làm COD đổi (đơn thay thế giao một phần, hoàn tiền món cũ chưa dùng) → giữ nguyên tiền của đơn, hãng đã thu xong. Đơn
// đang ở hãng: thu hộ không sửa được nên chỉ cho chi khi tiền còn lại cộng thu hộ vẫn đủ tổng đơn (hoàn phần chuyển khoản về
// sau khi gửi, TT-5; vận đơn bị gỡ thì consumer cash_refunds đẩy số còn lại về đơn); không đủ là khoản hoàn đã cũ (đơn sửa đắt
// lên rồi gửi) → ErrCODLockedByShipment, cả lần chi lùi.
func (s *Service) pushPaid(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID, a Actor, now time.Time) error {
	sums, err := store.New(tx).OrderTotals(ctx, orderID)
	if err != nil {
		return fmt.Errorf("đọc tiền đã trả của đơn: %w", err)
	}
	snap, err := lockPaymentOrder(ctx, tx, orderID)
	if err != nil {
		return err
	}
	err = s.applyTotals(ctx, tx, tenantID, snap, max(sums.Paid, 0), a, now)
	if errors.Is(err, ErrCODLockedByShipment) &&
		(snap.Status == order.StatusDelivered || sums.Paid+snap.CODAmount >= snap.GrandTotal) {
		return nil
	}
	return err
}

// pushReplacement: khoản hoàn exchange ob vừa chi có thể là tiền món trả đã cấn trừ vào đơn thay thế (đơn đó rẻ đi, hủy
// hay giao hỏng) → tổng đã thanh toán của đơn thay thế bớt đúng phần đó, sau này đơn đắt lên lại thì COD tính đủ.
func (s *Service) pushReplacement(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, ob store.CashRefundObligation, a Actor,
	now time.Time,
) error {
	id, err := replacementOf(ctx, store.New(tx), ob)
	if err != nil || id == uuid.Nil {
		return err
	}
	return s.pushPaid(ctx, tx, tenantID, id, a, now)
}

// replacementOf là đơn thay thế của khoản hoàn exchange ob; nguồn khác hay phiếu không có đơn thay thế → uuid.Nil.
func replacementOf(ctx context.Context, q *store.Queries, ob store.CashRefundObligation) (uuid.UUID, error) {
	if ob.Source != RefundExchange || !ob.ReturnID.Valid {
		return uuid.Nil, nil
	}
	r, err := q.ExchangeReturn(ctx, ob.ReturnID.Bytes)
	if err != nil {
		return uuid.Nil, fmt.Errorf("đọc phiếu đổi của khoản hoàn: %w", err)
	}
	return r.ReplacementOrderID.Bytes, nil
}

// settleClosed đẩy tổng phiếu của đơn đã hủy hay hàng đã về kho orderID về đơn; done (nghĩa vụ vừa chi đủ) và tổng ≤ 0 →
// đơn refunded.
func (s *Service) settleClosed(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID, done bool, a Actor,
	now time.Time,
) error {
	sums, err := store.New(tx).OrderTotals(ctx, orderID)
	if err != nil {
		return fmt.Errorf("đọc tổng phiếu của đơn: %w", err)
	}
	total := sums.Net
	snap, err := lockPaymentOrder(ctx, tx, orderID)
	if err != nil {
		return err
	}
	if err := s.applyTotals(ctx, tx, tenantID, snap, max(total, 0), a, now); err != nil {
		return err
	}
	if !done || total > 0 {
		return nil
	}
	if err := s.orderWriter().MarkRefunded(ctx, tx, snap.SellerID, orderID, orderActor(tenantID, a), now); err != nil {
		return fmt.Errorf("ghi đơn đã hoàn tiền: %w", err)
	}
	return nil
}

// WaiveRefund đóng nghĩa vụ obligationID là "không hoàn" (waived) kèm lý do reason (bắt buộc, tối đa 1000 ký tự; bỏ
// khoảng trắng đầu cuối) trong tx (WriteTx của tenantID); quyền cash.refunds.waive kiểm ở API, audit do bên gọi ghi.
// Khóa đơn rồi nghĩa vụ; nghĩa vụ không open → ErrObligationClosed. Tiền của đơn giữ nguyên. Lý do rỗng →
// ErrReasonRequired; dài quá → ErrInvalidInput; không có → ErrObligationNotFound. Miễn phần khách trả thừa thì dòng chuyển thừa
// của đơn tự đóng (excessChanged).
func (s *Service) WaiveRefund(ctx context.Context, tx pgx.Tx, tenantID, obligationID uuid.UUID, reason string, _ Actor,
) (RefundObligation, error) {
	reason = strings.TrimSpace(reason)
	switch {
	case reason == "":
		return RefundObligation{}, ErrReasonRequired
	case utf8.RuneCountInString(reason) > maxWaiveReasonLen:
		return RefundObligation{}, fmt.Errorf("%w: lý do quá %d ký tự", ErrInvalidInput, maxWaiveReasonLen)
	}
	ob, _, err := lockObligation(ctx, tx, obligationID)
	if err != nil {
		return RefundObligation{}, err
	}
	if ob.Status != RefundOpen {
		return RefundObligation{}, fmt.Errorf("%w: %s", ErrObligationClosed, ob.Status)
	}
	q := store.New(tx)
	if _, err := q.WaiveRefundObligation(ctx, store.WaiveRefundObligationParams{
		Reason: reason, Now: s.d.Now().UTC(), ID: obligationID,
	}); err != nil {
		return RefundObligation{}, fmt.Errorf("ghi miễn hoàn: %w", err)
	}
	if err := s.excessChanged(ctx, tx, tenantID, ob); err != nil {
		return RefundObligation{}, err
	}
	return getObligation(ctx, q, obligationID)
}

// RefundFilter là bộ lọc danh sách nghĩa vụ hoàn: Status rỗng là mọi trạng thái; OrderID nil là mọi đơn (Task 524:
// thẻ Nghĩa vụ hoàn trên chi tiết đơn).
type RefundFilter struct {
	Status  string
	OrderID *uuid.UUID
}

// ListRefundObligations đọc nghĩa vụ của đơn của người bán seller (ADR-29) mới nhất trước theo bộ lọc f (trạng thái
// khác open, paid, waived → ErrInvalidInput), limit dòng sau mã before; next là mã của dòng cuối khi còn trang sau.
func (*Service) ListRefundObligations(ctx context.Context, tx pgx.Tx, seller uuid.UUID, f RefundFilter, before *uuid.UUID, limit int) (
	items []RefundObligation, next *uuid.UUID, err error,
) {
	status := f.Status
	st := pgtype.Text{String: status, Valid: status != ""}
	switch status {
	case "", RefundOpen, RefundPaid, RefundWaived:
	default:
		return nil, nil, fmt.Errorf("%w: trạng thái %q", ErrInvalidInput, status)
	}
	limit = min(max(limit, 1), maxListLimit)
	rows, err := store.New(tx).ListRefundObligations(ctx, store.ListRefundObligationsParams{
		SellerID: seller, Status: st, OrderID: db.NullUUID(f.OrderID), Before: db.NullUUID(before), Lim: int32(limit + 1),
	})
	if err != nil {
		return nil, nil, fmt.Errorf("đọc nghĩa vụ hoàn: %w", err)
	}
	items = make([]RefundObligation, 0, min(len(rows), limit))
	for _, r := range rows[:min(len(rows), limit)] {
		items = append(items, obligationView(store.GetRefundObligationRow(r)))
	}
	if len(rows) > limit {
		id := items[limit-1].ID
		next = &id
	}
	return items, next, nil
}

// RefundCounts là số nghĩa vụ hoàn theo trạng thái và tổng còn phải hoàn (số tiền trừ số đã chi, đồng) của nghĩa vụ mở.
type RefundCounts struct {
	Total, Open, Paid, Waived int32
	OpenRemaining             int64
}

// CountRefundObligations đếm nghĩa vụ của đơn của người bán seller (cùng phạm vi ListRefundObligations) cho thẻ lọc và
// tổng còn phải hoàn của màn Nghĩa vụ hoàn (Task 647).
func (*Service) CountRefundObligations(ctx context.Context, tx pgx.Tx, seller uuid.UUID) (RefundCounts, error) {
	r, err := store.New(tx).RefundObligationCounts(ctx, seller)
	if err != nil {
		return RefundCounts{}, fmt.Errorf("đếm nghĩa vụ hoàn: %w", err)
	}
	return RefundCounts{
		Total: r.OpenCount + r.PaidCount + r.WaivedCount, Open: r.OpenCount, Paid: r.PaidCount, Waived: r.WaivedCount,
		OpenRemaining: r.OpenRemaining,
	}, nil
}

func getObligation(ctx context.Context, q *store.Queries, id uuid.UUID) (RefundObligation, error) {
	r, err := q.GetRefundObligation(ctx, id)
	if err != nil {
		return RefundObligation{}, fmt.Errorf("đọc nghĩa vụ hoàn: %w", err)
	}
	return obligationView(r), nil
}

func obligationView(r store.GetRefundObligationRow) RefundObligation {
	v := RefundObligation{
		ID: r.ID, OrderID: r.OrderID, OrderCode: r.OrderCode, Source: r.Source, Status: r.Status, Amount: r.Amount,
		PaidAmount: r.PaidAmount, WaiveReason: r.WaiveReason.String, CreatedAt: r.CreatedAt, Version: r.Version,
	}
	if r.ReturnID.Valid {
		id := uuid.UUID(r.ReturnID.Bytes)
		v.ReturnID = &id
	}
	if r.CustomerID.Valid {
		id := uuid.UUID(r.CustomerID.Bytes)
		v.CustomerID = &id
	}
	return v
}
