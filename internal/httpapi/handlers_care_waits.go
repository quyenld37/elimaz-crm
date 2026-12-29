package httpapi

import (
	"context"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/queries"
)

// Khách chờ hàng về và báo cáo chăm sóc (docs/plan/cham-soc-khach.md, việc 8, 9).

func careWaitsOut(ctx context.Context, tx pgx.Tx, list []conversation.CareWait) ([]gen.CareWait, error) {
	ids := make([]uuid.UUID, len(list))
	for i, w := range list {
		ids[i] = w.VariantID
	}
	have, err := inventory.SellableStock(ctx, tx, ids)
	if err != nil {
		return nil, err //nolint:wrapcheck // inventory đã bọc
	}
	out := make([]gen.CareWait, len(list))
	for i, w := range list {
		out[i] = gen.CareWait{
			ID: w.ID, Customer: careCustomerOut(w.Customer), VariantId: w.VariantID, Item: w.Item, Sku: w.SKU, AskedAt: w.AskedAt,
			Available: have[w.VariantID], Status: gen.CareWaitStatus(w.Status),
		}
	}
	return out, nil
}

// ListCareWaits (GET /api/v1/care/waits): tồn là số còn bán được ở kho bán hàng lúc này.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCareWaits(ctx context.Context, params gen.ListCareWaitsParams) (gen.ListCareWaitsRes, error) {
	return careRead(ctx, h, "khách chờ hàng", func(tx pgx.Tx, _ identity.AuthUser) (*gen.CareWaitPage, error) {
		list, next, err := conversation.ListCareWaits(ctx, tx, conversation.CareWaitFilter{
			Status: string(params.Status.Or("")), Q: params.Q.Or(""), Cursor: params.Cursor.Or(""), Limit: int(params.Limit.Or(0)),
		})
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		items, err := careWaitsOut(ctx, tx, list)
		if err != nil {
			return nil, err
		}
		return &gen.CareWaitPage{Items: items, NextCursor: nonEmpty(next)}, nil
	})
}

// CreateCareWait (POST /api/v1/care/waits): khách đang chờ đúng món đó → 409 already_exists.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateCareWait(ctx context.Context, req *gen.CreateCareWaitRequest, _ gen.CreateCareWaitParams) (gen.CreateCareWaitRes, error) {
	return careWrite(ctx, h, http.StatusCreated, "ghi khách chờ hàng", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareWait, error) {
		names, err := queries.VariantNames(ctx, tx, []uuid.UUID{req.VariantId})
		if err != nil {
			return nil, err //nolint:wrapcheck // queries đã bọc
		}
		v, ok := names[req.VariantId]
		if !ok {
			return nil, conversation.ErrCareNotFound
		}
		w, err := h.careWriter().CreateWait(ctx, tx, u, conversation.CareWaitInput{
			CustomerID: req.CustomerId, VariantID: req.VariantId, Item: v.Full(), SKU: v.SKU, RequestID: RequestID(ctx),
		}, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel
		}
		out, err := careWaitsOut(ctx, tx, []conversation.CareWait{w})
		if err != nil {
			return nil, err
		}
		return &out[0], nil
	})
}

// CancelCareWait (DELETE /api/v1/care/waits/{id}).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CancelCareWait(ctx context.Context, params gen.CancelCareWaitParams) (gen.CancelCareWaitRes, error) {
	if _, err := h.refusableWrite(ctx, http.StatusNoContent, isConversationRefusal, "bỏ chờ hàng",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			return nil, h.careWriter().CancelWait(ctx, tx, u, params.ID, RequestID(ctx), h.now())
		}); err != nil {
		return nil, err
	}
	return &gen.CancelCareWaitNoContent{}, nil
}

// careGoods tra mẫu, size của biến thể cho báo cáo.
func careGoods(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]conversation.CareGoods, error) {
	names, err := queries.VariantNames(ctx, tx, ids)
	if err != nil {
		return nil, fmt.Errorf("báo cáo chăm sóc: %w", err)
	}
	out := make(map[uuid.UUID]conversation.CareGoods, len(names))
	for id, v := range names {
		out[id] = conversation.CareGoods{Product: v.Product, Size: v.Size}
	}
	return out, nil
}

func careCountsList(list []conversation.CareCount) []gen.CareNamedCount {
	out := make([]gen.CareNamedCount, len(list))
	for i, c := range list {
		out[i] = gen.CareNamedCount{Name: c.Name, Count: c.N}
	}
	return out
}

// GetCareReport (GET /api/v1/care/report).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetCareReport(ctx context.Context, params gen.GetCareReportParams) (gen.GetCareReportRes, error) {
	return careRead(ctx, h, "báo cáo chăm sóc", func(tx pgx.Tx, _ identity.AuthUser) (*gen.CareReport, error) {
		r, err := conversation.GetCareReport(ctx, tx, params.Days, careGoods, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		out := &gen.CareReport{
			Total: r.Total, OnTime: gen.CareShare{Count: r.OnTime.Count, Of: r.OnTime.Of},
			Reached: gen.CareShare{Count: r.Reached.Count, Of: r.Reached.Of},
			Unhappy: make([]gen.CareUnhappyProduct, 0, len(r.Unhappy)), Rebuy: make([]gen.CareRebuy, 0, len(r.Rebuy)),
		}
		for _, p := range r.Unhappy {
			out.Unhappy = append(out.Unhappy, gen.CareUnhappyProduct{
				Product: p.Product, Count: p.Customers, Sizes: careCountsList(p.Sizes), Reasons: careCountsList(p.Reasons),
			})
		}
		for _, b := range r.Rebuy {
			out.Rebuy = append(out.Rebuy, gen.CareRebuy{Kind: gen.CareKind(b.Kind), Count: b.Count, Of: b.Of})
		}
		return out, nil
	})
}

// ListCareReportRows (GET /api/v1/care/report/rows).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCareReportRows(ctx context.Context, params gen.ListCareReportRowsParams) (gen.ListCareReportRowsRes, error) {
	return careRead(ctx, h, "danh sách của báo cáo chăm sóc", func(tx pgx.Tx, _ identity.AuthUser) (*gen.CareReportRowList, error) {
		rows, err := conversation.ListCareReportRows(ctx, tx, params.Days, string(params.Metric), params.Key.Or(""), careGoods, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		out := &gen.CareReportRowList{Items: make([]gen.CareReportRow, 0, len(rows))}
		for _, r := range rows {
			x := gen.CareReportRow{
				ID: r.ID, Customer: careCustomerOut(r.Customer), Kind: gen.CareKind(r.Kind), At: r.At, Done: r.Done,
				ReasonName: nonEmpty(r.ReasonName),
			}
			if r.Contact != "" {
				x.Contact = gen.NewOptCareContact(gen.CareContact(r.Contact))
			}
			if r.LateDays != nil {
				x.LateDays = gen.NewOptInt(*r.LateDays)
			}
			if r.RebuyDays != nil {
				x.RebuyDays = gen.NewOptInt(*r.RebuyDays)
			}
			out.Items = append(out.Items, x)
		}
		return out, nil
	})
}
