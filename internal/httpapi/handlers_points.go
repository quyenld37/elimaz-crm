package httpapi

import (
	"context"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Vùng điểm của khách (plan tich-diem-may-chu, TD-3): sổ điểm, tặng và trừ tay; số điểm tiêu được
// cho đơn đang lên (TD-5).

// ListCustomerPointEntries (GET /api/v1/customers/{id}/point-entries, customer.detail): sổ điểm của cả nhóm khách, mới nhất
// trước, kèm mã đơn (người bán mặc định, ADR-29) và tên người làm; con trỏ hỏng → 400 invalid_input; khách không có hay
// của tenant khác → 404. Không có order.read, hay đơn ngoài giới hạn xem đơn: dòng vẫn hiện, không có orderId, orderCode.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCustomerPointEntries(ctx context.Context, params gen.ListCustomerPointEntriesParams) (gen.ListCustomerPointEntriesRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	after, err := couponCursor(params.Cursor)
	if err != nil {
		return nil, err
	}
	out := &gen.PointEntryPage{}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		entries, next, err := promotion.ListPointEntries(ctx, tx, params.ID, after, int(params.Limit.Or(defaultDocLimit)))
		if err != nil {
			return err //nolint:wrapcheck // promotion đã bọc
		}
		names, err := actorNamesOf(ctx, tx, entries, func(e promotion.PointEntry) *uuid.UUID { return e.ActorID })
		if err != nil {
			return err
		}
		var codes map[uuid.UUID]string // rỗng thì pointEntryOut bỏ cả orderId
		if identity.Can(u, permOrdRead, nil) {
			if codes, err = pointOrderCodes(ctx, tx, entries); err != nil {
				return err
			}
		}
		out.Items = make([]gen.PointEntry, 0, len(entries))
		for _, e := range entries {
			out.Items = append(out.Items, pointEntryOut(e, names, codes))
		}
		if next != nil {
			out.NextCursor = gen.NewOptString(next.String())
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc sổ điểm của khách: %w", err)
	}
	return out, nil
}

// pointOrderCodes trả mã đơn của các dòng sổ có đơn; không dòng nào có đơn thì không đọc gì.
func pointOrderCodes(ctx context.Context, tx pgx.Tx, entries []promotion.PointEntry) (map[uuid.UUID]string, error) {
	var ids []uuid.UUID
	for _, e := range entries {
		if e.OrderID != nil {
			ids = append(ids, *e.OrderID)
		}
	}
	if len(ids) == 0 {
		return map[uuid.UUID]string{}, nil
	}
	seller, err := catalog.DefaultSeller(ctx, tx)
	if err != nil {
		return nil, err //nolint:wrapcheck // sentinel của catalog
	}
	return order.Codes(ctx, tx, seller, ids) //nolint:wrapcheck // order đã bọc
}

func pointEntryOut(e promotion.PointEntry, names, codes map[uuid.UUID]string) gen.PointEntry {
	out := gen.PointEntry{
		ID: e.ID, CreatedAt: e.CreatedAt, Kind: gen.PointEntryKind(e.Kind), Points: e.Points, Shortfall: e.Shortfall,
		Balance: e.Balance,
	}
	if e.OrderID != nil && codes[*e.OrderID] != "" {
		out.OrderId, out.OrderCode = gen.NewOptUUID(*e.OrderID), gen.NewOptString(codes[*e.OrderID])
	}
	if e.Cause != "" {
		out.Cause = gen.NewOptPointEntryCause(gen.PointEntryCause(e.Cause))
	}
	if e.Reason != "" {
		out.Reason = gen.NewOptString(e.Reason)
	}
	if e.ActorID != nil {
		out.ActorName = gen.NewOptString(names[*e.ActorID])
	}
	return out
}

// AdjustCustomerPoints (POST /api/v1/customers/{id}/points/adjust, customer.points.adjust): tặng (points dương) hay trừ
// (âm) điểm tay; trừ quá số đang có → 409 points_insufficient kèm balance. Audit ghi theo hồ sơ gốc: điểm trước, sau, số
// tặng hay trừ, lý do đã che SĐT, địa chỉ (chữ tự do).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) AdjustCustomerPoints(ctx context.Context, req *gen.AdjustCustomerPointsRequest, params gen.AdjustCustomerPointsParams) (gen.AdjustCustomerPointsRes, error) {
	out, err := h.refusableWrite(ctx, http.StatusOK, isPromotionRefusal, "tặng, trừ điểm của khách",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			balance, err := promotion.AdjustPoints(ctx, tx, promotion.AdjustInput{
				CustomerID: params.ID, Points: req.Points, Reason: req.Reason, ActorID: u.UserID,
			})
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của promotion, customer
			}
			root, err := customer.RootOf(ctx, tx, params.ID)
			if err != nil {
				return nil, err //nolint:wrapcheck // customer đã bọc
			}
			return &gen.CustomerPointsBalance{Balance: balance},
				h.audit(ctx, tx, u, "customer.points_adjust", "customer", root,
					map[string]any{"balance": balance - req.Points},
					map[string]any{"balance": balance, "points": req.Points, "reason": logging.ScrubText(req.Reason)})
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.CustomerPointsBalance), nil //nolint:forcetypeassert // fn trên trả *gen.CustomerPointsBalance
}

// PreviewOrderPoints (POST /api/v1/orders/points-preview, order.create): điểm khách tiêu được cho đơn đang lên và ước tính điểm
// được cộng; chỉ đọc. Khách không có → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PreviewOrderPoints(ctx context.Context, req *gen.PreviewOrderPointsRequest) (gen.PreviewOrderPointsRes, error) {
	var p promotion.PointsPreview
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		p, err = promotion.PreviewPoints(ctx, tx, req.CustomerId, int64(req.GoodsAfterDiscounts), int(req.PointsRedeemed.Or(0)))
		return err //nolint:wrapcheck // promotion đã bọc
	}); err != nil {
		return nil, fmt.Errorf("tính điểm tiêu được của đơn: %w", err)
	}
	return &gen.OrderPointsPreview{
		Enabled: p.Enabled, Balance: p.Balance, MaxPoints: p.MaxPoints, Value: gen.Money(p.Value), MinRedeem: p.MinRedeem,
		PointsToEarn: p.Earn, LevelName: gen.NilString{Value: p.LevelName, Null: p.LevelName == ""},
	}, nil
}

// addListPoints ghép điểm vào từng dòng danh sách khách (customer không nhập promotion).
func addListPoints(ctx context.Context, tx pgx.Tx, items []gen.CustomerListItem) error {
	ids := make([]uuid.UUID, len(items))
	for i := range items {
		ids[i] = items[i].ID
	}
	points, err := promotion.Balances(ctx, tx, ids)
	if err != nil {
		return err //nolint:wrapcheck // promotion đã bọc
	}
	for i := range items {
		items[i].Points = gen.NewOptInt(points[items[i].ID])
	}
	return nil
}
