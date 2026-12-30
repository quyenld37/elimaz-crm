package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Vùng shipment_lists (kế hoạch M3, Task M3-20): đơn kẹt, "Cần xem". Danh sách và số đếm chỉ gồm vận đơn ở kho người
// gọi có fulfillment.read (toàn shop hay đúng kho đó; kho của tài khoản hãng). Đóng việc Cần xem: fulfillment.incidents.work
// (quyền toàn shop, guard kiểm) và phải thấy kho của vận đơn (fulfillment.read ở đó), không thì 404 như việc không có.

// ListStuckShipments (GET /api/v1/shipments/stuck, fulfillment.read theo kho): vận đơn kẹt, kẹt lâu nhất trước.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListStuckShipments(ctx context.Context, params gen.ListStuckShipmentsParams) (gen.ListStuckShipmentsRes, error) {
	svc, err := h.fulfillmentService()
	if err != nil {
		return nil, err
	}
	f := fulfillment.StuckFilter{
		Status: string(params.Status.Or("")), CarrierAccountID: optUUID(params.CarrierAccountId),
		Cursor: params.Cursor.Or(""), Limit: int(params.Limit.Or(0)),
	}
	var rows []fulfillment.StuckShipment
	var next string
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) (err error) {
		if f.SellerID, f.AllWarehouses, f.WarehouseIDs, err = listScope(ctx, tx, u); err != nil {
			return err
		}
		rows, next, err = svc.ListStuck(ctx, tx, f)
		return err //nolint:wrapcheck // sentinel của fulfillment
	}); err != nil {
		return nil, fmt.Errorf("đọc đơn kẹt: %w", err)
	}
	out := &gen.StuckShipmentPage{Items: make([]gen.StuckShipment, 0, len(rows))}
	for _, r := range rows {
		it := gen.StuckShipment{
			ShipmentId: r.ShipmentID, OrderId: gen.NewOptUUID(r.OrderID), OrderCode: r.OrderCode, CarrierKey: r.CarrierKey,
			AccountName: gen.NewOptString(r.AccountName), Status: gen.ShipmentStatus(r.Status),
			Label: gen.NewOptString(r.Label), StuckSince: r.StuckSince, HoursSinceUpdate: r.HoursSinceUpdate,
		}
		if r.TrackingCode != "" {
			it.TrackingCode = gen.NewOptString(r.TrackingCode)
		}
		if r.LastSyncError != "" {
			it.LastSyncError = gen.NewOptString(r.LastSyncError)
		}
		if r.LastCarrierEventAt != nil {
			it.LastCarrierEventAt = gen.NewOptDateTime(*r.LastCarrierEventAt)
		}
		if r.LastSyncedAt != nil {
			it.LastSyncedAt = gen.NewOptDateTime(*r.LastSyncedAt)
		}
		out.Items = append(out.Items, it)
	}
	if next != "" {
		out.NextCursor = gen.NewOptString(next)
	}
	return out, nil
}

// scopedListRead đọc trong phạm vi người bán và kho của người gọi (listScope) rồi gọi fn với phạm vi đó.
func (h *handler) scopedListRead(ctx context.Context, fn func(tx pgx.Tx, seller uuid.UUID, all bool, ids []uuid.UUID) error) error {
	return h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) error {
		seller, all, ids, err := listScope(ctx, tx, u)
		if err != nil {
			return err
		}
		return fn(tx, seller, all, ids)
	})
}

