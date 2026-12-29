package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Nhóm khách và tặng mã theo nhóm (docs/plan/cham-soc-khach.md, việc 6, 7).

func (h *handler) customerWriter() customer.Writer {
	return customer.Writer{Events: h.d.Events, Queue: queue.NewQueue(), Realtime: h.d.Realtime}
}

func careStaff(ctx context.Context, u identity.AuthUser) customer.Actor {
	return customer.Actor{Type: customer.ActorStaff, ID: u.UserID, RequestID: RequestID(ctx)}
}

// ListCareGroups (GET /api/v1/care/groups).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCareGroups(ctx context.Context) (gen.ListCareGroupsRes, error) {
	return careRead(ctx, h, "nhóm khách", func(tx pgx.Tx, _ identity.AuthUser) (*gen.CareGroupList, error) {
		list, err := customer.ListCareGroups(ctx, tx, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		vip, err := conversation.CareVIPRuleOn(ctx, tx)
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		out := &gen.CareGroupList{Items: make([]gen.CareGroup, 0, len(list))}
		for _, g := range list {
			out.Items = append(out.Items, careGroupOut(g, vip))
		}
		return out, nil
	})
}

func careGroupOut(g customer.CareGroup, vipRuleOn bool) gen.CareGroup {
	out := gen.CareGroup{
		ID: g.TagID, Name: g.Name, Enabled: g.Enabled, Version: g.Version, CustomerCount: g.Customers, RevenueBp: g.RevenueBp,
		Conditions: make([]gen.TagCondition, 0, len(g.Conditions)),
		Discount:   gen.CareDiscount{Kind: gen.CareDiscountKind(g.GiftKind), Value: g.GiftValue},
	}
	for _, c := range g.Conditions {
		out.Conditions = append(out.Conditions, gen.TagCondition{
			Field: gen.TagConditionField(c.Field), Op: gen.TagConditionOp(c.Op), Value: c.Value,
		})
	}
	if g.NoGift {
		out.NoGift = gen.NewOptBool(true)
	}
	if g.Key == customer.CareKeyVIP && vipRuleOn {
		out.UsedBy = gen.NewOptCareRuleKey(gen.CareRuleKeyVip)
	}
	return out
}

func careGroupInput(name string, enabled bool, conds []gen.TagCondition, d gen.CareDiscount) customer.CareGroupInput {
	in := customer.CareGroupInput{Name: name, Enabled: enabled, GiftKind: string(d.Kind), GiftValue: d.Value}
	for _, c := range conds {
		in.Conditions = append(in.Conditions, customer.TagCondition{Field: string(c.Field), Op: string(c.Op), Value: c.Value})
	}
	return in
}

func (h *handler) saveCareGroup(ctx context.Context, status int, in customer.CareGroupInput) (*gen.CareGroup, error) {
	return careWrite(ctx, h, status, "lưu nhóm khách", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareGroup, error) {
		g, err := h.customerWriter().SaveCareGroup(ctx, tx, u.TenantID, in, careStaff(ctx, u), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel
		}
		vip, err := conversation.CareVIPRuleOn(ctx, tx)
		out := careGroupOut(g, vip)
		return &out, err //nolint:wrapcheck // phần đã bọc
	})
}

// CreateCareGroup (POST /api/v1/care/groups): trùng tên nhãn → 409 already_exists.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateCareGroup(ctx context.Context, req *gen.CareGroupRequest, _ gen.CreateCareGroupParams) (gen.CreateCareGroupRes, error) {
	return h.saveCareGroup(ctx, http.StatusCreated, careGroupInput(req.Name, req.Enabled, req.Conditions, req.Discount))
}

// UpdateCareGroup (PUT /api/v1/care/groups/{id}): người khác vừa sửa → 409 version_conflict.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateCareGroup(ctx context.Context, req *gen.UpdateCareGroupRequest, params gen.UpdateCareGroupParams) (gen.UpdateCareGroupRes, error) {
	in := careGroupInput(req.Name, req.Enabled, req.Conditions, req.Discount)
	in.ID, in.Version = &params.ID, req.Version
	return h.saveCareGroup(ctx, http.StatusOK, in)
}

// deleteTag xóa nhãn khách; nhóm VIP mà kịch bản VIP lâu chưa mua đang bật → ErrTagInUse. Dùng cho cả màn Nhãn khách.
func (h *handler) deleteTag(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID) error {
	vip, _, ok, err := customer.CareKeyGroup(ctx, tx, customer.CareKeyVIP)
	if err != nil {
		return err //nolint:wrapcheck // customer đã bọc
	}
	if ok && vip == id {
		on, err := conversation.CareVIPRuleOn(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // conversation đã bọc
		}
		if on {
			return customer.ErrTagInUse
		}
	}
	_, err = h.customerWriter().DeleteTag(ctx, tx, id, careStaff(ctx, u))
	return err //nolint:wrapcheck // sentinel của customer
}

