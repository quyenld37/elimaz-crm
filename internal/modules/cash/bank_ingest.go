package cash

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/realtime"
)

// MetricTxnIDConflict đếm giao dịch trùng mã của nhà cung cấp mà khác số tiền hay mã tham chiếu ngân hàng (nhãn: nhà cung
// cấp): bản tới sau không được ghi, phải xem tay ở bản nhận webhook.
const MetricTxnIDConflict = "bank_txn_id_conflict"

// twinWindow: hai bản của cùng một khoản tiền (webhook mang mã số, API tra giao dịch mang UUID) cùng mã tham chiếu ngân hàng
// được coi là một khi giờ giao dịch lệch nhau không quá chừng này. Rộng có chủ ý: ghi trùng tiền nguy hiểm hơn nhiều so với
// bỏ một khoản thứ hai cùng tài khoản, cùng số tiền, cùng mã tham chiếu trong một ngày (ngân hàng không cấp lại mã đó).
const twinWindow = 24 * time.Hour

// Ingest ghi giao dịch in của tài khoản accountID trong tx (WriteTx của tenantID) rồi quyết bằng Decide: tìm lượt theo mã
// trong nội dung, khóa đơn (ADR-46 nhóm 7) rồi lượt (nhóm 9), ghi phiếu thu của hệ thống, đẩy tổng tiền về đơn, đóng lượt, gỡ
// chờ chuyển khoản. Giao dịch luôn có dòng, kể cả khi không khớp đơn nào. Gọi lại với cùng mã giao dịch (webhook gửi lại,
// webhook và tự hỏi cùng lúc) → trả dòng cũ, không ghi gì thêm. Cùng một khoản tiền tới theo đường kia với mã khác (webhook
// rồi tự hỏi lại, hay ngược lại) → ghép mã vào dòng cũ, cũng không ghi gì thêm (matchTwin); không ghép chắc được mà còn dòng
// của đường kia giống nó → ghi dòng mới vào Cần xử lý, không ghi tiền (possibleTwin, ReviewPossibleDuplicate); dòng bị giữ
// như vậy được ghi tiền khi đường kia báo đúng nó với một mã riêng. source: TxnWebhook, TxnPoll,
// TxnPull. Mỗi transaction chỉ gọi một lần (ADR-46). Lỗi: ErrInvalidInput (thiếu mã, thiếu giờ, số tiền không dương),
// ErrProviderAccountNotFound.
func (s *Service) Ingest(ctx context.Context, tx pgx.Tx, tenantID, accountID uuid.UUID, in Incoming, source string) (BankTxnView, error) {
	if in.ProviderTxnID == "" || in.OccurredAt.IsZero() || in.Amount <= 0 || in.Amount > maxMoney {
		return BankTxnView{}, fmt.Errorf("%w: giao dịch ngân hàng", ErrInvalidInput)
	}
	q, now := store.New(tx), s.d.Now().UTC()
	acc, err := providerAccountRow(q.GetProviderAccount(ctx, accountID))
	if err != nil {
		return BankTxnView{}, err
	}
	call := ingestCall{tenantID: tenantID, accountID: accountID, provider: acc.Provider, source: source, now: now}
	if known, found, err := s.seenTxn(ctx, tx, q, call, in); err != nil || found {
		return known, err
	}
	unsure, err := possibleTwin(ctx, q, call, in)
	if err != nil {
		return BankTxnView{}, err
	}
	id, err := q.InsertBankTransaction(ctx, store.InsertBankTransactionParams{
		AccountID: accountID, Provider: acc.Provider, ProviderTxnID: in.ProviderTxnID, Amount: in.Amount,
		OccurredAt: in.OccurredAt.UTC(), Content: string(in.Content), PayerAccount: string(in.PayerAccount),
		PayerName: string(in.PayerName), BankRef: in.BankRef, ProviderCode: string(in.ProviderCode), Source: source, CreatedAt: now,
	})
	if errors.Is(err, pgx.ErrNoRows) { // cùng mã mà khác số tiền: không qua cùng khóa tư vấn, chờ ở khóa duy nhất
		r, err := q.BankTransactionByProviderID(ctx, store.BankTransactionByProviderIDParams{AccountID: accountID, ProviderTxnID: in.ProviderTxnID})
		if err != nil {
			return BankTxnView{}, fmt.Errorf("đọc giao dịch ngân hàng đã ghi: %w", err)
		}
		return s.knownTxn(r, in), nil
	}
	if err != nil {
		return BankTxnView{}, fmt.Errorf("ghi giao dịch ngân hàng: %w", err)
	}
	r, err := s.settleTxn(ctx, tx, q, tenantID, id, in, txnRef{reference: acc.Provider + ":" + in.ProviderTxnID, unsure: unsure}, now)
	if err != nil {
		return BankTxnView{}, err
	}
	if err := s.publish(ctx, tx, realtime.Signal{
		TenantID: tenantID, Topic: SignalBankTxnChanged, Requires: permPaymentRecord,
		Entity: realtime.Entity{Type: entityBankTxn, ID: id.String()},
	}); err != nil {
		return BankTxnView{}, err
	}
	return bankTxnView(r), nil
}

