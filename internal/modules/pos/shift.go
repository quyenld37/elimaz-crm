// Package pos là module bán tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md): sổ ca làm việc, chi phí trong ca, kết ca
// (shift.go), lệnh bán và trừ tiền phiếu trả khi đổi hàng (sell.go), lệnh trả (return.go). Mọi lệnh ghi khóa dòng ca trước tiên (ADR-46
// nhóm 4a). Các hàm chạy trong tx của bên
// gọi (ngữ cảnh tenant), chạy lại được, và nhận giờ từ bên gọi. Lý do chi phí, ghi chú kết ca không vào lỗi, log, audit.
package pos

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/pos/internal/store"
)

// maxText là số ký tự tối đa của lý do chi phí, ghi chú kết ca, ghi chú hóa đơn, ghi chú phiếu trả.
const maxText = 500

// maxMoney là trần của một khoản tiền nhập tay (tiền đầu ca, tiền đếm, một khoản chi, các số tiền của lệnh bán, lệnh trả) và của tổng chi phí một ca: 100 tỷ
// đồng. Không có trần thì chi phí cộng dồn tới tràn int64 và ca không kết được nữa.
const maxMoney int64 = 100_000_000_000

// textOK: chữ nhập tay không rỗng quá dài và không có ký tự NUL (PostgreSQL từ chối NUL trong text).
func textOK(s string) bool {
	return utf8.RuneCountInString(s) <= maxText && !strings.ContainsRune(s, 0)
}

// expenseFits cho biết thêm amount vào tổng chi phí sum của ca thì còn trong trần maxMoney.
func expenseFits(sum, amount int64) bool {
	return amount > 0 && amount <= maxMoney && sum >= 0 && sum <= maxMoney-amount
}

var vnZone = time.FixedZone("ICT", 7*3600) //nolint:gochecknoglobals // hằng múi giờ

// Shift là ca đang mở.
type Shift struct {
	ID           uuid.UUID
	OpenedAt     time.Time
	OpeningCash  int64
	OpenedByName string
}

// Stale cho biết ca mở trước 00:00 hôm nay giờ Việt Nam. Ca cũ vẫn thêm chi phí và kết được; lệnh bán, lệnh trả thì không.
func (s Shift) Stale(now time.Time) bool { return s.OpenedAt.Before(startOfDay(now.In(vnZone))) }

// startOfDay là 00:00 giờ Việt Nam của năm, tháng, ngày ghi trên d.
func startOfDay(d time.Time) time.Time {
	return time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, vnZone)
}

// Totals là các khoản máy chủ cộng cho một ca (hay nhiều ca).
type Totals struct {
	SaleCount                int64
	Revenue                  int64
	CashSales, BankSales     int64
	CashRefunds, BankRefunds int64
	Expenses                 int64
}

// ClosingCash là tiền mặt cuối ca phải có: tiền đầu ca + tiền mặt bán − trả hàng tiền mặt − chi phí.
func (t Totals) ClosingCash(openingCash int64) int64 {
	return openingCash + t.CashSales - t.CashRefunds - t.Expenses
}

// Expense là một khoản chi phí lấy tiền mặt trong ca.
type Expense struct {
	ID     uuid.UUID
	At     time.Time
	Amount int64
	Reason string
	ByName string
}

// Summary là ca đang mở kèm số máy tính tới lúc đọc.
type Summary struct {
	Shift    Shift
	Totals   Totals
	Expenses []Expense
}

// ClosedShift là ca đã kết: các số chép lúc kết, không đổi nữa. Shift.OpenedByName là thu ngân của ca.
type ClosedShift struct {
	Shift       Shift
	ClosedAt    time.Time
	Totals      Totals
	CountedCash int64
	Note        string
}

// CloseInput là lệnh kết ca: tiền đếm được, tiền mặt cuối ca màn hình đang hiện, ghi chú (bắt buộc khi tiền lệch).
type CloseInput struct {
	CountedCash  int64
	ExpectedCash int64
	Note         string
}

// ClosedFilter lọc ca đã kết theo ngày kết ca giờ Việt Nam, tính cả hai đầu (chỉ đọc năm, tháng, ngày; nil là không chặn).
// After là con trỏ trang trước: CreatedAt là lúc kết ca.
type ClosedFilter struct {
	From, To *time.Time
	After    *customer.ListCursor
	Limit    int
}

// ClosedPage là một trang ca đã kết kèm tổng của mọi ca khớp bộ lọc (không chỉ trang này).
type ClosedPage struct {
	Items      []ClosedShift
	Next       *customer.ListCursor
	ShiftCount int64
	Totals     Totals
	// Variance là tổng chênh lệch ca: tiền đếm được trừ tiền mặt cuối ca phải có.
	Variance int64
}

