package httpapi

import (
	"context"
	"net/http"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Hạng khách (docs/plan/ky-thuat/tich-diem-may-chu.md, TD-2): xem cần customer.read, sửa và tính lại cần
// promotion.loyalty.manage. Audit do customer ghi trong cùng transaction.

// ListCustomerLevels (GET /api/v1/customer-levels).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCustomerLevels(ctx context.Context) (gen.ListCustomerLevelsRes, error) {
	return careRead(ctx, h, "đọc hạng khách", func(tx pgx.Tx, u identity.AuthUser) (*gen.CustomerLevelList, error) {
		levels, err := customer.ListLevels(ctx, tx)
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		running, err := customer.LevelsRecalcRunning(ctx, tx, u.TenantID)
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		out := &gen.CustomerLevelList{Items: make([]gen.CustomerLevel, 0, len(levels)), RecalcRunning: running}
		for _, l := range levels {
			out.Items = append(out.Items, levelOut(l))
		}
		return out, nil
	})
}

// UpdateCustomerLevel (PATCH /api/v1/customer-levels/{id}): lệch version → 409; mức tiền không tăng dần → 422 level_order.
// Câu trả lời kèm số khách đang ở hạng, trước khi lượt tính lại chạy.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateCustomerLevel(ctx context.Context, req *gen.UpdateCustomerLevelRequest, params gen.UpdateCustomerLevelParams) (gen.UpdateCustomerLevelRes, error) {
	var in customer.LevelInput
	if v, ok := req.Name.Get(); ok {
		in.Name = &v
	}
	if v, ok := req.MinSpent.Get(); ok {
		in.MinSpent = &v
	}
	if v, ok := req.MultiplierPct.Get(); ok {
		in.MultiplierPct = &v
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isCustomerRefusal, "sửa hạng khách", func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		if err := h.customerWriter().UpdateLevel(ctx, tx, params.ID, req.Version, in, careStaff(ctx, u), h.now()); err != nil {
			return nil, err //nolint:wrapcheck // sentinel của customer
		}
		levels, err := customer.ListLevels(ctx, tx)
		for _, l := range levels {
			if l.ID == params.ID {
				out := levelOut(l)
				return &out, nil
			}
		}
		return nil, err //nolint:wrapcheck // customer đã bọc
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.CustomerLevel), nil //nolint:forcetypeassert // fn trên trả *gen.CustomerLevel
}

// RecalcCustomerLevels (POST /api/v1/customer-levels/recalc): 202 kèm mã việc; đang có lượt chờ hay chạy thì trả lượt đó.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RecalcCustomerLevels(ctx context.Context, _ gen.RecalcCustomerLevelsParams) (gen.RecalcCustomerLevelsRes, error) {
	out, err := h.refusableWrite(ctx, http.StatusAccepted, isCustomerRefusal, "tính lại hạng khách", func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		id, err := h.customerWriter().RecalcLevels(ctx, tx, u.TenantID, h.now())
		return &gen.JobAccepted{JobId: id}, err //nolint:wrapcheck // customer đã bọc
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.JobAccepted), nil //nolint:forcetypeassert // fn trên trả *gen.JobAccepted
}

func levelOut(l customer.Level) gen.CustomerLevel {
	return gen.CustomerLevel{
		ID: l.ID, Position: l.Position, Name: l.Name, MinSpent: l.MinSpent, MultiplierPct: l.MultiplierPct,
		Customers: l.Customers, Version: l.Version,
	}
}

// standingOut đổi hạng đang lưu của khách sang ba trường của hợp đồng; chưa có hạng thì không gửi level.
func standingOut(s customer.Standing) (level gen.OptCustomerLevelRef, spent, toNext gen.OptInt64) {
	if s.Level != nil {
		level = gen.NewOptCustomerLevelRef(gen.CustomerLevelRef{ID: s.Level.ID, Name: s.Level.Name, Position: s.Level.Position})
	}
	if s.ToNext != nil {
		toNext = gen.NewOptInt64(*s.ToNext)
	}
	return level, gen.NewOptInt64(s.Spent12m), toNext
}