// DeleteCareGroup (DELETE /api/v1/care/groups/{id}): gỡ nhãn khỏi mọi khách; mã đã tặng giữ nguyên. Nhãn không có quy tắc
// không phải nhóm → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) DeleteCareGroup(ctx context.Context, params gen.DeleteCareGroupParams) (gen.DeleteCareGroupRes, error) {
	if _, err := h.refusableWrite(ctx, http.StatusNoContent, isCustomerRefusal, "xóa nhóm khách",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			if _, err := customer.GetCareGroup(ctx, tx, params.ID, h.now()); err != nil {
				return nil, err //nolint:wrapcheck // sentinel của customer
			}
			return nil, h.deleteTag(ctx, tx, u, params.ID)
		}); err != nil {
		return nil, err
	}
	return &gen.DeleteCareGroupNoContent{}, nil
}

// PreviewCareGroup (GET /api/v1/care/group-preview).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PreviewCareGroup(ctx context.Context, params gen.PreviewCareGroupParams) (gen.PreviewCareGroupRes, error) {
	return careRead(ctx, h, "đếm khách của nhóm", func(tx pgx.Tx, _ identity.AuthUser) (*gen.CareGroupPreview, error) {
		conds := make([]customer.TagCondition, 0, len(params.Conditions))
		for _, s := range params.Conditions {
			parts := strings.Split(s, ":") // dạng đã kiểm ở hợp đồng
			if len(parts) != 3 {
				return nil, customer.ErrInvalidTagRule
			}
			v, err := strconv.ParseInt(parts[2], 10, 64)
			if err != nil {
				return nil, customer.ErrInvalidTagRule
			}
			conds = append(conds, customer.TagCondition{Field: parts[0], Op: parts[1], Value: v})
		}
		n, err := customer.PreviewCareGroup(ctx, tx, conds, optUUID(params.GroupId), h.now())
		return &gen.CareGroupPreview{CustomerCount: n}, err //nolint:wrapcheck // careRead bọc
	})
}

// Lý do bỏ qua một khách khi tặng mã, theo thứ tự xét và thứ tự hiện.
const (
	skipDoNotContact = "do_not_contact"
	skipNoAds        = "no_ads"
	skipNoPhone      = "no_phone"
	skipHasCode      = "has_code"
)

// giftSplit là khách được tặng (cùng SĐT gắn mã) và số khách bị bỏ qua theo lý do.
type giftSplit struct {
	customers []uuid.UUID
	phones    []logging.Phone
	skipped   map[string]int
}

func (s giftSplit) out() *gen.CareGiftPreview {
	out := &gen.CareGiftPreview{Give: len(s.customers), Skipped: []gen.CareGiftSkip{}}
	for _, r := range []string{skipDoNotContact, skipNoAds, skipNoPhone, skipHasCode} {
		if n := s.skipped[r]; n > 0 {
			out.Skipped = append(out.Skipped, gen.CareGiftSkip{Reason: gen.CareGiftSkipReason(r), Count: n})
		}
	}
	return out
}

// splitGift chia khách members: held là SĐT còn giữ mã tặng. Mã gắn SĐT thêm trước nhất; còn giữ mã ở bất kỳ SĐT nào của
// khách thì bỏ qua.
func splitGift(members []customer.GroupMember, held map[logging.Phone]bool) giftSplit {
	s := giftSplit{skipped: map[string]int{}}
	for _, m := range members {
		why := ""
		switch {
		case m.DoNotContact:
			why = skipDoNotContact
		case m.NoAds:
			why = skipNoAds
		case len(m.Phones) == 0:
			why = skipNoPhone
		}
		for _, p := range m.Phones {
			if why == "" && held[p] {
				why = skipHasCode
			}
		}
		if why != "" {
			s.skipped[why]++
			continue
		}
		s.customers, s.phones = append(s.customers, m.ID), append(s.phones, m.Phones[0])
	}
	return s
}

// giftOf đọc nhóm và chia khách theo điều kiện lúc này. Nhóm đang tắt, hay là nhóm không tặng mã → ErrVersionConflict: màn
// đang mở đã cũ.
func (h *handler) giftOf(ctx context.Context, tx pgx.Tx, id uuid.UUID, now time.Time) (customer.CareGroup, giftSplit, error) {
	g, err := customer.GetCareGroup(ctx, tx, id, now)
	if err != nil {
		return g, giftSplit{}, err //nolint:wrapcheck // sentinel của customer
	}
	if !g.Enabled || g.NoGift {
		return g, giftSplit{}, customer.ErrVersionConflict
	}
	members, err := customer.CareGroupMembers(ctx, tx, g, now)
	if err != nil {
		return g, giftSplit{}, err //nolint:wrapcheck // customer đã bọc
	}
	held, err := promotion.OpenCareCodes(ctx, tx, now)
	if err != nil {
		return g, giftSplit{}, err //nolint:wrapcheck // promotion đã bọc
	}
	return g, splitGift(members, held), nil
}