// OpenShift mở ca với tiền đầu ca. Đang có ca mở, kể cả máy khác vừa mở song song → ErrShiftAlreadyOpen.
func OpenShift(ctx context.Context, tx pgx.Tx, u identity.AuthUser, openingCash int64, now time.Time) (Shift, error) {
	if openingCash < 0 || openingCash > maxMoney {
		return Shift{}, fmt.Errorf("tiền đầu ca: %w", ErrInvalidInput)
	}
	r, err := store.New(tx).OpenShift(ctx, store.OpenShiftParams{
		TenantID: u.TenantID, OpenedAt: now.UTC(), OpenedBy: u.UserID, OpeningCash: openingCash,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return Shift{}, fmt.Errorf("mở ca: %w", ErrShiftAlreadyOpen)
	}
	if err != nil {
		return Shift{}, fmt.Errorf("mở ca: %w", err)
	}
	return Shift(r), nil
}

// CurrentShift trả ca đang mở của cửa hàng; nil khi chưa mở ca.
func CurrentShift(ctx context.Context, tx pgx.Tx) (*Shift, error) {
	r, err := store.New(tx).GetOpenShift(ctx, nil)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil //nolint:nilnil // nil là chưa mở ca, ghi ở chú thích hàm
	}
	if err != nil {
		return nil, fmt.Errorf("đọc ca đang mở: %w", err)
	}
	return new(Shift(r)), nil
}

// GetSummary đọc ca đang mở id kèm số máy tính và các khoản chi phí. Không có, đã kết → ErrShiftNotFound.
func GetSummary(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Summary, error) {
	q := store.New(tx)
	r, err := q.GetOpenShift(ctx, &id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Summary{}, fmt.Errorf("ca %s: %w", id, ErrShiftNotFound)
	}
	if err != nil {
		return Summary{}, fmt.Errorf("đọc ca: %w", err)
	}
	totals, err := shiftTotals(ctx, q, id)
	if err != nil {
		return Summary{}, err
	}
	rows, err := q.ListExpenses(ctx, id)
	if err != nil {
		return Summary{}, fmt.Errorf("đọc chi phí của ca: %w", err)
	}
	out := Summary{Shift: Shift(r), Totals: totals, Expenses: make([]Expense, 0, len(rows))}
	for _, e := range rows {
		out.Expenses = append(out.Expenses, expenseOf(store.InsertExpenseRow(e)))
	}
	return out, nil
}

// AddExpense ghi một khoản chi phí vào ca đang mở id, kể cả ca cũ. Ca đã kết → ErrShiftClosed.
func AddExpense(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID, amount int64, reason string, now time.Time) (Expense, error) {
	reason = strings.TrimSpace(reason)
	if !expenseFits(0, amount) || reason == "" || !textOK(reason) {
		return Expense{}, fmt.Errorf("chi phí của ca: %w", ErrInvalidInput)
	}
	q := store.New(tx)
	if _, err := lockOpen(ctx, q, id); err != nil {
		return Expense{}, err
	}
	// Đã khóa ca nên tổng này không đổi tới khi commit.
	t, err := shiftTotals(ctx, q, id)
	if err != nil {
		return Expense{}, err
	}
	if !expenseFits(t.Expenses, amount) {
		return Expense{}, fmt.Errorf("chi phí của ca vượt trần: %w", ErrInvalidInput)
	}
	r, err := q.InsertExpense(ctx, store.InsertExpenseParams{
		TenantID: u.TenantID, ShiftID: id, SpentAt: now.UTC(), SpentBy: u.UserID, Amount: amount, Reason: reason,
	})
	if err != nil {
		return Expense{}, fmt.Errorf("ghi chi phí của ca: %w", err)
	}
	return expenseOf(r), nil
}

// CloseShift kết ca id: khóa dòng ca, tính lại các tổng rồi chép vào dòng ca. Ca đã kết → ErrShiftClosed; ExpectedCash khác
// số vừa tính → ErrShiftChanged; tiền lệch mà không ghi chú → ErrNoteRequired.
func CloseShift(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID, in CloseInput, now time.Time) (ClosedShift, error) {
	note := strings.TrimSpace(in.Note)
	if in.CountedCash < 0 || in.CountedCash > maxMoney || !textOK(note) {
		return ClosedShift{}, fmt.Errorf("kết ca: %w", ErrInvalidInput)
	}
	q := store.New(tx)
	s, err := lockOpen(ctx, q, id)
	if err != nil {
		return ClosedShift{}, err
	}
	t, err := shiftTotals(ctx, q, id)
	if err != nil {
		return ClosedShift{}, err
	}
	expected := t.ClosingCash(s.OpeningCash)
	if in.ExpectedCash != expected {
		return ClosedShift{}, fmt.Errorf("kết ca %s: %w", id, ErrShiftChanged)
	}
	if in.CountedCash != expected && note == "" {
		return ClosedShift{}, fmt.Errorf("kết ca %s: %w", id, ErrNoteRequired)
	}
	// Database giữ tới micro giây: cắt trước để câu trả lời khớp dòng đã lưu.
	at := now.UTC().Truncate(time.Microsecond)
	n, err := q.CloseShift(ctx, store.CloseShiftParams{
		ID: id, ClosedAt: at, ClosedBy: u.UserID, CountedCash: in.CountedCash, CloseNote: note, SaleCount: t.SaleCount,
		Revenue: t.Revenue, CashSales: t.CashSales, BankSales: t.BankSales, CashRefunds: t.CashRefunds,
		BankRefunds: t.BankRefunds, Expenses: t.Expenses,
	})
	if err != nil {
		return ClosedShift{}, fmt.Errorf("kết ca: %w", err)
	}
	if n != 1 {
		return ClosedShift{}, fmt.Errorf("kết ca %s: sửa %d dòng", id, n)
	}
	return ClosedShift{Shift: s, ClosedAt: at, Totals: t, CountedCash: in.CountedCash, Note: note}, nil
}