// ingestCall là phần cố định của một lần Ingest: shop, tài khoản nhận, nhà cung cấp, đường ghi và giờ của module.
type ingestCall struct {
	tenantID, accountID uuid.UUID
	provider, source    string
	now                 time.Time
}

// seenTxn trả dòng đã có của khoản tiền in: dòng mang đúng mã này, hoặc dòng do đường kia ghi (matchTwin). Lấy khóa tư vấn
// theo (tài khoản, số tiền) trước, để hai đường của cùng một khoản tiền đi lần lượt.
func (s *Service) seenTxn(ctx context.Context, tx pgx.Tx, q *store.Queries, c ingestCall, in Incoming) (BankTxnView, bool, error) {
	if err := q.LockBankTxnMatch(ctx, store.LockBankTxnMatchParams{AccountID: c.accountID, Amount: in.Amount}); err != nil {
		return BankTxnView{}, false, fmt.Errorf("khóa ghép giao dịch ngân hàng: %w", err)
	}
	recorded := false
	r, err := q.KnownBankTransaction(ctx, store.KnownBankTransactionParams{AccountID: c.accountID, TxnID: in.ProviderTxnID})
	if errors.Is(err, pgx.ErrNoRows) {
		r, recorded, err = s.matchTwin(ctx, tx, q, c, in)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return BankTxnView{}, false, nil
	}
	if err != nil {
		return BankTxnView{}, false, fmt.Errorf("tìm giao dịch ngân hàng đã ghi: %w", err)
	}
	v := s.knownTxn(r, in)
	v.Recorded = recorded
	return v, true, nil
}

// normRef chuẩn hóa mã tham chiếu ngân hàng để so giữa hai đường: bỏ dấu cách hai đầu, không phân biệt hoa thường.
func normRef(ref string) string { return strings.ToUpper(strings.TrimSpace(ref)) }

// matchTwin ghép mã của in vào dòng cùng khoản tiền do đường kia ghi (webhook ↔ tự hỏi lại, bấm lấy): cùng tài khoản, cùng số
// tiền, cùng mã tham chiếu ngân hàng (normRef) trong twinWindow, hoặc đúng giờ và đúng nội dung (kể cả khi mã tham chiếu hai
// đường khác nhau). Mỗi dòng chỉ ghép một mã, nên hai khoản tiền thật giống hệt nhau vẫn thành hai dòng. Dòng đang bị giữ vì
// nghi trùng (ReviewPossibleDuplicate, chưa có phiếu thu) mà nay đường kia báo đúng nó với một mã riêng: đó là bằng chứng nó là
// khoản tiền riêng, nên ghi tiền vào đơn trước rồi mới ghép mã (recorded = true, version của dòng tăng để lệnh xử lý tay đang
// mở nhận 409). Không có → pgx.ErrNoRows.
func (s *Service) matchTwin(ctx context.Context, tx pgx.Tx, q *store.Queries, c ingestCall, in Incoming) (r store.CashBankTransaction, recorded bool, err error) {
	at := in.OccurredAt.UTC()
	cand, err := q.TwinCandidate(ctx, store.TwinCandidateParams{
		AccountID: c.accountID, Amount: in.Amount, FromWebhook: c.source == TxnWebhook, BankRef: normRef(in.BankRef),
		FromAt: at.Add(-twinWindow), ToAt: at.Add(twinWindow), OccurredAt: at, Content: string(in.Content),
	})
	if err != nil {
		return store.CashBankTransaction{}, false, err //nolint:wrapcheck // seenTxn bọc
	}
	held := cand.State == TxnReview && cand.ReviewReason.String == ReviewPossibleDuplicate && !cand.PaymentID.Valid
	if held {
		// Khóa đơn, lượt rồi mới ghi lên dòng giao dịch (ADR-46: đơn trước giao dịch), nên chưa ghi mã ghép ở đây.
		ref := txnRef{reference: c.provider + ":" + cand.ProviderTxnID, bump: true}
		if _, err := s.settleTxn(ctx, tx, q, c.tenantID, cand.ID, in, ref, c.now); err != nil {
			return store.CashBankTransaction{}, false, err
		}
	}
	r, err = q.SetBankTransactionTwin(ctx, store.SetBankTransactionTwinParams{TwinTxnID: in.ProviderTxnID, ID: cand.ID})
	if err != nil || !held {
		return r, false, err //nolint:wrapcheck // seenTxn bọc
	}
	return r, true, s.publish(ctx, tx, realtime.Signal{
		TenantID: c.tenantID, Topic: SignalBankTxnChanged, Requires: permPaymentRecord,
		Entity: realtime.Entity{Type: entityBankTxn, ID: r.ID.String()},
	})
}

