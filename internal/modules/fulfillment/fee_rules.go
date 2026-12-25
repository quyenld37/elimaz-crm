package fulfillment

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
)

// Bảng phí ship báo khách (plan cai-dat-may-chu, CD-2): mỗi dòng là một mức phí kèm điều kiện, PickFee (fee_pick.go) chọn
// một dòng để gợi ý phí lúc lên đơn. Đơn lưu phí người dùng gửi, không trỏ về bảng này: sửa, xóa dòng không đổi đơn cũ.

// Trần của bảng phí ship.
const (
	maxFeeRules        = 100
	maxFeeRuleName     = 100
	maxFeeRulePriority = 30
	maxCustomerFee     = 10_000_000
	maxFeeRuleCodes    = 1000 // số tỉnh, số xã của một dòng
)

// Lỗi của bảng phí ship báo khách. Dòng sai luật là *SettingOutOfRangeError; version cũ là ErrVersionConflict.
var (
	// ErrFeeRuleNotFound: không có dòng phí (hay tenant khác), hoặc đã xóa.
	ErrFeeRuleNotFound = errors.New("fulfillment: không có dòng phí ship")
	// ErrFeeRuleLimit: shop đã có đủ 100 dòng phí.
	ErrFeeRuleLimit = errors.New("fulfillment: đã đủ số dòng phí ship")
	// ErrVariantNotFound: món hỏi phí không có trong shop (hay của tenant, người bán khác).
	ErrVariantNotFound = errors.New("fulfillment: không có biến thể")
	// ErrFeeLinesInvalid: số dòng món hay số lượng ngoài khoảng của một đơn.
	ErrFeeLinesInvalid = errors.New("fulfillment: danh sách món không hợp lệ")
)

// adminCodePattern: dạng mã tỉnh, xã của danh mục (customer.admin_units).
var adminCodePattern = regexp.MustCompile(`^[0-9A-Za-z]{1,16}$`)

// FeeRuleInput là phần người dùng nhập của một dòng phí. Ngày là ngày lịch giờ Việt Nam. Cận nil, danh sách mã rỗng: không
// đặt điều kiện đó. ProvinceCodes và WardCodes là một điều kiện địa chỉ: đơn khớp một tỉnh hoặc một xã trong đó.
type FeeRuleInput struct {
	Name                     string
	Priority                 int32 // 1–30, 1 là cao nhất
	Active                   bool
	StartsOn                 time.Time
	EndsOn                   *time.Time
	ValueFrom, ValueTo       *int64 // đồng
	QtyFrom, QtyTo           *int32
	WeightFrom, WeightTo     *int32 // gam
	ProvinceCodes, WardCodes []string
	Fee                      int64 // đồng; 0 là miễn phí
}

// FeeRule là một dòng phí đang lưu.
type FeeRule struct {
	ID uuid.UUID
	FeeRuleInput
	Version   int64
	CreatedAt time.Time
}

// Validate kiểm luật của dòng phí; sai → *SettingOutOfRangeError của ô đầu tiên (tên JSON).
func (in FeeRuleInput) Validate() error {
	name := strings.TrimSpace(in.Name)
	for _, f := range []struct {
		field string
		ok    bool
	}{
		{"name", name != "" && utf8.RuneCountInString(name) <= maxFeeRuleName},
		{"priority", in.Priority >= 1 && in.Priority <= maxFeeRulePriority},
		{"startsOn", !in.StartsOn.IsZero()},
		{"endsOn", in.EndsOn == nil || civilDay(in.StartsOn) <= civilDay(*in.EndsOn)},
		{"valueFrom", notNegative(in.ValueFrom)},
		{"valueTo", notNegative(in.ValueTo) && ordered(in.ValueFrom, in.ValueTo)},
		{"qtyFrom", notNegative(in.QtyFrom)},
		{"qtyTo", notNegative(in.QtyTo) && ordered(in.QtyFrom, in.QtyTo)},
		{"weightFrom", notNegative(in.WeightFrom)},
		{"weightTo", notNegative(in.WeightTo) && ordered(in.WeightFrom, in.WeightTo)},
		{"provinceCodes", validAdminCodes(in.ProvinceCodes)},
		{"wardCodes", validAdminCodes(in.WardCodes)},
		{"fee", in.Fee >= 0 && in.Fee <= maxCustomerFee},
	} {
		if !f.ok {
			return &SettingOutOfRangeError{Field: f.field}
		}
	}
	return nil
}

func notNegative[T int32 | int64](v *T) bool { return v == nil || *v >= 0 }

