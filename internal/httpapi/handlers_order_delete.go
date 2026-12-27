package httpapi

import (
	"context"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
)

// DeleteOrder (POST /api/v1/orders/{id}/delete, order.delete; plan đơn hàng máy chủ PR 3): xóa mềm đơn của người bán
// mặc định ở version → 204. Đơn chưa hủy đi đường hủy trước (trả hàng, trả lượt mã). Lỗi nghiệp vụ (version cũ 409,
// không xóa được 422 order_not_deletable, không có đơn 404) không lưu theo khóa. Audit order.delete ghi trạng thái đơn
// trước khi xóa, nhãn và loại hủy lúc xóa; không có SĐT, địa chỉ.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) DeleteOrder(ctx context.Context, req *gen.SoftDeleteRequest, params gen.DeleteOrderParams) (gen.DeleteOrderRes, error) {
	if _, err := h.orderWriteWithBefore(ctx, http.StatusNoContent, "xóa đơn", params.ID, func(tx pgx.Tx, w order.Writer,
		u identity.AuthUser, a order.Actor, before order.Order, seller uuid.UUID,
	) (any, error) {
		d, err := w.Delete(ctx, tx, seller, params.ID, req.Version, a, h.now().UTC())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của order
		}
		after := map[string]any{
			"deleted": true, "label": d.Label, "cancelKind": d.CancelKind, "closedRequests": d.ClosedRequests,
		}
		return nil, h.audit(ctx, tx, u, "order.delete", "order", d.ID, before.AuditFields(), after)
	}); err != nil {
		return nil, err
	}
	return &gen.DeleteOrderNoContent{}, nil
}

// ListDeletedOrders (GET /api/v1/deleted-orders, order.deleted.read): "Lịch sử sửa xóa" của người bán mặc định, mới xóa trước,
// trang theo cursor. Địa chỉ giao (có SĐT) chỉ nằm trong thân trả về.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListDeletedOrders(ctx context.Context, params gen.ListDeletedOrdersParams) (gen.ListDeletedOrdersRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var after order.Cursor
	if s, ok := params.Cursor.Get(); ok {
		c, err := order.ParseCursor(s)
		if err != nil {
			return nil, fmt.Errorf("lịch sử sửa xóa: %w", err)
		}
		after = c
	}
	var (
		rows  []order.DeletedOrderRow
		next  order.Cursor
		names map[uuid.UUID]string
		old   map[string]customer.OldArea
	)
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		var err error
		if rows, next, err = order.ListDeleted(ctx, tx, seller, after, int(params.Limit.Or(0))); err != nil {
			return err //nolint:wrapcheck // order đã bọc
		}
		old, err = oldAreasOf(ctx, tx, rows, func(r order.DeletedOrderRow) order.ShipAddress { return r.ShipAddress })
		if err != nil {
			return err
		}
		names, err = actorNamesOf(ctx, tx, rows, func(r order.DeletedOrderRow) *uuid.UUID { return r.DeletedBy })
		return err
	}); err != nil {
		return nil, fmt.Errorf("đọc lịch sử sửa xóa: %w", err)
	}
	out := &gen.DeletedOrderList{Items: make([]gen.DeletedOrder, 0, len(rows))}
	for _, r := range rows {
		out.Items = append(out.Items, deletedOrderOut(r, names, old[r.ShipAddress.OldWardCode]))
	}
	if next != (order.Cursor{}) {
		out.NextCursor = gen.NewOptString(next.String())
	}
	return out, nil
}

func deletedOrderOut(r order.DeletedOrderRow, names map[uuid.UUID]string, old customer.OldArea) gen.DeletedOrder {
	item := gen.DeletedOrder{
		ID: r.ID, OrderCode: r.Code, DeletedAt: r.DeletedAt, CustomerName: r.CustomerName, Label: gen.OrderLabel(r.Label),
		ShipAddress: gen.NewOptAddress(shipAddressOut(r.ShipAddress, r.ProvinceName, r.WardName, old)),
	}
	if r.DeletedBy != nil {
		item.DeletedBy = gen.NewOptActor(gen.Actor{ID: *r.DeletedBy, Name: names[*r.DeletedBy]})
	}
	if r.CancelKind != "" {
		item.CancelKind = gen.NewOptOrderCancelKind(gen.OrderCancelKind(r.CancelKind))
	}
	if r.CancelReason != "" {
		item.CancelReason = gen.NewOptCancelReason(gen.CancelReason(r.CancelReason))
	}
	return item
}
