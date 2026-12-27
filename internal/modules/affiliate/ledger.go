package affiliate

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

const maxAdjustment = 50_000_000

// Adjust ghi bút toán điều chỉnh amount (≠ 0, |amount| ≤ 50 triệu) vào ngăn được duyệt của CTV với lý do ≥ 10 ký tự;
// idemKey là khóa chống trùng của yêu cầu.
func (w Writer) Adjust(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID, amount int64, reason, idemKey string, a Actor,
	now time.Time,
) (uuid.UUID, error) {
	reason = strings.TrimSpace(reason)
	switch {
	case amount == 0 || amount > maxAdjustment || amount < -maxAdjustment:
		return uuid.Nil, invalid("amount")
	case utf8.RuneCountInString(reason) < 10 || utf8.RuneCountInString(reason) > 500:
		return uuid.Nil, invalid("reason")
	case a.StaffID == uuid.Nil || idemKey == "":
		return uuid.Nil, invalid("actor")
	}
	f, err := lockAny(ctx, tx, affiliateID)
	if err != nil {
		return uuid.Nil, err
	}
	if f.ErasedAt != nil {
		return uuid.Nil, ErrInvalidTransition
	}
	id, _, err := post(ctx, tx, Transfer{
		AffiliateID: affiliateID, Kind: calc.KindAdjustment, Reason: reason, Actor: a, IdempotencyKey: "adjustment:" + idemKey,
		Legs: []Leg{{Account: calc.AccountApproved, Amount: amount}, {Account: calc.AccountAccrued, Amount: -amount}},
	}, now)
	if err != nil {
		return uuid.Nil, err
	}
	return id, w.signal(ctx, tx, a.TenantID)
}

// LedgerRow là một bút toán trên màn hình.
type LedgerRow = store.ListTransfersRow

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
