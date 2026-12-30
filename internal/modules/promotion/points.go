package promotion

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/promotion/internal/store"
)

// Loại dòng của sổ điểm (CHECK của promotion.point_entries.kind).
const (
	PointsEarn          = "earn"           // đơn giao thành công
	PointsEarnReversal  = "earn_reversal"  // trừ lại điểm đã cộng: trả hàng, đơn hoàn
	PointsRedeem        = "redeem"         // tiêu điểm trong đơn
	PointsRedeemRelease = "redeem_release" // trả lại điểm đã tiêu
	PointsAdjust        = "adjust"         // tặng, trừ tay
)

// Nguyên nhân của dòng trừ, trả điểm theo đơn (CHECK của promotion.point_entries.cause): trạng thái đơn lúc ghi dòng.
const (
	PointsCauseReturned         = "returned"          // khách trả hàng
	PointsCauseCarrierReturn    = "carrier_return"    // hãng hoàn hàng về kho
	PointsCauseCancelled        = "cancelled"         // đơn hủy
	PointsCauseDeliveryReversed = "delivery_reversed" // hãng sửa lại là chưa giao
)

// Giới hạn của một lần tặng, trừ tay.
const (
	maxAdjustPoints = 100_000
	maxReasonRunes  = 200
)

// EarnSnapshot là tỷ lệ tích và hệ số hạng lúc cộng điểm cho một đơn, chụp vào dòng earn đầu tiên của đơn.
type EarnSnapshot struct {
	EarnUnit      int64
	MultiplierPct int
}

// PointEntry là một dòng sổ điểm. Points là phần định ghi (dương là cộng), Shortfall là phần trừ không thực hiện được vì
// khách hết điểm, Balance là điểm của khách (cả nhóm hồ sơ) sau dòng này. OrderID nil khi dòng không gắn đơn hay người
// xem không được thấy đơn đó (PQ-5). Cause (PointsCause…) rỗng khi dòng không cần nguyên nhân.
type PointEntry struct {
	ID        uuid.UUID
	CreatedAt time.Time
	Kind      string
	Points    int
	Shortfall int
	Balance   int
	OrderID   *uuid.UUID
	Cause     string
	Reason    string
	ActorID   *uuid.UUID
}

// Balance trả điểm của khách customerID (gốc hay hồ sơ con): tổng số dư các hồ sơ cùng gốc. Khách không có (hay của
// tenant khác) → customer.ErrNotFound.
func Balance(ctx context.Context, tx pgx.Tx, customerID uuid.UUID) (int, error) {
	m, err := Balances(ctx, tx, []uuid.UUID{customerID})
	if err != nil {
		return 0, err
	}
	b, ok := m[customerID]
	if !ok {
		return 0, fmt.Errorf("đọc điểm của khách: %w", customer.ErrNotFound)
	}
	return b, nil
}

// Balances như Balance cho nhiều khách, theo từng mã gửi vào; khách không có thì không có trong map.
func Balances(ctx context.Context, tx pgx.Tx, customerIDs []uuid.UUID) (map[uuid.UUID]int, error) {
	out := make(map[uuid.UUID]int, len(customerIDs))
	if len(customerIDs) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).PointBalances(ctx, customerIDs)
	if err != nil {
		return nil, fmt.Errorf("đọc điểm của khách: %w", err)
	}
	for _, r := range rows {
		out[r.ID] = int(r.Balance)
	}
	return out, nil
}

// AdjustInput là một lần nhân viên tặng (Points dương) hay trừ (âm) điểm của khách.
type AdjustInput struct {
	CustomerID uuid.UUID
	Points     int
	Reason     string
	ActorID    uuid.UUID
}

func (in AdjustInput) validate() (reason string, err error) {
	reason = strings.TrimSpace(in.Reason)
	switch n := utf8.RuneCountInString(reason); {
	case in.Points == 0 || in.Points > maxAdjustPoints || in.Points < -maxAdjustPoints:
		return "", fmt.Errorf("số điểm tặng, trừ: %w", ErrInvalidInput)
	case n == 0 || n > maxReasonRunes || !utf8.ValidString(reason) || strings.ContainsFunc(reason, unicode.IsControl):
		return "", fmt.Errorf("lý do tặng, trừ điểm: %w", ErrInvalidInput)
	case in.ActorID == uuid.Nil:
		return "", fmt.Errorf("tặng, trừ điểm cần người làm: %w", ErrInvalidInput)
	}
	return reason, nil
}

