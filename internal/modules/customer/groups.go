package customer

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/customer/internal/store"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Nhóm khách (docs/plan/cham-soc-khach.md, việc 6, 7): nhãn có quy tắc, kèm mức giảm mặc định khi tặng mã. Khách của nhóm
// là khách gốc đạt mọi điều kiện, cộng khách nhân viên gắn nhãn tay. Số khách luôn tính lại theo điều kiện; dòng gắn nhãn
// do việc nền áp ngay sau khi lưu.

// Kiểu mức giảm mặc định của nhóm (CHECK customer_tag_rules.gift_kind). GiftPercent: phần trăm nguyên; GiftAmount: đồng.
const (
	GiftPercent = "percent"
	GiftAmount  = "amount"
)

// CareKeyVIP là khóa của nhóm mà kịch bản "VIP lâu chưa mua" dùng.
const CareKeyVIP = "vip"

const (
	maxGiftPercent = 50
	minGiftAmount  = 1000
	maxGiftAmount  = 999_999_999
	groupColor     = "blue"
	// maxIdleDays: số ngày chưa mua lớn hơn thì tính như chừng này, để mốc thời gian không tràn.
	maxIdleDays = 36500
)

// CareGroup là một nhóm khách. RevenueBp: phần của nhóm trong tổng chi của mọi khách, phần vạn. Key khác rỗng khi có kịch
// bản dùng nhóm này.
type CareGroup struct {
	TagRule

	Name      string
	GiftKind  string
	GiftValue int64
	NoGift    bool
	Key       string
	Customers int64
	RevenueBp int64
}

// CareGroupInput là nội dung lưu một nhóm. ID nil: thêm nhóm; có thì Version phải khớp.
type CareGroupInput struct {
	ID         *uuid.UUID
	Version    int64
	Name       string
	Enabled    bool
	Conditions []TagCondition
	GiftKind   string
	GiftValue  int64
}

// GroupMember là một khách của nhóm lúc tặng mã. Phones: SĐT chuẩn hóa của cả nhóm hồ sơ, thêm trước đứng trước.
type GroupMember struct {
	ID                  uuid.UUID
	Phones              []logging.Phone
	DoNotContact, NoAds bool
}

type bound struct{ lo, hi int64 }

func (b *bound) add(op string, v int64) {
	if op == OpGte {
		b.lo = max(b.lo, v)
		return
	}
	b.hi = min(b.hi, v)
}

// boundsOf gộp điều kiện thành cận của từng chỉ số. Số ngày chưa mua đổi sang mốc đơn cuối, cùng nghĩa với Stats.value: tròn
// xuống ngày, đơn cuối ở tương lai là 0 ngày, khách chưa có đơn thì không đạt.
func boundsOf(conds []TagCondition, now time.Time) store.CareGroupTotalsParams {
	b := map[string]*bound{}
	for _, f := range []string{
		FieldOrderCount, FieldDeliveredCount, FieldReturnedCount, FieldTotalSpent, FieldReturnRateBP, FieldDaysSinceLastOrder,
	} {
		b[f] = &bound{hi: math.MaxInt64}
	}
	idle := false
	for _, c := range conds {
		b[c.Field].add(c.Op, c.Value)
		idle = idle || c.Field == FieldDaysSinceLastOrder
	}
	p := store.CareGroupTotalsParams{
		OrdersLo: b[FieldOrderCount].lo, OrdersHi: b[FieldOrderCount].hi,
		DeliveredLo: b[FieldDeliveredCount].lo, DeliveredHi: b[FieldDeliveredCount].hi,
		ReturnedLo: b[FieldReturnedCount].lo, ReturnedHi: b[FieldReturnedCount].hi,
		SpentLo: b[FieldTotalSpent].lo, SpentHi: b[FieldTotalSpent].hi,
		RateLo: b[FieldReturnRateBP].lo, RateHi: b[FieldReturnRateBP].hi,
	}
	if !idle {
		return p
	}
	d := b[FieldDaysSinceLastOrder]
	// Mốc xa về trước: chỉ còn nghĩa "đã có đơn".
	p.LastOrderAfter = pgtype.Timestamptz{Time: now.Add(-time.Duration(min(d.hi, maxIdleDays)+1) * day), Valid: true}
	if d.lo > 0 {
		p.LastOrderTo = pgtype.Timestamptz{Time: now.Add(-time.Duration(min(d.lo, maxIdleDays)) * day), Valid: true}
	}
	return p
}