func ordered[T int32 | int64](from, to *T) bool { return from == nil || to == nil || *from <= *to }

func validAdminCodes(codes []string) bool {
	return len(codes) <= maxFeeRuleCodes &&
		!slices.ContainsFunc(codes, func(c string) bool { return !adminCodePattern.MatchString(c) })
}

// AuditFields là phần trước/sau của dòng audit khi thêm, sửa, xóa dòng phí (không dữ liệu cá nhân).
func (in FeeRuleInput) AuditFields() map[string]any {
	var ends any
	if in.EndsOn != nil {
		ends = in.EndsOn.Format(time.DateOnly)
	}
	return map[string]any{
		"name": in.Name, "priority": in.Priority, "active": in.Active, "fee": in.Fee,
		"startsOn": in.StartsOn.Format(time.DateOnly), "endsOn": ends, "valueFrom": in.ValueFrom, "valueTo": in.ValueTo,
		"qtyFrom": in.QtyFrom, "qtyTo": in.QtyTo, "weightFrom": in.WeightFrom, "weightTo": in.WeightTo,
		"provinceCodes": in.ProvinceCodes, "wardCodes": in.WardCodes,
	}
}

// ListFeeRules đọc mọi dòng phí chưa xóa của tenant trong tx, theo thứ tự được chọn.
func ListFeeRules(ctx context.Context, tx pgx.Tx) ([]FeeRule, error) {
	rows, err := store.New(tx).ListFeeRules(ctx)
	if err != nil {
		return nil, fmt.Errorf("đọc bảng phí ship: %w", err)
	}
	out := make([]FeeRule, len(rows))
	for i, r := range rows {
		out[i] = feeRuleOf(r)
	}
	return out, nil
}

// FeeRuleWardNames tra tên các xã trong rules theo mã (danh mục customer.admin_units_v), để hiện; mã không còn trong danh mục
// thì không có trong kết quả.
func FeeRuleWardNames(ctx context.Context, tx pgx.Tx, rules ...FeeRule) (map[string]string, error) {
	codes := []string{}
	for _, r := range rules {
		codes = append(codes, r.WardCodes...)
	}
	out := map[string]string{}
	if len(codes) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).FeeRuleWardNames(ctx, uniqueCodes(codes))
	if err != nil {
		return nil, fmt.Errorf("đọc tên xã của bảng phí ship: %w", err)
	}
	for _, r := range rows {
		out[r.Code] = r.Name
	}
	return out, nil
}

// CreateFeeRule kiểm in rồi thêm một dòng phí trong tx của bên gọi. Đã đủ 100 dòng → ErrFeeRuleLimit (khóa tư vấn theo
// tenant, nên hai người cùng thêm không vượt trần). Audit do bên gọi ghi, như mọi hàm ghi dưới đây.
func CreateFeeRule(ctx context.Context, tx pgx.Tx, a Actor, in FeeRuleInput) (FeeRule, error) {
	if err := in.Validate(); err != nil {
		return FeeRule{}, err
	}
	q := store.New(tx)
	if err := q.LockFeeRuleLimit(ctx); err != nil {
		return FeeRule{}, fmt.Errorf("khóa bảng phí ship: %w", err)
	}
	n, err := q.CountFeeRules(ctx)
	if err != nil {
		return FeeRule{}, fmt.Errorf("đếm dòng phí ship: %w", err)
	}
	if n >= maxFeeRules {
		return FeeRule{}, ErrFeeRuleLimit
	}
	p := feeRuleColumns(in)
	p.TenantID, p.CreatedBy = a.TenantID, pgtype.UUID{Bytes: a.UserID, Valid: a.UserID != uuid.Nil}
	r, err := q.InsertFeeRule(ctx, p)
	if err != nil {
		return FeeRule{}, fmt.Errorf("thêm dòng phí ship: %w", err)
	}
	return feeRuleOf(r), nil
}