// PreviewCareGift (GET /api/v1/care/groups/{id}/gift, promotion.manage).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PreviewCareGift(ctx context.Context, params gen.PreviewCareGiftParams) (gen.PreviewCareGiftRes, error) {
	return careRead(ctx, h, "xem trước tặng mã", func(tx pgx.Tx, _ identity.AuthUser) (*gen.CareGiftPreview, error) {
		_, s, err := h.giftOf(ctx, tx, params.ID, h.now())
		return s.out(), err
	})
}

func careGiftIn(g customer.CareGroup, req *gen.CareGiftRequest) promotion.CareGift {
	in := promotion.CareGift{
		TagID: g.TagID, Group: g.Name, MaxDiscount: int64(req.MaxDiscount.Or(0)), MinSubtotal: int64(req.MinSubtotal), Days: req.Days,
	}
	if req.Discount.Kind == gen.CareDiscountKindPercent {
		in.Percent = req.Discount.Value
	} else {
		in.Amount = req.Discount.Value
	}
	return in
}

// careGiftNote là lời nhắc trong việc báo mã: "Báo mã cho khách: TANGAB12, giảm 10% tối đa 50.000đ, đơn từ 300.000đ, dùng tới
// hết 28/01/2027".
func careGiftNote(g promotion.CareGift, code string, now time.Time) string {
	s := "Báo mã cho khách: " + code + ", giảm "
	if g.Percent > 0 {
		s += strconv.FormatInt(g.Percent, 10) + "% tối đa " + dong(g.MaxDiscount)
	} else {
		s += dong(g.Amount)
	}
	if g.MinSubtotal > 0 {
		s += ", đơn từ " + dong(g.MinSubtotal)
	}
	return s + ", dùng tới hết " + g.LastDay(now).Format("02/01/2006")
}

// dong viết số tiền không âm kiểu "50.000đ".
func dong(n int64) string {
	s := strconv.FormatInt(n, 10)
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + "." + s[i:]
	}
	return s + "đ"
}

// GiveCareGift (POST /api/v1/care/groups/{id}/gift, promotion.manage): tính lại khách lúc bấm, mỗi khách một mã gắn SĐT, thêm
// việc báo mã hôm nay. Đông hơn số người bấm đã thấy → 409 version_conflict, không tạo mã nào; không còn ai để tặng thì trả
// give 0, không tạo đợt.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GiveCareGift(ctx context.Context, req *gen.CareGiftRequest, params gen.GiveCareGiftParams) (gen.GiveCareGiftRes, error) {
	refusal := func(err error) bool { return isPromotionRefusal(err) || isConversationRefusal(err) }
	out, err := h.refusableWrite(ctx, http.StatusOK, refusal, "tặng mã cho nhóm khách", func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		now := h.now()
		if err := promotion.LockCareGifts(ctx, tx); err != nil {
			return nil, err //nolint:wrapcheck // promotion đã bọc
		}
		g, s, err := h.giftOf(ctx, tx, params.ID, now)
		if err != nil {
			return nil, err
		}
		if len(s.customers) > req.Expected {
			return nil, customer.ErrVersionConflict
		}
		if len(s.customers) == 0 {
			return s.out(), nil
		}
		return s.out(), h.giveCodes(ctx, tx, u, careGiftIn(g, req), s, now)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.CareGiftPreview), nil //nolint:forcetypeassert // fn trên trả *gen.CareGiftPreview
}

func (h *handler) giveCodes(ctx context.Context, tx pgx.Tx, u identity.AuthUser, in promotion.CareGift, s giftSplit, now time.Time) error {
	owner := make(map[logging.Phone]uuid.UUID, len(s.phones))
	for i, p := range s.phones {
		owner[p] = s.customers[i]
	}
	b, codes, err := promotion.Writer{Realtime: h.d.Realtime}.GiveCareCodes(ctx, tx, promotionActor(u), in, s.phones, now)
	if err != nil {
		return err //nolint:wrapcheck // sentinel của promotion
	}
	gifts := make([]conversation.CareGift, len(codes))
	for i, c := range codes {
		gifts[i] = conversation.CareGift{CustomerID: owner[c.Phone], Note: careGiftNote(in, c.Code, now)}
	}
	if err := h.careWriter().AddGiftTasks(ctx, tx, u, gifts, now); err != nil {
		return err //nolint:wrapcheck // phần đã bọc
	}
	fields := batchAuditFields(b, len(s.phones))
	fields["careTagId"] = in.TagID.String()
	if err := h.audit(ctx, tx, u, "promotion.coupon_batch.create", "promotion.coupon_batch", b.ID, nil, fields); err != nil {
		return fmt.Errorf("tặng mã cho nhóm khách: %w", err)
	}
	return nil
}