// PreviewCareGroup đếm khách đạt các điều kiện conds; id khác nil thì cộng khách gắn nhãn tay của nhóm đó.
func PreviewCareGroup(ctx context.Context, tx pgx.Tx, conds []TagCondition, id *uuid.UUID, now time.Time) (int64, error) {
	if err := validRule(conds); err != nil {
		return 0, err
	}
	n, _, err := groupTotals(ctx, tx, conds, id, now)
	return n, err
}

func groupTotals(ctx context.Context, tx pgx.Tx, conds []TagCondition, id *uuid.UUID, now time.Time) (customers, spent int64, err error) {
	p := boundsOf(conds, now)
	p.TagID = db.NullUUID(id)
	r, err := store.New(tx).CareGroupTotals(ctx, p)
	if err != nil {
		return 0, 0, fmt.Errorf("đếm khách của nhóm: %w", err)
	}
	return r.Customers, r.Spent, nil
}

// ListCareGroups trả mọi nhóm khách theo lúc tạo, kèm số khách và phần doanh số tính lúc now (nhóm tắt: nếu bật).
func ListCareGroups(ctx context.Context, tx pgx.Tx, now time.Time) ([]CareGroup, error) {
	return careGroups(ctx, tx, nil, now)
}

// GetCareGroup trả một nhóm; không có (hay nhãn chưa có quy tắc) → ErrNotFound.
func GetCareGroup(ctx context.Context, tx pgx.Tx, id uuid.UUID, now time.Time) (CareGroup, error) {
	list, err := careGroups(ctx, tx, &id, now)
	if err != nil {
		return CareGroup{}, err
	}
	if len(list) == 0 {
		return CareGroup{}, ErrNotFound
	}
	return list[0], nil
}

func careGroups(ctx context.Context, tx pgx.Tx, id *uuid.UUID, now time.Time) ([]CareGroup, error) {
	q := store.New(tx)
	rows, err := q.ListCareGroups(ctx, db.NullUUID(id))
	if err != nil {
		return nil, fmt.Errorf("đọc nhóm khách: %w", err)
	}
	all, err := q.TotalSpentOfAll(ctx)
	if err != nil {
		return nil, fmt.Errorf("đọc tổng chi của mọi khách: %w", err)
	}
	out := make([]CareGroup, 0, len(rows))
	for _, r := range rows {
		rule, err := ruleOf(r.ID, r.Conditions, r.Enabled, r.Version)
		if err != nil {
			return nil, err
		}
		g := CareGroup{
			TagRule: rule, Name: r.Name, GiftKind: r.GiftKind, GiftValue: r.GiftValue, NoGift: r.NoGift, Key: r.CareKey,
		}
		var spent int64
		if g.Customers, spent, err = groupTotals(ctx, tx, rule.Conditions, &r.ID, now); err != nil {
			return nil, err
		}
		if all > 0 { // tổng chi thật cách xa ngưỡng tràn (900 nghìn tỷ đồng)
			g.RevenueBp = spent * 10000 / all
		}
		out = append(out, g)
	}
	return out, nil
}

// CareKeyGroup trả nhóm mà kịch bản key dùng; ok false khi shop chưa có nhóm đó.
func CareKeyGroup(ctx context.Context, tx pgx.Tx, key string) (id uuid.UUID, enabled, ok bool, err error) {
	rows, err := store.New(tx).ListCareGroups(ctx, pgtype.UUID{})
	if err != nil {
		return uuid.Nil, false, false, fmt.Errorf("đọc nhóm của kịch bản: %w", err)
	}
	for _, r := range rows {
		if r.CareKey == key {
			return r.ID, r.Enabled, true, nil
		}
	}
	return uuid.Nil, false, false, nil
}

func validGift(kind string, value int64) error {
	ok := (kind == GiftPercent && value >= 1 && value <= maxGiftPercent) ||
		(kind == GiftAmount && value >= minGiftAmount && value <= maxGiftAmount)
	if !ok {
		return ErrInvalidTagRule
	}
	return nil
}

