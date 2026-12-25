package affiliate

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/calc"
	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
)

type (
	// Rule là một quy tắc hoa hồng (một phiên bản).
	Rule = store.AffiliateCommissionRule
	// RuleRow là một dòng danh sách quy tắc.
	RuleRow = store.ListRulesRow
)

// RuleInput là quy tắc cần tạo. RuleKey khác rỗng: phiên bản mới của quy tắc đó (bản cũ hết hiệu lực khi bản mới có).
// Scope affiliate: AffiliateID (kèm ProductID hay CategoryID tùy chọn), ValidFrom/ValidTo là thời gian chiến dịch.
type RuleInput struct {
	RuleKey                            *uuid.UUID
	Name, Scope, Tier                  string
	AffiliateID, ProductID, CategoryID *uuid.UUID
	RateBP                             int
	ValidFrom, ValidTo                 *time.Time
}

// CreateRule lưu quy tắc nháp.
func (w Writer) CreateRule(ctx context.Context, tx pgx.Tx, in RuleInput, a Actor, now time.Time) (Rule, error) { //nolint:gocognit // một luật nghiệp vụ đọc liền từ trên xuống; tách hàm chỉ thêm tham số
	in.Name = strings.TrimSpace(in.Name)
	switch {
	case in.Name == "" || utf8.RuneCountInString(in.Name) > 120:
		return Rule{}, invalid("name")
	case in.RateBP < 0 || in.RateBP > 3000:
		return Rule{}, invalid("rateBp")
	case in.Tier != "" && !isTier(in.Tier):
		return Rule{}, invalid("tier")
	case in.ValidFrom != nil && in.ValidTo != nil && in.ValidTo.Before(*in.ValidFrom):
		return Rule{}, invalid("validTo")
	}
	one := func(ps ...*uuid.UUID) int {
		n := 0
		for _, p := range ps {
			if p != nil {
				n++
			}
		}
		return n
	}
	shapeOK := map[string]bool{
		calc.ScopeAffiliate: in.AffiliateID != nil && in.Tier == "" && one(in.ProductID, in.CategoryID) <= 1,
		calc.ScopeProduct:   in.AffiliateID == nil && one(in.ProductID, in.CategoryID) == 1,
		calc.ScopeTier:      in.Tier != "" && one(in.AffiliateID, in.ProductID, in.CategoryID) == 0,
		calc.ScopeDefault:   in.Tier == "" && one(in.AffiliateID, in.ProductID, in.CategoryID) == 0,
	}[in.Scope]
	if !shapeOK {
		return Rule{}, invalid("scope")
	}
	q := store.New(tx)
	key, version := uuid.New(), int32(1)
	if in.RuleKey != nil {
		olds, err := q.LockRuleVersions(ctx, *in.RuleKey)
		if err != nil {
			return Rule{}, fmt.Errorf("khóa các phiên bản quy tắc: %w", err)
		}
		if len(olds) == 0 {
			return Rule{}, ErrNotFound
		}
		key, version = *in.RuleKey, olds[len(olds)-1].RuleVersion+1
	}
	r, err := q.InsertRule(ctx, store.InsertRuleParams{
		RuleKey: key, RuleVersion: version, Name: in.Name, Scope: in.Scope, AffiliateID: in.AffiliateID,
		ProductID: in.ProductID, CategoryID: in.CategoryID, Tier: text(in.Tier), RateBp: int32(in.RateBP),
		ValidFrom: in.ValidFrom, ValidTo: in.ValidTo, CreatedBy: a.StaffID, Now: now,
	})
	if err != nil {
		return Rule{}, fmt.Errorf("lưu quy tắc: %w", err)
	}
	return r, w.signal(ctx, tx, a.TenantID)
}

// ApproveRule duyệt bản nháp: hiệu lực từ ValidFrom (rỗng: từ bây giờ), không hồi tố; bản cũ cùng rule_key đang hiệu lực
// hết hiệu lực từ lúc bản mới bắt đầu; bật duyệt hai người thì người tạo không tự duyệt.
func (w Writer) ApproveRule(ctx context.Context, tx pgx.Tx, id uuid.UUID, a Actor, now time.Time) (Rule, error) {
	q := store.New(tx)
	r, err := q.GetRule(ctx, id)
	if err := found(err, ErrNotFound, "đọc quy tắc"); err != nil {
		return Rule{}, err
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return Rule{}, err
	}
	if s.TwoPersonRules && r.CreatedBy == a.StaffID {
		return Rule{}, ErrSelfApproval
	}
	from := now
	if r.ValidFrom != nil {
		if r.ValidFrom.Before(now.Add(-time.Minute)) {
			return Rule{}, ErrRetroactiveRule
		}
		from = *r.ValidFrom
	}
	versions, err := q.LockRuleVersions(ctx, r.RuleKey)
	if err != nil {
		return Rule{}, fmt.Errorf("khóa các phiên bản quy tắc: %w", err)
	}
	for _, v := range versions {
		if v.ID != id && v.Status == "approved" {
			if err := q.EndRule(ctx, store.EndRuleParams{At: from, ID: v.ID}); err != nil {
				return Rule{}, fmt.Errorf("kết thúc bản cũ: %w", err)
			}
		}
	}
	out, err := q.ApproveRule(ctx, store.ApproveRuleParams{ValidFrom: from, By: a.StaffID, Now: now, ID: id})
	if err := found(err, ErrInvalidTransition, "duyệt quy tắc"); err != nil {
		return Rule{}, err
	}
	return out, w.signal(ctx, tx, a.TenantID)
}