// AdjustPoints tặng, trừ điểm tay trong tx của bên gọi và trả điểm mới của khách; chạy được cả khi chương trình đang
// tắt. Khóa khách (customer.LockRoot, ADR-46 nhóm 5) rồi mới tới số dư (nhóm 10), nên gộp khách và lần ghi điểm khác của
// cùng khách phải chờ. Trừ quá số đang có → *PointsInsufficientError, không ghi gì; đầu vào sai → ErrInvalidInput; khách
// không có hay đã xóa → customer.ErrNotFound. Audit do bên gọi ghi.
func AdjustPoints(ctx context.Context, tx pgx.Tx, in AdjustInput) (int, error) {
	reason, err := in.validate()
	if err != nil {
		return 0, err
	}
	root, err := customer.LockRoot(ctx, tx, in.CustomerID)
	if err != nil {
		return 0, fmt.Errorf("khóa khách để ghi điểm: %w", err)
	}
	c, err := customer.Brief(ctx, tx, root)
	if err != nil {
		return 0, fmt.Errorf("đọc khách để ghi điểm: %w", err)
	}
	if c.DeletedAt != nil {
		return 0, fmt.Errorf("khách đã xóa: %w", customer.ErrNotFound)
	}
	m := pointMove{Kind: PointsAdjust, Points: max(in.Points, -in.Points), Reason: reason, ActorID: in.ActorID}
	if in.Points > 0 {
		err = credit(ctx, tx, in.CustomerID, m)
	} else {
		var members []uuid.UUID
		if members, err = groupFrom(ctx, tx, root, in.CustomerID); err == nil {
			_, err = debit(ctx, tx, members, m, false)
		}
	}
	if err != nil {
		return 0, err
	}
	return Balance(ctx, tx, in.CustomerID)
}

// ListPointEntries trả một trang sổ điểm của cả nhóm hồ sơ của khách, mới nhất trước (after: con trỏ trang trước), và con
// trỏ trang sau (nil khi hết). Khách không có → customer.ErrNotFound.
func ListPointEntries(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, after *uuid.UUID, limit int) (
	[]PointEntry, *uuid.UUID, error,
) {
	root, err := customer.RootOf(ctx, tx, customerID)
	if err != nil {
		return nil, nil, fmt.Errorf("sổ điểm của khách: %w", err)
	}
	members, err := customer.GroupMembers(ctx, tx, root)
	if err != nil {
		return nil, nil, fmt.Errorf("sổ điểm của khách: %w", err)
	}
	limit = pageLimit(limit)
	rows, err := store.New(tx).ListPointEntries(ctx, store.ListPointEntriesParams{
		Members: members, After: after, RowLimit: int32(limit + 1), //nolint:gosec // G115: limit ≤ 100
	})
	if err != nil {
		return nil, nil, fmt.Errorf("đọc sổ điểm: %w", err)
	}
	var next *uuid.UUID
	if len(rows) > limit {
		rows = rows[:limit]
		next = &rows[limit-1].ID
	}
	out := make([]PointEntry, len(rows))
	for i, r := range rows {
		out[i] = PointEntry{
			ID: r.ID, CreatedAt: r.CreatedAt, Kind: r.Kind, Points: int(r.Points), Shortfall: int(r.Shortfall),
			Balance: int(r.Balance), Cause: r.Cause.String, Reason: r.Reason.String, ActorID: r.ActorID,
		}
		if r.OrderSeen {
			out[i].OrderID = r.OrderID
		}
	}
	return out, next, nil
}

// pointMove là một lần cộng hay trừ Points điểm (luôn dương; credit cộng, debit trừ). OrderID, ActorID Nil, Cause, Reason
// rỗng, Snap nil: không có.
type pointMove struct {
	Kind    string
	Points  int
	OrderID uuid.UUID
	Snap    *EarnSnapshot
	Cause   string
	Reason  string
	ActorID uuid.UUID
}