// SaveCareGroup thêm hay sửa một nhóm: tên nhãn, quy tắc, mức giảm, rồi xếp việc nền áp quy tắc cho mọi khách. Trùng tên →
// ErrTagNameTaken; Version cũ → ErrVersionConflict; điều kiện, mức giảm sai → ErrInvalidTagRule. Nhóm mới tên VIP thành nhóm
// của kịch bản VIP nếu chưa có.
func (w Writer) SaveCareGroup(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, in CareGroupInput, a Actor, now time.Time,
) (CareGroup, error) {
	if err := validGift(in.GiftKind, in.GiftValue); err != nil {
		return CareGroup{}, err
	}
	if err := validRule(in.Conditions); err != nil {
		return CareGroup{}, err
	}
	q := store.New(tx)
	rule := TagRuleInput{Enabled: in.Enabled, Conditions: in.Conditions}
	var id uuid.UUID
	if in.ID == nil {
		t, err := w.CreateTag(ctx, tx, in.Name, groupColor, a, now)
		if err != nil {
			return CareGroup{}, err
		}
		id = t.ID
	} else {
		id, rule.Version = *in.ID, &in.Version
		if err := w.renameGroup(ctx, tx, id, in.Name, a, now); err != nil {
			return CareGroup{}, err
		}
	}
	if _, err := w.PutTagRule(ctx, tx, id, rule, a, now); err != nil {
		return CareGroup{}, err
	}
	if err := q.SetCareGroupGift(ctx, store.SetCareGroupGiftParams{GiftKind: in.GiftKind, GiftValue: in.GiftValue, TagID: id}); err != nil {
		return CareGroup{}, fmt.Errorf("ghi mức giảm của nhóm: %w", err)
	}
	if in.ID == nil && strings.EqualFold(strings.TrimSpace(in.Name), CareKeyVIP) {
		if err := q.SetCareKey(ctx, store.SetCareKeyParams{CareKey: CareKeyVIP, TagID: id}); err != nil {
			return CareGroup{}, fmt.Errorf("gắn nhóm cho kịch bản: %w", err)
		}
	}
	if err := w.applyRulesSoon(ctx, tx, tenantID, now); err != nil {
		return CareGroup{}, err
	}
	return GetCareGroup(ctx, tx, id, now)
}

// renameGroup đổi tên nhãn của nhóm khi khác tên cũ. Khóa dòng nhãn trước quy tắc, cùng thứ tự với DeleteTag.
func (w Writer) renameGroup(ctx context.Context, tx pgx.Tx, id uuid.UUID, name string, a Actor, now time.Time) error {
	q := store.New(tx)
	if _, err := q.LockTagForUpdate(ctx, id); errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	} else if err != nil {
		return fmt.Errorf("khóa nhãn khách: %w", err)
	}
	cur, err := q.GetTag(ctx, id)
	if err != nil {
		return fmt.Errorf("đọc nhãn khách: %w", err)
	}
	name = strings.TrimSpace(name)
	if name == cur.Name {
		return nil
	}
	_, err = w.UpdateTag(ctx, tx, id, cur.Version, &name, nil, a, now)
	return err
}

// applyRulesSoon xếp ngay việc áp quy tắc cho mọi khách, như một kỳ của lịch đêm.
func (w Writer) applyRulesSoon(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, now time.Time) error {
	if err := w.check(); err != nil {
		return err
	}
	if _, _, err := w.Queue.Enqueue(ctx, tx, tagRulesKind(), queue.NewJob{
		TenantID: &tenantID, Payload: nightlyPayload{Slot: now.UTC()},
		DedupeKey: TagRulesNightlySchedule + ":save:" + uuid.NewString(),
	}); err != nil {
		return fmt.Errorf("xếp việc áp quy tắc nhóm khách: %w", err)
	}
	return nil
}

// CareGroupMembers trả khách đang thuộc nhóm g theo điều kiện lúc now, theo mã tăng dần. SĐT không chuẩn hóa được thì bỏ.
func CareGroupMembers(ctx context.Context, tx pgx.Tx, g CareGroup, now time.Time) ([]GroupMember, error) {
	p := boundsOf(g.Conditions, now)
	p.TagID = db.NullUUID(&g.TagID)
	rows, err := store.New(tx).CareGroupMembers(ctx, store.CareGroupMembersParams(p))
	if err != nil {
		return nil, fmt.Errorf("đọc khách của nhóm: %w", err)
	}
	out := make([]GroupMember, 0, len(rows))
	for _, r := range rows {
		m := GroupMember{ID: r.ID, DoNotContact: r.DoNotContact, NoAds: r.NoAds}
		for _, raw := range r.Phones {
			if n, err := NormalizePhone(raw); err == nil {
				m.Phones = append(m.Phones, n)
			}
		}
		out = append(out, m)
	}
	return out, nil
}

// EnsureCareGroups tạo năm nhóm khách gợi ý, tắt sẵn, cho tenant của tx; chạy lại được. Chỉ chuỗi chủ bảng gọi được.
func EnsureCareGroups(ctx context.Context, tx pgx.Tx) error {
	if err := store.New(tx).SeedCareGroups(ctx); err != nil {
		return fmt.Errorf("tạo nhóm khách gợi ý: %w", err)
	}
	return nil
}