// UpdateFeeRule kiểm in rồi thay cả dòng id khi version còn khớp, trong tx của bên gọi; trả dòng trước và sau. Không có →
// ErrFeeRuleNotFound; version lệch → ErrVersionConflict.
func UpdateFeeRule(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, in FeeRuleInput) (before, after FeeRule, err error) {
	if err := in.Validate(); err != nil {
		return FeeRule{}, FeeRule{}, err
	}
	q := store.New(tx)
	if before, err = lockFeeRule(ctx, q, id, version); err != nil {
		return FeeRule{}, FeeRule{}, err
	}
	p := feeRuleColumns(in)
	r, err := q.UpdateFeeRule(ctx, store.UpdateFeeRuleParams{
		ID: id, Name: p.Name, Priority: p.Priority, Active: p.Active, StartsOn: p.StartsOn, EndsOn: p.EndsOn,
		ValueFrom: p.ValueFrom, ValueTo: p.ValueTo, QtyFrom: p.QtyFrom, QtyTo: p.QtyTo,
		WeightFrom: p.WeightFrom, WeightTo: p.WeightTo, ProvinceCodes: p.ProvinceCodes, WardCodes: p.WardCodes, Fee: p.Fee,
	})
	if err != nil {
		return FeeRule{}, FeeRule{}, fmt.Errorf("sửa dòng phí ship: %w", err)
	}
	return before, feeRuleOf(r), nil
}

// DeleteFeeRule xóa mềm dòng id khi version còn khớp, trong tx của bên gọi; trả dòng vừa xóa. Lỗi như UpdateFeeRule.
func DeleteFeeRule(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64) (FeeRule, error) {
	q := store.New(tx)
	before, err := lockFeeRule(ctx, q, id, version)
	if err != nil {
		return FeeRule{}, err
	}
	if err := q.DeleteFeeRule(ctx, id); err != nil {
		return FeeRule{}, fmt.Errorf("xóa dòng phí ship: %w", err)
	}
	return before, nil
}

func lockFeeRule(ctx context.Context, q *store.Queries, id uuid.UUID, version int64) (FeeRule, error) {
	r, err := q.LockFeeRule(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return FeeRule{}, ErrFeeRuleNotFound
	}
	if err != nil {
		return FeeRule{}, fmt.Errorf("khóa dòng phí ship: %w", err)
	}
	if r.Version != version {
		return FeeRule{}, ErrVersionConflict
	}
	return feeRuleOf(r), nil
}

// feeRuleColumns đổi in (đã Validate) sang cột của bảng; TenantID, CreatedBy do đường thêm dòng điền.
func feeRuleColumns(in FeeRuleInput) store.InsertFeeRuleParams {
	return store.InsertFeeRuleParams{
		Name: strings.TrimSpace(in.Name), Priority: int16(in.Priority), Active: in.Active, //nolint:gosec // Validate: 1–30
		StartsOn: dateOf(&in.StartsOn), EndsOn: dateOf(in.EndsOn),
		ValueFrom: int8Of(in.ValueFrom), ValueTo: int8Of(in.ValueTo), QtyFrom: int4Of(in.QtyFrom), QtyTo: int4Of(in.QtyTo),
		WeightFrom: int4Of(in.WeightFrom), WeightTo: int4Of(in.WeightTo),
		ProvinceCodes: uniqueCodes(in.ProvinceCodes), WardCodes: uniqueCodes(in.WardCodes), Fee: in.Fee,
	}
}

func feeRuleOf(r store.FulfillmentCustomerFeeRule) FeeRule {
	out := FeeRule{ID: r.ID, Version: r.Version, CreatedAt: r.CreatedAt, FeeRuleInput: FeeRuleInput{
		Name: r.Name, Priority: int32(r.Priority), Active: r.Active, StartsOn: r.StartsOn.Time,
		ValueFrom: int8Ptr(r.ValueFrom), ValueTo: int8Ptr(r.ValueTo), QtyFrom: int4Ptr(r.QtyFrom), QtyTo: int4Ptr(r.QtyTo),
		WeightFrom: int4Ptr(r.WeightFrom), WeightTo: int4Ptr(r.WeightTo),
		ProvinceCodes: r.ProvinceCodes, WardCodes: r.WardCodes, Fee: r.Fee,
	}}
	if r.EndsOn.Valid {
		out.EndsOn = &r.EndsOn.Time
	}
	return out
}

// uniqueCodes bỏ mã trùng, xếp tăng dần; không bao giờ nil (cột NOT NULL).
func uniqueCodes(codes []string) []string {
	out := append([]string{}, codes...)
	slices.Sort(out)
	return slices.Compact(out)
}

func dateOf(t *time.Time) pgtype.Date {
	if t == nil {
		return pgtype.Date{}
	}
	y, m, d := t.Date()
	return pgtype.Date{Time: time.Date(y, m, d, 0, 0, 0, 0, time.UTC), Valid: true}
}

func int8Of(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}

func int4Of(v *int32) pgtype.Int4 {
	if v == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: *v, Valid: true}
}

func int4Ptr(v pgtype.Int4) *int32 {
	if !v.Valid {
		return nil
	}
	return &v.Int32
}
