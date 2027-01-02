package httpapi

import (
	"context"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/queries"
)

// CheckOrderDuplicates (GET /api/v1/order-duplicate-check, order.create; Task M2-23): cảnh báo ở form trước khi tạo —
// đơn chưa hủy của người bán mặc định trong cửa sổ cài đặt, cùng nhóm khách hoặc cùng SĐT giao, có biến thể chung.
// Chỉ đọc; SĐT không vào log. Khách không có → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CheckOrderDuplicates(ctx context.Context, params gen.CheckOrderDuplicatesParams) (gen.CheckOrderDuplicatesRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var (
		found  []order.Summary
		hidden int
		names  map[uuid.UUID]string
	)
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		var err error
		found, hidden, err = order.CheckDuplicates(ctx, tx, seller, optUUID(params.CustomerId), string(params.Phone.Or("")),
			params.VariantIds, h.now().UTC())
		if err != nil {
			return err //nolint:wrapcheck // sentinel của order
		}
		names, err = actorNamesOf(ctx, tx, found, func(s order.Summary) *uuid.UUID { return s.CareBy })
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("kiểm đơn trùng: %w", err)
	}
	out := &gen.OrderDuplicateCheck{Items: make([]gen.OrderListItem, 0, len(found))}
	if hidden > 0 {
		out.HiddenCount = gen.NewOptInt32(int32(hidden))
	}
	for _, s := range found {
		out.Items = append(out.Items, orderListItemOut(s, names))
	}
	return out, nil
}

// ListOrderDuplicates (GET /api/v1/order-duplicates, order.read): cặp nghi trùng chưa xử lý của người bán mặc định,
// mới nhất trước, trang theo nextCursor; con trỏ hỏng → 400. Có orderId: mọi đơn nghi trùng với đơn đó (duplicatesOfOrder).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListOrderDuplicates(ctx context.Context, params gen.ListOrderDuplicatesParams) (gen.ListOrderDuplicatesRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	if id, ok := params.OrderId.Get(); ok {
		return h.duplicatesOfOrder(ctx, u, id)
	}
	var after *order.DuplicateCursor
	if s, ok := params.Cursor.Get(); ok {
		c, err := order.ParseDuplicateCursor(s)
		if err != nil {
			return nil, fmt.Errorf("danh sách đơn trùng: %w", err)
		}
		after = &c
	}
	var (
		items []order.Duplicate
		next  *order.DuplicateCursor
		names map[uuid.UUID]string
	)
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		var err error
		items, next, err = order.ListDuplicates(ctx, tx, seller, after, int(params.Limit.Or(0)))
		if err != nil {
			return err //nolint:wrapcheck // lỗi của order đã bọc
		}
		names, err = duplicateCareNames(ctx, tx, items...)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("danh sách đơn trùng: %w", err)
	}
	out := &gen.OrderDuplicatePage{Items: make([]gen.OrderDuplicate, 0, len(items))}
	for _, d := range items {
		out.Items = append(out.Items, *duplicateOut(d, names))
	}
	if next != nil {
		out.NextCursor = gen.NewOptString(next.String())
	}
	return out, nil
}

// duplicatesOfOrder là các đơn nghi trùng với đơn id, không phân trang: order luôn là đơn id, mỗi đơn đủ như một dòng danh
// sách đơn (sản phẩm, vận đơn). Đơn ngoài giới hạn xem chỉ được đếm ở hiddenCount. Đơn id không có → 404.
func (h *handler) duplicatesOfOrder(ctx context.Context, u identity.AuthUser, id uuid.UUID) (*gen.OrderDuplicatePage, error) {
	out := &gen.OrderDuplicatePage{}
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		twins, hidden, err := order.DuplicatesOf(ctx, tx, seller, id)
		if err != nil {
			return err //nolint:wrapcheck // order đã bọc
		}
		ids := []uuid.UUID{id}
		for _, t := range twins {
			ids = append(ids, t.OrderID)
		}
		// Không đặt View: orderGate đã xét đơn id, DuplicatesOf đã bỏ đơn ngoài giới hạn xem.
		rows, _, err := queries.OrderList(ctx, tx, queries.OrderFilter{SellerID: seller, IDs: ids}, queries.OrderCursor{}, len(ids))
		if err != nil {
			return orderListErr(err)
		}
		items, err := h.orderPageItems(ctx, tx, seller, rows)
		if err != nil {
			return err
		}
		byID := make(map[uuid.UUID]gen.OrderListItem, len(items))
		for _, it := range items {
			byID[it.ID] = it
		}
		me, ok := byID[id]
		if !ok {
			return fmt.Errorf("%w: đơn của danh sách nghi trùng", order.ErrNotFound)
		}
		out.Items = make([]gen.OrderDuplicate, 0, len(twins))
		for _, t := range twins {
			out.Items = append(out.Items, gen.OrderDuplicate{
				Order: me, OtherOrder: byID[t.OrderID], MatchedBy: gen.OrderDuplicateMatchedBy(t.MatchedBy), CreatedAt: t.CreatedAt,
			})
		}
		if hidden > 0 {
			out.HiddenCount = gen.NewOptInt32(int32n(hidden))
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("đơn nghi trùng của đơn: %w", err)
	}
	return out, nil
}

