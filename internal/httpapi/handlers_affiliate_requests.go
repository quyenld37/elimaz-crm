package httpapi

import (
	"context"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Đề nghị gắn, đổi CTV và cộng số dư (CTV-8). Mọi route chỉ đòi affiliate.read; quyền theo loại việc kiểm ở đây. Lý do, ghi
// chú là chữ tự do: không vào audit.

// ownerActor là affActor kèm người gọi có ở nhóm Chủ shop không, cho các việc cộng tiền cần người thứ hai.
func ownerActor(ctx context.Context, tx pgx.Tx, u identity.AuthUser) (affiliate.Actor, error) {
	a := affActor(u)
	var err error
	a.Owner, err = identity.IsOwner(ctx, tx, u)
	return a, err //nolint:wrapcheck // identity đã bọc
}

// need: u không có quyền p → errForbiddenTarget.
func need(u identity.AuthUser, p identity.Permission) error {
	if !identity.Can(u, p, nil) {
		return errForbiddenTarget
	}
	return nil
}

// requestPermissions là quyền tạo và quyền quyết đề nghị loại kind.
func requestPermissions(kind string) (create, decide identity.Permission) {
	if kind == affiliate.RequestAdjustment {
		return "affiliate.adjust", "affiliate.payout.approve"
	}
	return "affiliate.attribution.manage", "affiliate.attribution.release"
}

func changeRequestOut(r affiliate.ChangeRequestRow, u identity.AuthUser) gen.AffiliateChangeRequest {
	q := r.AffiliateChangeRequest
	open := q.Status == affiliate.RequestOpen
	_, decide := requestPermissions(q.Kind)
	out := gen.AffiliateChangeRequest{
		ID: q.ID, Kind: gen.AffiliateChangeRequestKind(q.Kind), Status: gen.AffiliateChangeRequestStatus(q.Status),
		AffiliateId: q.AffiliateID, AffiliateCode: nonEmpty(r.AffiliateCode.String), AffiliateName: r.AffiliateName,
		OrderId: optUUIDOut(q.OrderID), OrderCode: nonEmpty(r.OrderCode),
		CurrentAffiliateId: optUUIDOut(q.CurrentAffiliateID), CurrentAffiliateCode: nonEmpty(r.CurrentAffiliateCode),
		CurrentAffiliateName: nonEmpty(r.CurrentAffiliateName),
		Reason:               q.Reason, RequestedBy: q.RequestedBy, RequestedByName: r.RequestedByName, RequestedAt: q.RequestedAt,
		DecidedBy: optUUIDOut(q.DecidedBy), DecidedByName: nonEmpty(r.DecidedByName), DecidedAt: optTime(q.DecidedAt),
		DecisionNote: nonEmpty(q.DecisionNote), Version: q.Version,
		CanDecide: open && q.RequestedBy != u.UserID && identity.Can(u, decide, nil),
	}
	if q.Amount.Valid {
		out.Amount = gen.NewOptMoney(gen.Money(q.Amount.Int64))
	}
	if open && q.Kind == affiliate.RequestAttribution {
		out.OverThreshold = gen.NewOptBool(r.OverThreshold)
		if r.BuyerTotal != nil {
			out.BuyerTotal = gen.NewOptMoney(gen.Money(*r.BuyerTotal))
		}
	}
	return out
}

// ListAffiliateChangeRequests (GET /api/v1/affiliate-change-requests).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ListAffiliateChangeRequests(ctx context.Context, params gen.ListAffiliateChangeRequestsParams,
) (gen.ListAffiliateChangeRequestsRes, error) {
	u, _ := authUser(ctx)
	f := affiliate.RequestFilter{
		Status: string(params.Status.Or("")), Kind: string(params.Kind.Or("")), AffiliateID: optUUID(params.AffiliateId),
		OrderID: optUUID(params.OrderId), Before: optUUID(params.Before), Limit: pageLimit(params.Limit),
	}
	out := &gen.AffiliateChangeRequestList{Items: []gen.AffiliateChangeRequest{}}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		total, err := affiliate.CountRequests(ctx, tx, f)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Total = int32(total) //nolint:gosec // G115: số đề nghị
		rows, err := affiliate.ListRequests(ctx, tx, f)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		for _, r := range rows {
			out.Items = append(out.Items, changeRequestOut(r, u))
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("danh sách đề nghị: %w", err)
	}
	return out, nil
}

