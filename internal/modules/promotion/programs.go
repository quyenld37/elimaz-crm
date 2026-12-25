package promotion

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/promotion/internal/store"
)

// Loại dòng của danh sách chương trình.
const (
	ProgramCoupon = "coupon" // một mã lẻ, không thuộc đợt nào
	ProgramBatch  = "batch"  // một đợt nhiều mã
)

// Trạng thái của từng mã trong đợt, như màn Danh sách coupon của Nhanh. Trùng thì lấy cái đứng trước: tắt → hết lượt →
// đã tặng → mới.
const (
	CodeCancelled = "cancelled"
	CodeUsed      = "used"
	CodeGiven     = "given"
	CodeNew       = "new"
)

// CodeState là trạng thái của mã; cùng luật với bộ lọc code_state của câu ListCoupons.
func (c Coupon) CodeState() string {
	switch {
	case c.Status == StatusDisabled:
		return CodeCancelled
	case c.MaxUses != nil && c.UsedCount >= *c.MaxUses:
		return CodeUsed
	case c.GivenAt != nil:
		return CodeGiven
	}
	return CodeNew
}

// Program là một dòng của danh sách chương trình: một mã lẻ hoặc một đợt. Thứ tự trường là thứ tự cột của
// programListSQL.
type Program struct {
	Kind         string
	ID           uuid.UUID
	Name         string
	Code         string // rỗng với đợt
	Prefix       string
	Purpose      string // PurposeManual, PurposeBirthday, PurposeImported
	DiscountKind string
	Value        int64
	MaxDiscount  *int64
	MinSubtotal  int64
	MaxUses      *int32 // số lần dùng của mỗi mã; nil: không giới hạn
	ValidFrom    time.Time
	ValidTo      time.Time
	Status       string
	Version      int64
	CreatedAt    time.Time
	State        string // CouponStateRunning, CouponStateUpcoming, CouponStateDisabled, CouponStateEnded
	Quantity     int64  // số mã đang có
	UsedCount    int64  // tổng lượt đã dùng của mọi mã
	GivenCount   int64  // số mã đã trao cho khách
	CodeLength   int    // mã dài nhất
	TotalUses    *int64 // tổng lượt của mọi mã; nil: có mã không giới hạn
}

// RemainingUses là số lượt còn lại của mọi mã; nil: không giới hạn.
func (p Program) RemainingUses() *int64 {
	if p.TotalUses == nil {
		return nil
	}
	return new(*p.TotalUses - p.UsedCount)
}

// NearlyUsedUp báo chương trình đang chạy còn dưới 10% tổng lượt.
func (p Program) NearlyUsedUp() bool {
	left := p.RemainingUses()
	return p.State == CouponStateRunning && left != nil && *left*10 < *p.TotalUses
}

// ProgramFilter lọc danh sách chương trình; ô rỗng là không lọc, mọi ô là "và". State: một trong bốn tab. Q tìm trong
// tên, không phân biệt dấu và hoa thường. Code: đầu mã (mã lẻ hay một mã trong đợt) hoặc đúng ID. ActiveFrom, ActiveTo:
// có hiệu lực lúc nào đó trong [ActiveFrom, ActiveTo). Cursor: con trỏ trang trước trả về. Limit ngoài 1–100 lấy 50.
type ProgramFilter struct {
	State, Q, Code       string
	ActiveFrom, ActiveTo *time.Time
	Cursor               string
	Limit                int
	Now                  time.Time
}

// ProgramCounts là số chương trình của từng tab; Running + Upcoming + Disabled + Ended = All.
type ProgramCounts struct{ All, Running, Upcoming, Disabled, Ended int }

// ProgramDetail là một chương trình kèm phần chỉ màn chi tiết cần.
type ProgramDetail struct {
	Program
	// LockedAfterUse: từng có lượt dùng, kể cả đã trả; chỉ còn sửa được tên, hạn cuối, số lần dùng, trạng thái.
	LockedAfterUse bool
	// Orders: đơn của mọi lượt còn hiệu lực. Doanh số do bên gọi cộng (promotion không đọc đơn).
	Orders []uuid.UUID
}

func programStates() []string {
	return []string{CouponStateRunning, CouponStateUpcoming, CouponStateDisabled, CouponStateEnded}
}

// ListPrograms trả một trang mã lẻ và đợt mã trong cùng một danh sách, tạo mới nhất trước, và con trỏ trang sau (rỗng khi
// hết). State lạ, con trỏ sai → ErrInvalidInput. Chạy trong tenancy.WithTenant.
func ListPrograms(ctx context.Context, tx pgx.Tx, f ProgramFilter) ([]Program, string, error) {
	if f.State != "" && !slices.Contains(programStates(), f.State) {
		return nil, "", fmt.Errorf("tab chương trình %q: %w", f.State, ErrInvalidInput)
	}
	sql, args, err := programListSQL(f)
	if err != nil {
		return nil, "", err
	}
	ps, err := queryPrograms(ctx, tx, sql, args)
	if err != nil {
		return nil, "", err
	}
	if limit := pageLimit(f.Limit); len(ps) > limit {
		ps = ps[:limit]
		return ps, programCursor(ps[limit-1]), nil
	}
	return ps, "", nil
}

// GetProgram đọc chương trình id loại kind lúc now; không có, hay mã nằm trong một đợt → ErrNotFound.
func GetProgram(ctx context.Context, tx pgx.Tx, kind string, id uuid.UUID, now time.Time) (ProgramDetail, error) {
	sql, args := programOneSQL(kind, id, now)
	ps, err := queryPrograms(ctx, tx, sql, args)
	if err != nil {
		return ProgramDetail{}, err
	}
	if len(ps) == 0 {
		return ProgramDetail{}, ErrNotFound
	}
	d := ProgramDetail{Program: ps[0], LockedAfterUse: ps[0].UsedCount > 0}
	q := store.New(tx)
	if !d.LockedAfterUse {
		used := q.HasRedemptions
		if kind == ProgramBatch {
			used = q.BatchHasUses
		}
		if d.LockedAfterUse, err = used(ctx, id); err != nil {
			return ProgramDetail{}, fmt.Errorf("đọc lượt dùng của chương trình: %w", err)
		}
	}
	if d.Orders, err = q.ProgramOrders(ctx, id); err != nil {
		return ProgramDetail{}, fmt.Errorf("đọc đơn của chương trình: %w", err)
	}
	return d, nil
}
