package affiliate

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/calc"
	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
)

// Sổ hoa hồng hai vế (ADR-24): post là chỗ duy nhất ghi affiliate_transfers, affiliate_ledger_entries. Go kiểm trước,
// database kiểm lại lúc commit (trigger affiliate.transfer_balanced) và chặn sửa, xóa. Bên gọi phải đang khóa dòng
// affiliates của CTV.

// Leg là một vế: ngăn và số có dấu.
type Leg struct {
	Account string
	Amount  int64
}

// Transfer là một bút toán cần ghi.
type Transfer struct {
	AffiliateID            uuid.UUID
	Kind                   string
	CommissionID, PayoutID *uuid.UUID
	Reason                 string
	Actor                  Actor
	IdempotencyKey         string
	Legs                   []Leg
}

func accounts() []string {
	return []string{calc.AccountAccrued, calc.AccountPending, calc.AccountApproved, calc.AccountPaid, calc.AccountTax}
}

// post ghi t; trùng khóa chống trùng → created false, không ghi gì (sự kiện lặp).
func post(ctx context.Context, tx pgx.Tx, t Transfer, now time.Time) (id uuid.UUID, created bool, err error) {
	var sum int64
	for _, l := range t.Legs {
		if l.Amount == 0 || !slices.Contains(accounts(), l.Account) {
			return uuid.Nil, false, fmt.Errorf("bút toán %s vế %s=%d: %w", t.Kind, l.Account, l.Amount, ErrAmountOverflow)
		}
		sum += l.Amount
	}
	if len(t.Legs) < 2 || sum != 0 {
		return uuid.Nil, false, fmt.Errorf("bút toán %s không cân (%d vế, tổng %d): %w", t.Kind, len(t.Legs), sum, ErrAmountOverflow)
	}
	q := store.New(tx)
	actorType, actorID := actorSystem, (*uuid.UUID)(nil)
	if t.Actor.StaffID != uuid.Nil {
		actorType, actorID = actorStaff, &t.Actor.StaffID
	}
	id, err = q.InsertTransfer(ctx, store.InsertTransferParams{
		AffiliateID: t.AffiliateID, Kind: t.Kind, CommissionID: t.CommissionID, PayoutID: t.PayoutID, Reason: t.Reason,
		ActorType: actorType, ActorID: actorID, IdempotencyKey: t.IdempotencyKey, Now: now,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, nil
	}
	if err != nil {
		return uuid.Nil, false, fmt.Errorf("ghi bút toán %s: %w", t.Kind, err)
	}
	for _, l := range t.Legs {
		if err := q.InsertEntry(ctx, store.InsertEntryParams{
			TransferID: id, AffiliateID: t.AffiliateID, Account: l.Account, Amount: l.Amount, Now: now,
		}); err != nil {
			return uuid.Nil, false, fmt.Errorf("ghi dòng sổ %s: %w", l.Account, err)
		}
	}
	return id, true, nil
}

// postCommission ghi các bút toán của hoa hồng c do calc sinh ra; khóa chống trùng "<loại>:<mã hoa hồng>:<phần còn lại>".
func postCommission(ctx context.Context, tx pgx.Tx, c store.AffiliateCommission, ps []calc.Posting, a Actor, now time.Time) error {
	for _, p := range ps {
		kind, rest, _ := strings.Cut(p.Key, ":")
		if _, _, err := post(ctx, tx, Transfer{
			AffiliateID: c.AffiliateID, Kind: p.Kind, CommissionID: &c.ID, Actor: a,
			IdempotencyKey: kind + ":" + c.ID.String() + ":" + rest,
			Legs:           []Leg{{Account: p.From, Amount: -p.Amount}, {Account: p.To, Amount: p.Amount}},
		}, now); err != nil {
			return err
		}
	}
	return nil
}

// Balances là số dư các ngăn của một CTV (Estimated: hoa hồng dự kiến chưa vào sổ).
type Balances struct {
	Estimated, Pending, Approved, Paid, TaxWithheld int64
}

// GetBalances đọc số dư của CTV affiliateID.
func GetBalances(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID) (Balances, error) {
	r, err := store.New(tx).Balances(ctx, affiliateID)
	if err != nil {
		return Balances{}, fmt.Errorf("đọc số dư CTV: %w", err)
	}
	return Balances{Estimated: r.Estimated, Pending: r.Pending, Approved: r.Approved, Paid: r.Paid, TaxWithheld: r.TaxWithheld}, nil
}

// Held là phần của Balances.Estimated và Balances.Pending nằm ở đơn máy đang giữ.
type Held struct{ Estimated, Pending int64 }

// GetHeld đọc số đang giữ của CTV affiliateID; chỉ để hiện, không đổi số dư.
func GetHeld(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID) (Held, error) {
	r, err := store.New(tx).HeldAmounts(ctx, affiliateID)
	if err != nil {
		return Held{}, fmt.Errorf("đọc số đang giữ của CTV: %w", err)
	}
	return Held{Estimated: r.Estimated, Pending: r.Pending}, nil
}

const maxAdjustment = 50_000_000

// Adjust ghi ngay bút toán điều chỉnh amount (≠ 0, |amount| ≤ 50 triệu) vào ngăn được duyệt của CTV với lý do ≥ 10 ký tự;
// idemKey là khóa chống trùng của yêu cầu. Số dương chỉ Chủ shop ghi ngay được, qua cùng đường với đề nghị (CreateRequest);
// người khác → ErrApprovalRequired.
func (w Writer) Adjust(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID, amount int64, reason, idemKey string, a Actor,
	now time.Time,
) (uuid.UUID, error) {
	reason, err := reviewNote(reason, requestReasonMin)
	switch {
	case amount == 0 || amount > maxAdjustment || amount < -maxAdjustment:
		return uuid.Nil, invalid("amount")
	case err != nil:
		return uuid.Nil, err
	case a.StaffID == uuid.Nil || idemKey == "":
		return uuid.Nil, invalid("actor")
	case amount > 0 && !a.Owner:
		return uuid.Nil, ErrApprovalRequired
	}
	f, err := lockAny(ctx, tx, affiliateID)
	if err != nil {
		return uuid.Nil, err
	}
	if f.ErasedAt != nil {
		return uuid.Nil, ErrInvalidTransition
	}
	var id uuid.UUID
	if amount > 0 {
		_, id, err = w.addApproved(ctx, tx, affiliateID, amount, reason, a, now)
	} else {
		id, _, err = postAdjustment(ctx, tx, affiliateID, amount, reason, "adjustment:"+idemKey, a, now)
	}
	if err != nil {
		return uuid.Nil, err
	}
	return id, w.signal(ctx, tx, a.TenantID)
}

// postAdjustment ghi bút toán điều chỉnh amount; created false: khóa key đã dùng, không ghi gì. Số dương chỉ gọi từ một đề
// nghị đã duyệt (requests.go).
func postAdjustment(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID, amount int64, reason, key string, a Actor, now time.Time,
) (id uuid.UUID, created bool, err error) {
	return post(ctx, tx, Transfer{
		AffiliateID: affiliateID, Kind: calc.KindAdjustment, Reason: reason, Actor: a, IdempotencyKey: key,
		Legs: []Leg{{Account: calc.AccountApproved, Amount: amount}, {Account: calc.AccountAccrued, Amount: -amount}},
	}, now)
}

// LedgerRow là một bút toán trên màn hình.
type LedgerRow = store.ListTransfersRow

// Mã lý do của bút toán trừ hoa hồng, thêm vào các lý do hủy của calc (Cancel*).
const (
	ReasonPartlyReturned   = "partially_returned"
	ReasonDeliveryReversed = "delivery_reversed"
)

// ReasonCode cho biết vì sao bút toán r trừ hoa hồng (reversal, clawback), đọc từ khóa chống trùng của postCommission và lý
// do hủy hiện tại của hoa hồng. Rỗng: loại bút toán khác, hay hoa hồng đã được tính lại sau bút toán này nên lý do không
// còn chắc.
func ReasonCode(r LedgerRow) string {
	if r.Kind != calc.KindReversal && r.Kind != calc.KindClawback {
		return ""
	}
	key := strings.Split(r.IdempotencyKey, ":") // return:<mã>:<số đã trả>:<lần giao>, undo:<mã>:<lần giao>
	switch {
	case len(key) == 4 && key[0] == "return":
		if key[2] == strconv.Itoa(int(r.CommissionQuantity)) {
			return calc.CancelAllReturned
		}
		return ReasonPartlyReturned
	case len(key) != 3 || key[0] != "undo" || key[2] != strconv.Itoa(int(r.AccrualSeq)):
		return ""
	case r.CommissionStatus == calc.StatusEstimated, r.CancelReason == calc.CancelAllReturned:
		// Trả hết luôn ghi khóa return; undo kèm lý do đó là đảo giao rồi giao lại với mọi chiếc đã trả.
		return ReasonDeliveryReversed
	}
	return r.CancelReason
}

// CheckCommissionPaid trả *CommissionPaidError khi đơn orderID còn hoa hồng đã chi cho CTV; chưa chi, hay đã thu hồi hết
// → nil. Lập phiếu hoàn tiền cho đơn đó làm CTV nợ shop. origins là các đơn mà orderID thay thế (đổi hàng): hoa hồng đã chi
// của chúng tính cả phần sổ đã thu hồi, vì phần đó chỉ được bù khi đơn thay thế còn.
func CheckCommissionPaid(ctx context.Context, tx pgx.Tx, orderID uuid.UUID, origins ...uuid.UUID) error {
	n, err := store.New(tx).PaidCommissionOfOrder(ctx, store.PaidCommissionOfOrderParams{OrderID: orderID, Origins: origins})
	if err != nil {
		return fmt.Errorf("đọc hoa hồng đã chi của đơn: %w", err)
	}
	if n > 0 {
		return &CommissionPaidError{Amount: n}
	}
	return nil
}

// Ledger trả bút toán của CTV (hay của một hoa hồng), mới nhất trước.
func Ledger(ctx context.Context, tx pgx.Tx, affiliateID, commissionID, before *uuid.UUID, limit int) ([]LedgerRow, error) {
	rows, err := store.New(tx).ListTransfers(ctx, store.ListTransfersParams{
		AffiliateID: affiliateID, CommissionID: commissionID, Before: before, Lim: int32(limit), //nolint:gosec // G115: ≤ 201
	})
	if err != nil {
		return nil, fmt.Errorf("đọc sổ CTV: %w", err)
	}
	return rows, nil
}

// PayoutRef là khoản chi có dòng sổ của một hoa hồng (truy vết).
type PayoutRef = store.CommissionPayoutsRow

// CommissionPayouts trả các khoản chi đã gom dòng sổ của hoa hồng commissionID.
func CommissionPayouts(ctx context.Context, tx pgx.Tx, commissionID uuid.UUID) ([]PayoutRef, error) {
	rows, err := store.New(tx).CommissionPayouts(ctx, commissionID)
	if err != nil {
		return nil, fmt.Errorf("khoản chi của hoa hồng: %w", err)
	}
	return rows, nil
}