// ListClosed đọc một trang ca đã kết, mới nhất trước, kèm tổng của mọi ca khớp bộ lọc.
func ListClosed(ctx context.Context, tx pgx.Tx, f ClosedFilter) (ClosedPage, error) {
	var from, until *time.Time
	if f.From != nil {
		from = new(startOfDay(*f.From).UTC())
	}
	if f.To != nil {
		until = new(startOfDay(f.To.AddDate(0, 0, 1)).UTC())
	}
	p := store.ListClosedShiftsParams{ClosedFrom: from, ClosedUntil: until, Lim: int32(f.Limit) + 1} //nolint:gosec // API chặn limit tối đa 100
	if f.After != nil {
		p.AfterAt, p.AfterID = &f.After.CreatedAt, &f.After.ID
	}
	q := store.New(tx)
	rows, err := q.ListClosedShifts(ctx, p)
	if err != nil {
		return ClosedPage{}, fmt.Errorf("liệt kê ca đã kết: %w", err)
	}
	sum, err := q.SummarizeClosedShifts(ctx, store.SummarizeClosedShiftsParams{ClosedFrom: from, ClosedUntil: until})
	if err != nil {
		return ClosedPage{}, fmt.Errorf("cộng các ca đã kết: %w", err)
	}
	out := ClosedPage{
		Items: make([]ClosedShift, 0, len(rows)), ShiftCount: sum.ShiftCount, Variance: sum.Variance,
		Totals: Totals{
			SaleCount: sum.SaleCount, Revenue: sum.Revenue, CashSales: sum.CashSales, BankSales: sum.BankSales,
			CashRefunds: sum.CashRefunds, BankRefunds: sum.BankRefunds, Expenses: sum.Expenses,
		},
	}
	for _, r := range rows {
		if len(out.Items) == f.Limit {
			last := out.Items[f.Limit-1]
			out.Next = &customer.ListCursor{CreatedAt: last.ClosedAt, ID: last.Shift.ID}
			break
		}
		out.Items = append(out.Items, closedOf(r))
	}
	return out, nil
}

// lockOpen khóa dòng ca id tới hết transaction và trả ca khi còn mở. Lệnh ghi của quầy gọi trước mọi khóa khác.
func lockOpen(ctx context.Context, q *store.Queries, id uuid.UUID) (Shift, error) {
	r, err := q.LockShift(ctx, id)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return Shift{}, fmt.Errorf("ca %s: %w", id, ErrShiftNotFound)
	case err != nil:
		return Shift{}, fmt.Errorf("khóa ca: %w", err)
	case r.ClosedAt != nil:
		return Shift{}, fmt.Errorf("ca %s: %w", id, ErrShiftClosed)
	}
	return Shift{ID: r.ID, OpenedAt: r.OpenedAt, OpenedByName: r.OpenedByName, OpeningCash: r.OpeningCash}, nil
}

func shiftTotals(ctx context.Context, q *store.Queries, id uuid.UUID) (Totals, error) {
	r, err := q.ShiftTotals(ctx, id)
	if err != nil {
		return Totals{}, fmt.Errorf("cộng số của ca: %w", err)
	}
	return Totals(r), nil
}

func expenseOf(r store.InsertExpenseRow) Expense {
	return Expense{ID: r.ID, At: r.SpentAt, Amount: r.Amount, Reason: r.Reason, ByName: r.SpentByName}
}

// closedOf đổi một dòng ca đã kết; các cột của lần kết ca luôn có (CHECK shifts_closed_check).
func closedOf(r store.ListClosedShiftsRow) ClosedShift {
	return ClosedShift{
		Shift:    Shift{ID: r.ID, OpenedAt: r.OpenedAt, OpenedByName: r.OpenedByName, OpeningCash: r.OpeningCash},
		ClosedAt: *r.ClosedAt, CountedCash: r.CountedCash.Int64, Note: r.CloseNote.String,
		Totals: Totals{
			SaleCount: r.SaleCount.Int64, Revenue: r.Revenue.Int64, CashSales: r.CashSales.Int64, BankSales: r.BankSales.Int64,
			CashRefunds: r.CashRefunds.Int64, BankRefunds: r.BankRefunds.Int64, Expenses: r.Expenses.Int64,
		},
	}
}