// ListCarrierCancelledShipments (GET /api/v1/shipments/carrier-cancelled, fulfillment.read theo kho): vận đơn bị hãng
// hủy ("HVC hủy đơn", Task 571), mới nhất trước.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCarrierCancelledShipments(ctx context.Context, params gen.ListCarrierCancelledShipmentsParams) (gen.ListCarrierCancelledShipmentsRes, error) {
	svc, err := h.fulfillmentService()
	if err != nil {
		return nil, err
	}
	f := fulfillment.CarrierCancelledFilter{Cursor: params.Cursor.Or(""), Limit: int(params.Limit.Or(0))}
	var rows []fulfillment.CarrierCancelledShipment
	var next string
	if err := h.scopedListRead(ctx, func(tx pgx.Tx, seller uuid.UUID, all bool, ids []uuid.UUID) (err error) {
		f.SellerID, f.AllWarehouses, f.WarehouseIDs = seller, all, ids
		rows, next, err = svc.ListCarrierCancelled(ctx, tx, f)
		return err //nolint:wrapcheck // sentinel của fulfillment
	}); err != nil {
		return nil, fmt.Errorf("đọc đơn hãng hủy: %w", err)
	}
	out := &gen.CarrierCancelledShipmentPage{Items: make([]gen.CarrierCancelledShipment, 0, len(rows))}
	for _, r := range rows {
		it := gen.CarrierCancelledShipment{
			ShipmentId: r.ShipmentID, OrderId: r.OrderID, OrderCode: r.OrderCode, CarrierKey: r.CarrierKey,
			AccountName: gen.NewOptString(r.AccountName), CancelledAt: r.CancelledAt,
		}
		if r.Tracking != "" {
			it.TrackingCode = gen.NewOptString(r.Tracking)
		}
		if r.SubStatus != "" {
			it.SubStatus = gen.NewOptString(r.SubStatus)
		}
		out.Items = append(out.Items, it)
	}
	if next != "" {
		out.NextCursor = gen.NewOptString(next)
	}
	return out, nil
}

// ListShipmentsForReview (GET /api/v1/shipments/review, fulfillment.read theo kho): việc Cần xem (cũ nhất trước, câu
// hướng dẫn) kèm số đếm các danh sách vận hành.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListShipmentsForReview(ctx context.Context, params gen.ListShipmentsForReviewParams) (gen.ListShipmentsForReviewRes, error) {
	svc, err := h.fulfillmentService()
	if err != nil {
		return nil, err
	}
	f := fulfillment.ReviewFilter{Kinds: params.Kinds, Cursor: params.Cursor.Or(""), Limit: int(params.Limit.Or(0))}
	var p fulfillment.ReviewPage
	names := map[uuid.UUID]string{}
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) (err error) {
		if f.SellerID, f.AllWarehouses, f.WarehouseIDs, err = listScope(ctx, tx, u); err != nil {
			return err
		}
		if p, err = svc.ListForReview(ctx, tx, f); err != nil {
			return err //nolint:wrapcheck // sentinel của fulfillment
		}
		if !identity.Can(u, permCustomerRead, nil) { // không xem được khách thì danh sách không có tên
			return nil
		}
		return reviewCustomerNames(ctx, tx, p.Items, names)
	}); err != nil {
		return nil, fmt.Errorf("đọc việc cần xem: %w", err)
	}
	c := p.Counts
	out := &gen.ShipmentReviewPage{
		Items: make([]gen.ShipmentReviewItem, 0, len(p.Items)),
		Counts: gen.ShipmentReviewCounts{
			Review: int32n(c.Review), Stuck: int32n(c.Stuck), CallbacksOpen: int32n(c.CallbacksOpen),
			CallbacksOverdue: int32n(c.CallbacksOverdue), InDoubt: int32n(c.InDoubt),
			CarrierCancelled: int32n(c.CarrierCancelled),
		},
	}
	kinds := make(gen.ShipmentReviewPageKindCounts, len(p.KindCounts))
	for k, n := range p.KindCounts {
		kinds[k] = int32n(n)
	}
	out.KindCounts = gen.NewOptShipmentReviewPageKindCounts(kinds)
	for _, it := range p.Items {
		out.Items = append(out.Items, gen.ShipmentReviewItem{
			AnomalyId: it.AnomalyID, ShipmentId: it.ShipmentID, OrderId: gen.NewOptUUID(it.OrderID), OrderCode: it.OrderCode,
			Kind: it.Kind, Label: it.Label, Detail: gen.NewOptShipmentReviewItemDetail(it.Detail), CreatedAt: it.CreatedAt,
			CustomerName: nonEmpty(names[it.CustomerID]), CarrierKey: nonEmpty(it.CarrierKey),
			TrackingCode: nonEmpty(it.Tracking), ShipmentStatus: gen.NewOptShipmentStatus(gen.ShipmentStatus(it.ShipmentStatus)),
		})
	}
	if p.Next != "" {
		out.NextCursor = gen.NewOptString(p.Next)
	}
	return out, nil
}