// credit cộng m vào hồ sơ customerID và ghi một dòng sổ. Bên gọi đã khóa khách (customer.LockRoot), hoặc đã khóa số
// dư các hồ sơ sẽ cộng (giveBack).
func credit(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, m pointMove) error {
	if err := store.New(tx).AddPoints(ctx, store.AddPointsParams{
		CustomerID: customerID, Points: int32(m.Points), //nolint:gosec // G115: số điểm một lần ghi, cột int chặn tràn
	}); err != nil {
		return fmt.Errorf("cộng điểm: %w", err)
	}
	return insertEntry(ctx, tx, customerID, m, m.Points, 0)
}

// debit trừ m khỏi nhóm hồ sơ members (phải có ít nhất một): khóa số dư của cả nhóm, trừ members[0] (hồ sơ của chính
// đơn) trước rồi tới các hồ sơ sau, mỗi hồ sơ bị trừ một dòng sổ. Cả nhóm không đủ: allowShortfall thì trừ hết số đang có
// và ghi phần thiếu vào dòng của members[0], không thì *PointsInsufficientError và không ghi gì. Trả số điểm trừ được.
// Bên gọi đã khóa khách (customer.LockRoot) nên nhóm không đổi; đường tiêu điểm trong đơn: xem SetOrderRedeem.
func debit(ctx context.Context, tx pgx.Tx, members []uuid.UUID, m pointMove, allowShortfall bool) (int, error) {
	q := store.New(tx)
	rows, err := q.LockPointAccounts(ctx, members)
	if err != nil {
		return 0, fmt.Errorf("khóa số dư điểm: %w", err)
	}
	have, total := make(map[uuid.UUID]int, len(rows)), 0
	for _, r := range rows {
		have[r.CustomerID] = int(r.Balance)
		total += int(r.Balance)
	}
	short := max(m.Points-total, 0)
	if short > 0 && !allowShortfall {
		return 0, &PointsInsufficientError{Balance: total}
	}
	left := m.Points - short
	for i, id := range members {
		take, lack := min(have[id], left), 0
		if i == 0 {
			lack = short
		}
		if take+lack == 0 {
			continue
		}
		left -= take
		if take > 0 {
			if err := q.TakePoints(ctx, store.TakePointsParams{
				CustomerID: id, Points: int32(take), //nolint:gosec // G115: không quá số dư int4
			}); err != nil {
				return 0, fmt.Errorf("trừ điểm: %w", err)
			}
		}
		if err := insertEntry(ctx, tx, id, m, -(take + lack), lack); err != nil {
			return 0, err
		}
	}
	return m.Points - short, nil
}

func insertEntry(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, m pointMove, points, shortfall int) error {
	p := store.InsertPointEntryParams{
		CustomerID: customerID, Kind: m.Kind,
		Points: int32(points), Shortfall: int32(shortfall), //nolint:gosec // G115: không quá số điểm một lần ghi
		Cause:  pgtype.Text{String: m.Cause, Valid: m.Cause != ""},
		Reason: pgtype.Text{String: m.Reason, Valid: m.Reason != ""},
	}
	if m.OrderID != uuid.Nil {
		p.OrderID = &m.OrderID
	}
	if m.ActorID != uuid.Nil {
		p.ActorID = &m.ActorID
	}
	if m.Snap != nil {
		p.EarnUnit = pgtype.Int8{Int64: m.Snap.EarnUnit, Valid: true}
		p.MultiplierPct = pgtype.Int4{Int32: int32(m.Snap.MultiplierPct), Valid: true} //nolint:gosec // G115: hệ số ≤ 1000
	}
	if err := store.New(tx).InsertPointEntry(ctx, p); err != nil {
		return fmt.Errorf("ghi sổ điểm: %w", err)
	}
	return nil
}

// groupFrom trả mọi hồ sơ cùng gốc root, first đứng đầu, còn lại theo mã.
func groupFrom(ctx context.Context, tx pgx.Tx, root, first uuid.UUID) ([]uuid.UUID, error) {
	ids, err := customer.GroupMembers(ctx, tx, root)
	if err != nil {
		return nil, fmt.Errorf("đọc nhóm hồ sơ để trừ điểm: %w", err)
	}
	ids = slices.DeleteFunc(ids, func(id uuid.UUID) bool { return id == first })
	return slices.Insert(ids, 0, first), nil
}