// possibleTwin báo in chưa chứng minh được là khoản tiền riêng: đường kia còn dòng chưa ghép, cùng tài khoản, cùng số tiền,
// trong twinWindow, mang cùng mã chuyển khoản hay cùng nội dung, mà matchTwin không ghép chắc được. Hướng an toàn cho tiền: in
// không tự vào đơn; nó được ghi tiền khi đường kia báo đúng nó với một mã riêng (matchTwin). Gọi sau seenTxn (đang giữ khóa tư
// vấn); chỉ đọc, không khóa dòng.
func possibleTwin(ctx context.Context, q *store.Queries, c ingestCall, in Incoming) (bool, error) {
	at, code := in.OccurredAt.UTC(), pgtype.Text{}
	if t, ok := ExtractTransferCode(string(in.Content)); ok {
		code = pgtype.Text{String: t, Valid: true}
	}
	found, err := q.PossibleBankTransactionTwin(ctx, store.PossibleBankTransactionTwinParams{
		AccountID: c.accountID, Amount: in.Amount, FromWebhook: c.source == TxnWebhook, FromAt: at.Add(-twinWindow), ToAt: at.Add(twinWindow),
		TransferCode: code, Content: string(in.Content),
	})
	if err != nil {
		return false, fmt.Errorf("tìm giao dịch ngân hàng có thể trùng: %w", err)
	}
	return found, nil
}

// knownTxn trả giao dịch r đã ghi trước đó; cùng mã mà khác số tiền hay mã tham chiếu thì đếm MetricTxnIDConflict.
func (s *Service) knownTxn(r store.CashBankTransaction, in Incoming) BankTxnView {
	if s.d.Metrics != nil && r.ProviderTxnID == in.ProviderTxnID && (r.Amount != in.Amount || r.BankRef != in.BankRef) {
		s.d.Metrics.Inc(MetricTxnIDConflict, r.Provider, 1)
	}
	v := bankTxnView(r)
	v.Duplicate = true
	return v
}

// txnRef là mã ghi lên phiếu thu của giao dịch và cờ unsure: có thể là bản thứ hai của một khoản tiền đã ghi (possibleTwin).
// bump: dòng đã có người thấy, tăng version khi ghi kết quả.
type txnRef struct {
	reference    string
	unsure, bump bool
}

// settleTxn tìm lượt của giao dịch id vừa chèn, làm theo Decide rồi ghi kết quả lên giao dịch. ref.unsure: không tìm lượt,
// không khóa đơn, không ghi tiền; giao dịch vào Cần xử lý với ReviewPossibleDuplicate, chỉ giữ mã chuyển khoản.
func (s *Service) settleTxn(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID, id uuid.UUID, in Incoming, ref txnRef,
	now time.Time,
) (store.CashBankTransaction, error) {
	v, set := Decide(nil, nil, in.Amount), store.SetBankTransactionVerdictParams{ID: id, Bump: ref.bump}
	code, ok := ExtractTransferCode(string(in.Content))
	if ok {
		set.TransferCode = pgtype.Text{String: code, Valid: true}
	}
	if ref.unsure {
		v, ok = Verdict{State: TxnReview, Reason: ReviewPossibleDuplicate}, false
	}
	if ok {
		at, err := q.AttemptByTransferCode(ctx, code)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return store.CashBankTransaction{}, fmt.Errorf("tìm lượt thanh toán theo mã: %w", err)
		}
		if err == nil {
			payment, verdict, err := s.receive(ctx, tx, q, tenantID, at.OrderID, at.ID, in, ref.reference, now)
			if err != nil {
				return store.CashBankTransaction{}, err
			}
			v = verdict
			set.AttemptID = pgtype.UUID{Bytes: at.ID, Valid: true}
			set.OrderID = pgtype.UUID{Bytes: at.OrderID, Valid: true}
			set.PaymentID = pgtype.UUID{Bytes: payment, Valid: true}
		}
	}
	set.State, set.ReviewReason = v.State, pgtype.Text{String: v.Reason, Valid: v.Reason != ""}
	r, err := q.SetBankTransactionVerdict(ctx, set)
	if err != nil {
		return r, fmt.Errorf("ghi kết quả của giao dịch ngân hàng: %w", err)
	}
	return r, nil
}