// reviewCustomerNames đọc tên khách (hồ sơ gốc) của các việc items vào names, mỗi khách một lần; khách không còn → bỏ qua.
func reviewCustomerNames(ctx context.Context, tx pgx.Tx, items []fulfillment.ReviewItem, names map[uuid.UUID]string) error {
	for _, it := range items {
		if _, seen := names[it.CustomerID]; seen {
			continue
		}
		b, err := customer.Brief(ctx, tx, it.CustomerID)
		if err != nil && !errors.Is(err, customer.ErrNotFound) {
			return fmt.Errorf("đọc khách của việc cần xem: %w", err)
		}
		names[it.CustomerID] = string(b.FullName)
	}
	return nil
}

// int32n chặn số đếm vào int32 của hợp đồng.
func int32n(n int) int32 { return int32(min(max(n, 0), 1<<31-1)) }

// ResolveShipmentAnomaly (POST /api/v1/shipment-anomalies/{id}/resolve, fulfillment.incidents.work) → 200: việc đã đóng.
// in_doubt_create, manual_cancel, in_doubt_cancel (có đường riêng) hay việc đã đóng → 409 invalid_transition; không có, hay kho ngoài phạm vi fulfillment.read → 404.
// Audit chỉ có loại, trạng thái (không chép cách xử lý: chữ tự do có thể có SĐT).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ResolveShipmentAnomaly(ctx context.Context, req *gen.ResolveShipmentAnomalyRequest, params gen.ResolveShipmentAnomalyParams) (gen.ResolveShipmentAnomalyRes, error) {
	svc, err := h.fulfillmentService()
	if err != nil {
		return nil, err
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isShipmentRefusal, "đóng việc cần xem",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			if err := sellerOwns(ctx, tx, fulfillment.ScopeAnomaly, params.ID); err != nil {
				return nil, err
			}
			a, err := svc.ResolveAnomaly(ctx, tx, params.ID, fulfillment.AnomalyResolveInput{
				Resolution: req.Resolution, Authorize: shipAuthorize(u, permShipRead, fulfillment.ErrAnomalyNotFound),
			}, fulfillment.Actor{TenantID: u.TenantID, UserID: u.UserID})
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của fulfillment
			}
			after := map[string]any{"kind": a.Kind, "status": a.Status, "shipmentId": a.ShipmentID.String()}
			return anomalyOut(a), h.audit(ctx, tx, u, "fulfillment.anomaly.resolve", "shipment_anomaly", a.ID,
				map[string]any{"status": "open"}, after)
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.ShipmentAnomaly), nil //nolint:forcetypeassert // fn trên trả *gen.ShipmentAnomaly
}

func anomalyOut(a fulfillment.Anomaly) *gen.ShipmentAnomaly {
	out := &gen.ShipmentAnomaly{
		ID: a.ID, ShipmentId: a.ShipmentID, Kind: a.Kind, Status: gen.ShipmentAnomalyStatus(a.Status),
		Resolution: gen.NewOptString(a.Resolution), CreatedAt: a.CreatedAt,
	}
	if a.ResolvedAt != nil {
		out.ResolvedAt = gen.NewOptDateTime(*a.ResolvedAt)
	}
	return out
}