// ResolveOrderDuplicate (POST /api/v1/order-duplicates/{orderId}/{otherOrderId}/resolve, order.duplicates.resolve):
// nhân viên kết luận "không trùng" hoặc hủy một đơn (lý do duplicate, version của đơn bị hủy) → 200 cặp sau xử lý (đơn
// đã gửi hãng: đơn cancel_requested, cặp chưa có resolution; cần thêm fulfillment.cancel ở kho của đơn, PQ-1). Lỗi nghiệp vụ (cặp đã xử lý
// 422, không có 404, đơn không hủy được) không lưu theo khóa. Audit order.duplicate.resolve chỉ ghi mã hai đơn, hành
// động.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ResolveOrderDuplicate(ctx context.Context, req *gen.ResolveOrderDuplicateRequest,
	params gen.ResolveOrderDuplicateParams,
) (gen.ResolveOrderDuplicateRes, error) {
	action := string(req.Action)
	target := duplicateCancelTarget(params, action)
	var version *int64
	if v, ok := req.Version.Get(); ok {
		version = &v
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isOrderCancelRefusal, "xử lý đơn trùng",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			seller, err := catalog.DefaultSeller(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của catalog
			}
			owed, err := cash.ExchangeRefundOwed(ctx, tx, seller, target)
			if err != nil {
				return nil, err //nolint:wrapcheck // cash đã bọc
			}
			w := order.Writer{Events: h.d.Events, Queue: queue.NewQueue(), Realtime: h.d.Realtime}
			if err := w.ResolveDuplicate(ctx, tx, seller, params.OrderId, params.OtherOrderId, action, version,
				order.Actor{TenantID: u.TenantID, UserID: u.UserID}, h.now().UTC()); err != nil {
				return nil, err //nolint:wrapcheck // sentinel của order
			}
			if err := duplicateCancelAllowed(ctx, tx, u, seller, target, owed); err != nil {
				return nil, err
			}
			d, err := order.GetDuplicate(ctx, tx, seller, params.OrderId, params.OtherOrderId)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của order
			}
			after := map[string]any{"otherOrderId": params.OtherOrderId.String(), "action": action}
			names, err := duplicateCareNames(ctx, tx, d)
			if err != nil {
				return nil, err
			}
			return duplicateOut(d, names), h.audit(ctx, tx, u, "order.duplicate.resolve", "order", params.OrderId, nil, after)
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.OrderDuplicate), nil //nolint:forcetypeassert // fn trên trả *gen.OrderDuplicate
}

// duplicateCancelTarget là đơn mà action hủy; "không trùng" không hủy đơn nào → uuid.Nil.
func duplicateCancelTarget(params gen.ResolveOrderDuplicateParams, action string) uuid.UUID {
	switch action {
	case order.DuplicateCancelOther:
		return params.OtherOrderId
	case order.DuplicateCancelThis:
		return params.OrderId
	}
	return uuid.Nil
}

// duplicateCancelAllowed kiểm đơn target vừa hủy như CancelOrder: khoản phải hoàn của phiếu đổi (exchangeRefundAllowed, owed
// là số trước khi hủy), quyền hủy ở hãng (carrierCancelAllowed).
func duplicateCancelAllowed(ctx context.Context, tx pgx.Tx, u identity.AuthUser, seller, target uuid.UUID, owed int64) error {
	if target == uuid.Nil {
		return nil
	}
	if err := exchangeRefundAllowed(ctx, tx, u, seller, target, owed); err != nil {
		return err
	}
	o, err := order.Get(ctx, tx, seller, target)
	if err != nil {
		return err //nolint:wrapcheck // sentinel của order
	}
	return carrierCancelAllowed(u, o)
}

// duplicateCareNames đọc tên hiển thị người phụ trách của hai đơn trong mọi cặp ds.
func duplicateCareNames(ctx context.Context, tx pgx.Tx, ds ...order.Duplicate) (map[uuid.UUID]string, error) {
	sums := make([]order.Summary, 0, 2*len(ds))
	for _, d := range ds {
		sums = append(sums, d.Order, d.OtherOrder)
	}
	return actorNamesOf(ctx, tx, sums, func(s order.Summary) *uuid.UUID { return s.CareBy })
}

func duplicateOut(d order.Duplicate, names map[uuid.UUID]string) *gen.OrderDuplicate {
	out := &gen.OrderDuplicate{
		Order: orderListItemOut(d.Order, names), OtherOrder: orderListItemOut(d.OtherOrder, names),
		MatchedBy: gen.OrderDuplicateMatchedBy(d.MatchedBy), CreatedAt: d.CreatedAt,
	}
	if d.Resolution != nil {
		out.Resolution = gen.NewOptOrderDuplicateResolution(gen.OrderDuplicateResolution(*d.Resolution))
	}
	setOptTime(&out.ResolvedAt, d.ResolvedAt)
	return out
}

// orderListItemOut là một dòng OrderListItem từ tóm tắt đơn; names: tên hiển thị người phụ trách (actorNamesOf).
func orderListItemOut(s order.Summary, names map[uuid.UUID]string) gen.OrderListItem {
	out := gen.OrderListItem{
		ID: s.ID, Code: s.Code, Label: gen.OrderLabel(s.Label), Status: gen.OrderStatus(s.Status),
		CustomerId: s.CustomerID, CustomerName: s.CustomerName, ShipPhone: nonEmpty(string(s.ShipPhone)),
		GrandTotal: gen.Money(s.GrandTotal), CodAmount: gen.Money(s.CODAmount), ItemCount: s.ItemCount,
		Channel: nonEmpty(s.Channel), CreatedAt: s.CreatedAt, DuplicateSuspect: s.DuplicateSuspect,
	}
	if s.PendingReason != "" {
		out.PendingReason = gen.NewOptPendingReason(gen.PendingReason(s.PendingReason))
	}
	setOpt(&out.TrafficSourceId, s.TrafficSourceID)
	if s.CareBy != nil {
		out.CareBy = gen.NewOptActor(gen.Actor{ID: *s.CareBy, Name: names[*s.CareBy]})
	}
	return out
}