// receive khóa đơn orderID rồi lượt attemptID, quyết bằng Decide và ghi tiền vào đơn; trả phiếu thu vừa ghi. attemptID
// uuid.Nil: nhân viên gắn tay giao dịch không mang mã vào đơn (AttachBankTxn), không có lượt nào để đóng.
func (s *Service) receive(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID, orderID, attemptID uuid.UUID,
	in Incoming, reference string, now time.Time,
) (uuid.UUID, Verdict, error) {
	snap, err := lockPaymentOrder(ctx, tx, orderID)
	if err != nil {
		return uuid.Nil, Verdict{}, err
	}
	status := ""
	if attemptID != uuid.Nil {
		if status, err = q.LockAttempt(ctx, attemptID); err != nil {
			return uuid.Nil, Verdict{}, fmt.Errorf("khóa lượt thanh toán: %w", err)
		}
	}
	sums, err := q.OrderTotals(ctx, snap.ID)
	if err != nil {
		return uuid.Nil, Verdict{}, fmt.Errorf("đọc tổng phiếu của đơn: %w", err)
	}
	v := Decide(&OrderSnap{
		Status: snap.Status, Shipped: snap.CurrentShipmentID != nil, Remaining: max(snap.GrandTotal-sums.Paid, 0),
		Awaiting: snap.Status == order.StatusNew && snap.PendingReason == order.PendingAwaitingPayment,
	}, &AttemptState{Status: status}, in.Amount)
	payment, err := s.recordBankReceipt(ctx, tx, q, tenantID, snap.ID, v.Apply, reference, in.OccurredAt.UTC())
	if err != nil {
		return uuid.Nil, Verdict{}, err
	}
	if v.Reason == ReviewOrderCancelled || v.Reason == ReviewOrderShipped {
		// Tiền của đơn giữ nguyên (thu hộ đã giao cho hãng, đơn hủy không còn thu); consumer cash_refunds mở khoản phải hoàn.
		return payment, v, s.signalOrder(ctx, tx, tenantID, snap.ID)
	}
	if err := s.applyTotals(ctx, tx, tenantID, snap, max(sums.Paid+v.Apply, 0), Actor{Type: ActorSystem}, now); err != nil {
		return uuid.Nil, Verdict{}, err
	}
	return payment, v, s.settleAttempt(ctx, tx, q, tenantID, snap, attemptID, status, v, now)
}

// recordBankReceipt ghi phiếu thu amount của hệ thống cho đơn orderID (đã khóa) và phát payment.received. Khác RecordPayment:
// tiền đã vào tài khoản shop nên không từ chối vì vượt tổng, đơn hủy hay đã có vận đơn.
func (s *Service) recordBankReceipt(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID, orderID uuid.UUID, amount int64,
	reference string, at time.Time,
) (uuid.UUID, error) {
	p, err := q.InsertPayment(ctx, store.InsertPaymentParams{
		OrderID: orderID, Method: MethodBankTransfer, Amount: amount, Reference: reference, ReceivedAt: at, ActorType: ActorSystem,
	})
	if err != nil {
		return uuid.Nil, fmt.Errorf("ghi phiếu thu của giao dịch ngân hàng: %w", err)
	}
	return p.ID, s.emitReceived(ctx, tx, tenantID, p)
}

// settleAttempt đưa lượt về đúng số tiền sau khi đơn snap (ảnh chụp trước lúc ghi tiền) vừa nhận thêm: đủ tiền thì lượt id
// thành đã trả và đơn hết chờ. Tiền về theo lượt không còn chờ thì lượt đang chờ khác của đơn được khớp lại như khi thu tay
// (SyncAttempt). Lượt đang chờ mà chuyển thiếu thì giữ nguyên, khách chuyển nốt theo đúng mã đó.
func (s *Service) settleAttempt(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID uuid.UUID, snap order.Snapshot, id uuid.UUID,
	status string, v Verdict, now time.Time,
) error {
	system := Actor{Type: ActorSystem}
	if v.MarkAttemptPaid && id != uuid.Nil {
		if err := q.MarkAttemptPaid(ctx, store.MarkAttemptPaidParams{PaidAt: now, Now: now, ID: id}); err != nil {
			return fmt.Errorf("ghi lượt thanh toán đã trả: %w", err)
		}
	}
	if status != AttemptPending {
		if err := s.SyncAttempt(ctx, tx, tenantID, snap.ID, remainingOf(snap), system); err != nil {
			return err
		}
	}
	if !v.ClearHold {
		return nil
	}
	cur, err := lockPaymentOrder(ctx, tx, snap.ID) // version vừa đổi khi đẩy tổng tiền
	if err != nil || cur.PendingReason != order.PendingAwaitingPayment {
		return err
	}
	if _, err := s.orderWriter().ClearPending(ctx, tx, cur.SellerID, cur.ID, cur.Version, orderActor(tenantID, system), now); err != nil {
		return fmt.Errorf("gỡ chờ chuyển khoản của đơn: %w", err)
	}
	return nil
}
