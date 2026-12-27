package httpapi

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/queries"
)

// ListPromotionPrograms (GET /api/v1/promotion/programs, promotion.read): mã lẻ và đợt mã trong một danh sách (KM-3).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListPromotionPrograms(ctx context.Context, params gen.ListPromotionProgramsParams) (gen.ListPromotionProgramsRes, error) {
	f := promotion.ProgramFilter{
		State: string(params.State.Or("")), Q: params.Q.Value, Code: params.Code.Value, Cursor: params.Cursor.Value,
		Limit: int(params.Limit.Or(defaultDocLimit)), Now: h.now(),
	}
	if d, ok := params.Day.Get(); ok {
		from := time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, vnZone())
		f.ActiveFrom, f.ActiveTo = &from, new(from.AddDate(0, 0, 1))
	}
	page := &gen.PromotionProgramPage{}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		ps, next, err := promotion.ListPrograms(ctx, tx, f)
		if err != nil {
			return err //nolint:wrapcheck // promotion đã bọc
		}
		page.Items, page.NextCursor = make([]gen.PromotionProgram, 0, len(ps)), gen.OptString{}
		for _, p := range ps {
			page.Items = append(page.Items, programOut(p))
		}
		if next != "" {
			page.NextCursor = gen.NewOptString(next)
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc danh sách chương trình khuyến mãi: %w", err)
	}
	return page, nil
}

// CountPromotionPrograms (GET /api/v1/promotion/programs/counts, promotion.read): số đếm trên các tab (KM-3).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CountPromotionPrograms(ctx context.Context) (gen.CountPromotionProgramsRes, error) {
	var c promotion.ProgramCounts
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		c, err = promotion.CountPrograms(ctx, tx, h.now())
		return err //nolint:wrapcheck // promotion đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đếm chương trình khuyến mãi: %w", err)
	}
	return &gen.PromotionProgramCounts{
		All: int32(c.All), Running: int32(c.Running), Upcoming: int32(c.Upcoming), //nolint:gosec // G115: số chương trình của một shop
		Disabled: int32(c.Disabled), Ended: int32(c.Ended), //nolint:gosec // G115: như trên
	}, nil
}

// GetPromotionProgram (GET /api/v1/promotion/programs/{kind}/{programId}, promotion.read): một chương trình kèm doanh số
// mang về, chỉ tính đơn đã giao thành công của lượt còn hiệu lực (KM-3).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetPromotionProgram(ctx context.Context, params gen.GetPromotionProgramParams) (gen.GetPromotionProgramRes, error) {
	var d promotion.ProgramDetail
	var revenue int64
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		revenue = 0
		if d, err = promotion.GetProgram(ctx, tx, string(params.Kind), params.ProgramId, h.now()); err != nil {
			return err //nolint:wrapcheck // sentinel của promotion
		}
		if len(d.Orders) == 0 {
			return nil
		}
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của catalog
		}
		goods, err := queries.DeliveredGoods(ctx, tx, seller, d.Orders)
		for _, v := range goods {
			revenue += v
		}
		return err //nolint:wrapcheck // queries đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc chương trình khuyến mãi: %w", err)
	}
	out := &gen.PromotionProgramDetail{
		Program: programOut(d.Program), Revenue: gen.Money(revenue), LockedAfterUse: d.LockedAfterUse,
	}
	if left := d.RemainingUses(); left != nil {
		out.RemainingUses = gen.NewOptInt64(*left)
	}
	return out, nil
}

func programOut(p promotion.Program) gen.PromotionProgram {
	out := gen.PromotionProgram{
		Kind: gen.PromotionProgramKind(p.Kind), ID: p.ID, Name: p.Name, Prefix: p.Prefix,
		CodeLength: int32(p.CodeLength), Purpose: gen.CouponBatchPurpose(p.Purpose), //nolint:gosec // G115: mã dài tối đa 32
		Quantity: p.Quantity, UsedCount: p.UsedCount, GivenCount: p.GivenCount,
		DiscountKind: gen.DiscountKind(p.DiscountKind), Value: p.Value, MinSubtotal: gen.Money(p.MinSubtotal),
		ValidFrom: p.ValidFrom, ValidTo: p.ValidTo, Status: gen.CouponStatus(p.Status),
		State: gen.PromotionProgramState(p.State), NearlyUsedUp: p.NearlyUsedUp(), Version: p.Version, CreatedAt: p.CreatedAt,
	}
	if p.Code != "" {
		out.Code = gen.NewOptString(p.Code)
	}
	if p.MaxDiscount != nil {
		out.MaxDiscount = gen.NewOptMoney(gen.Money(*p.MaxDiscount))
	}
	if p.MaxUses != nil {
		out.MaxUses = gen.NewOptInt32(*p.MaxUses)
	}
	return out
}