// RetireRule ngừng quy tắc: đã duyệt thì hết hiệu lực từ bây giờ (đơn cũ giữ tỷ lệ cũ), nháp thì bỏ.
// Quy tắc mặc định đã duyệt không ngừng được khi chương trình đang Thử hay Mở (→ ErrDefaultRuleNeeded): món không khớp
// quy tắc nào sẽ không có hoa hồng. Muốn đổi mức mặc định thì tạo bản mới và duyệt (bản cũ tự hết hiệu lực).
func (w Writer) RetireRule(ctx context.Context, tx pgx.Tx, id uuid.UUID, a Actor, now time.Time) (Rule, error) {
	q := store.New(tx)
	cur, err := q.GetRule(ctx, id)
	if err := found(err, ErrNotFound, "đọc quy tắc"); err != nil {
		return Rule{}, err
	}
	if cur.Scope == calc.ScopeDefault && cur.Status == "approved" {
		s, _, err := LoadSettings(ctx, tx)
		if err != nil {
			return Rule{}, err
		}
		if s.Mode != ModeOff {
			return Rule{}, ErrDefaultRuleNeeded
		}
	}
	out, err := q.RetireRule(ctx, store.RetireRuleParams{Now: now, ID: id})
	if err := found(err, ErrNotFound, "ngừng quy tắc"); err != nil {
		return Rule{}, err
	}
	return out, w.signal(ctx, tx, a.TenantID)
}

// RuleName trả tên của đúng phiên bản quy tắc id (mỗi phiên bản một dòng).
func RuleName(ctx context.Context, tx pgx.Tx, id uuid.UUID) (string, error) {
	r, err := store.New(tx).GetRule(ctx, id)
	return r.Name, found(err, ErrNotFound, "đọc quy tắc")
}

// ListRules trả mọi quy tắc (nháp trước), kèm số đơn đã áp từ now − RecentDays.
func ListRules(ctx context.Context, tx pgx.Tx, now time.Time) ([]RuleRow, error) {
	rows, err := store.New(tx).ListRules(ctx, now.AddDate(0, 0, -RecentDays))
	if err != nil {
		return nil, fmt.Errorf("danh sách quy tắc: %w", err)
	}
	return rows, nil
}

func rulesAt(ctx context.Context, q *store.Queries, at time.Time) ([]calc.Rule, error) {
	rows, err := q.RulesAt(ctx, at)
	if err != nil {
		return nil, fmt.Errorf("đọc quy tắc hiệu lực: %w", err)
	}
	out := make([]calc.Rule, len(rows))
	for i, r := range rows {
		out[i] = calc.Rule{
			ID: r.ID, Scope: r.Scope, AffiliateID: r.AffiliateID, ProductID: r.ProductID, CategoryID: r.CategoryID,
			Tier: r.Tier.String, RateBP: int(r.RateBp), ValidFrom: *r.ValidFrom, ValidTo: r.ValidTo,
		}
	}
	return out, nil
}

// Preview trả quy tắc sẽ áp cho CTV mua biến thể variantID lúc at (ok false: không quy tắc nào).
func Preview(ctx context.Context, tx pgx.Tx, affiliateID, variantID uuid.UUID, at time.Time) (Rule, bool, error) {
	q := store.New(tx)
	f, err := q.GetAffiliate(ctx, affiliateID)
	if err := found(err, ErrNotFound, "đọc CTV"); err != nil {
		return Rule{}, false, err
	}
	vp, err := q.VariantProducts(ctx, []uuid.UUID{variantID})
	if err != nil || len(vp) == 0 {
		return Rule{}, false, found(errors.Join(err, pgx.ErrNoRows), ErrNotFound, "đọc biến thể")
	}
	rules, err := rulesAt(ctx, q, at)
	if err != nil {
		return Rule{}, false, err
	}
	r, ok := calc.PickRule(rules, calc.Target{AffiliateID: f.ID, ProductID: vp[0].ProductID, CategoryID: vp[0].CategoryID, Tier: f.Tier, At: at})
	if !ok {
		return Rule{}, false, nil
	}
	full, err := q.GetRule(ctx, r.ID)
	if err != nil {
		return Rule{}, false, fmt.Errorf("đọc quy tắc: %w", err)
	}
	return full, true, nil
}