// changeRequestWrite chạy change (một thao tác trên đề nghị) rồi trả đề nghị kèm tên, ghi audit không có lý do, ghi chú.
func (h *handler) changeRequestWrite(ctx context.Context, status int, action string,
	change func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer, a affiliate.Actor) (affiliate.ChangeRequest, error),
) (*gen.AffiliateChangeRequest, error) {
	out, err := h.affiliateAction(ctx, status, action, "affiliate_change_request",
		func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (actionResult, error) {
			a, err := ownerActor(ctx, tx, u)
			if err != nil {
				return actionResult{}, err
			}
			r, err := change(tx, u, w, a)
			if err != nil {
				return actionResult{}, err
			}
			body, err := changeRequestByID(ctx, tx, r.ID, u)
			audit := map[string]any{"kind": r.Kind, "status": r.Status, "affiliateId": r.AffiliateID}
			if r.OrderID != nil {
				audit["orderId"] = r.OrderID
			}
			if r.Amount.Valid {
				audit["amount"] = r.Amount.Int64
			}
			return actionResult{body: body, id: r.ID, audit: audit}, err
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AffiliateChangeRequest), nil //nolint:forcetypeassert // changeRequestByID trả *gen.AffiliateChangeRequest
}

func changeRequestByID(ctx context.Context, tx pgx.Tx, id uuid.UUID, u identity.AuthUser) (*gen.AffiliateChangeRequest, error) {
	rows, err := affiliate.ListRequests(ctx, tx, affiliate.RequestFilter{ID: &id, Limit: 1})
	if err != nil {
		return nil, err //nolint:wrapcheck // affiliate đã bọc
	}
	if len(rows) == 0 {
		return nil, affiliate.ErrNotFound
	}
	out := changeRequestOut(rows[0], u)
	return &out, nil
}

// CreateAffiliateChangeRequest (POST /api/v1/affiliate-change-requests).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) CreateAffiliateChangeRequest(ctx context.Context, req *gen.CreateAffiliateChangeRequest,
	_ gen.CreateAffiliateChangeRequestParams,
) (gen.CreateAffiliateChangeRequestRes, error) {
	return h.changeRequestWrite(ctx, http.StatusCreated, "affiliate.change_request.create",
		func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer, a affiliate.Actor) (affiliate.ChangeRequest, error) {
			kind := string(req.Kind)
			create, _ := requestPermissions(kind)
			if err := need(u, create); err != nil {
				return affiliate.ChangeRequest{}, err
			}
			return w.CreateRequest(ctx, tx, affiliate.RequestInput{
				Kind: kind, AffiliateID: req.AffiliateId, OrderID: optUUID(req.OrderId), AttributionVersion: req.AttributionVersion.Or(0),
				Amount: int64(req.Amount.Or(0)), Reason: req.Reason, Override: identity.Can(u, "affiliate.attribution.override", nil),
			}, a, h.now())
		})
}

// DecideAffiliateChangeRequest (POST /api/v1/affiliate-change-requests/{id}/decide).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) DecideAffiliateChangeRequest(ctx context.Context, req *gen.DecideAffiliateChangeRequest,
	params gen.DecideAffiliateChangeRequestParams,
) (gen.DecideAffiliateChangeRequestRes, error) {
	approve, action := false, "affiliate.change_request.reject"
	if req.Decision == gen.DecideAffiliateChangeRequestDecisionApprove {
		approve, action = true, "affiliate.change_request.approve"
	}
	return h.changeRequestWrite(ctx, http.StatusOK, action,
		func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer, a affiliate.Actor) (affiliate.ChangeRequest, error) {
			r, err := affiliate.GetRequest(ctx, tx, params.ID)
			if err != nil {
				return r, err //nolint:wrapcheck // sentinel của affiliate
			}
			_, decide := requestPermissions(r.Kind)
			if err := need(u, decide); err != nil {
				return r, err
			}
			d := affiliate.Decision{
				Version: req.Version, Approve: approve, Note: req.Note.Or(""),
				Override: identity.Can(u, "affiliate.attribution.override", nil),
			}
			if seen, ok := req.BuyerTotal.Get(); ok {
				d.BuyerTotal = new(int64(seen))
			}
			return w.DecideRequest(ctx, tx, r.ID, d, a, h.now())
		})
}

// CancelAffiliateChangeRequest (POST /api/v1/affiliate-change-requests/{id}/cancel).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) CancelAffiliateChangeRequest(ctx context.Context, req *gen.AffiliateVersionRequest,
	params gen.CancelAffiliateChangeRequestParams,
) (gen.CancelAffiliateChangeRequestRes, error) {
	return h.changeRequestWrite(ctx, http.StatusOK, "affiliate.change_request.cancel",
		func(tx pgx.Tx, _ identity.AuthUser, w affiliate.Writer, a affiliate.Actor) (affiliate.ChangeRequest, error) {
			return w.CancelRequest(ctx, tx, params.ID, req.Version, a, h.now())
		})
}

// GetAffiliateAttributionBuyer (GET /api/v1/affiliate-attributions/buyer/{id}).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) GetAffiliateAttributionBuyer(ctx context.Context, params gen.GetAffiliateAttributionBuyerParams,
) (gen.GetAffiliateAttributionBuyerRes, error) {
	var b affiliate.Buyer
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		b, err = affiliate.AttributionBuyer(ctx, tx, params.ID)
		return err //nolint:wrapcheck // sentinel của affiliate
	}); err != nil {
		return nil, fmt.Errorf("người mua của ghi nhận: %w", err)
	}
	out := &gen.AttributionBuyer{
		Total: gen.Money(b.Total), HoldAmount: gen.Money(b.HoldAmount), HoldDays: int32(b.HoldDays), //nolint:gosec // G115: ≤ 365
		OrderCount: int32(b.OrderCount), Orders: make([]gen.AttributionBuyerOrder, 0, len(b.Orders)), //nolint:gosec // G115: số đơn của một người
	}
	for _, o := range b.Orders {
		out.Orders = append(out.Orders, gen.AttributionBuyerOrder{
			OrderId: o.ID, OrderCode: o.Code, CreatedAt: o.CreatedAt, Amount: gen.Money(o.Amount), SamePhone: o.SamePhone,
			SameAddress: o.SameAddress, ReviewStatus: gen.AttributionReviewStatus(o.ReviewStatus), IsCurrent: o.Current,
		})
	}
	return out, nil
}
