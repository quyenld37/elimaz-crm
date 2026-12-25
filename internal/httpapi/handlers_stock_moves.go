package httpapi

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/queries"
)

// Danh sách gộp mọi phiếu kho (plan kho hàng máy chủ, PR KHO-3).

const (
	permCustomerRead = identity.Permission("customer.read")

	moveDefaultWindow = 30 * 24 * time.Hour
	moveMaxWindow     = 366 * 24 * time.Hour
)

// moveAccess là quyền xem hai trường nhạy cảm của phiếu.
type moveAccess struct{ cost, customer bool }

func moveAccessOf(u identity.AuthUser) moveAccess {
	return moveAccess{cost: costAccess(u).Allowed, customer: identity.Can(u, permCustomerRead, nil)}
}

// money: tiền của phiếu giao hàng là tiền bán, ai xem được phiếu đều thấy; tiền của phiếu khác là giá nhập.
func (a moveAccess) money(m queries.Move) bool { return a.cost || m.Source == queries.MoveDelivery }

// moveWindow là khoảng ngày của danh sách: thiếu cả hai thì 30 ngày gần nhất; chỉ có to thì 30 ngày trước to. Khoảng
// rỗng, ngược hay dài hơn 366 ngày → queries.ErrInvalidInput. to trống được giữ trống để phiếu vừa ghi luôn hiện.
func moveWindow(from, to gen.OptDateTime, now time.Time) (time.Time, time.Time, error) {
	end := to.Or(now)
	start := from.Or(end.Add(-moveDefaultWindow))
	if to.Set && to.Value.IsZero() || !start.Before(end) || end.Sub(start) > moveMaxWindow { // to bằng giờ không của Go sẽ bị hiểu là không chặn
		return start, end, fmt.Errorf("khoảng ngày của phiếu kho: %w", queries.ErrInvalidInput)
	}
	return start, to.Value, nil
}

// ListStockMoves (GET /api/v1/inventory/moves, inventory.read): không có warehouseId → mọi kho người gọi được xem; có
// warehouseId mà không có quyền ở kho đó → 403.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListStockMoves(ctx context.Context, params gen.ListStockMovesParams) (gen.ListStockMovesRes, error) {
	f := queries.MoveFilter{
		Code: strings.TrimSpace(params.Code.Value), Direction: string(params.Direction.Value), Source: string(params.Source.Value),
		Limit: int(params.Limit.Or(0)),
	}
	if s, ok := params.Cursor.Get(); ok {
		c, ok := queries.ParseMoveCursor(s)
		if !ok {
			return nil, fmt.Errorf("con trỏ phiếu kho: %w", queries.ErrInvalidInput)
		}
		f.Cursor = &c
	}
	if f.Code == "" {
		var err error
		if f.From, f.To, err = moveWindow(params.From, params.To, h.now()); err != nil {
			return nil, err
		}
	}
	page := &gen.StockMovePage{}
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) (err error) {
		if f.Scope.AllWarehouses, f.Scope.WarehouseIDs, err = invListScope(u, params.WarehouseId); err != nil {
			return err
		}
		rows, next, total, err := queries.StockMoves(ctx, tx, f)
		if err != nil {
			return err //nolint:wrapcheck // đã bọc ở queries
		}
		access := moveAccessOf(u)
		page.Total, page.Items = int32n(total), make([]gen.StockMove, 0, len(rows))
		for _, m := range rows {
			page.Items = append(page.Items, moveOut(m, access))
		}
		if next != nil {
			page.NextCursor = gen.NewOptString(next.String())
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc danh sách nhập xuất kho: %w", err)
	}
	return page, nil
}

// GetStockMove (GET /api/v1/inventory/moves/{key}, inventory.read ở kho của phiếu): phiếu ở kho khác → 404 như không có.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetStockMove(ctx context.Context, params gen.GetStockMoveParams) (gen.GetStockMoveRes, error) {
	var out *gen.StockMoveDetail
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) error {
		var scope queries.StockScope
		scope.AllWarehouses, scope.WarehouseIDs = readableWarehouses(u, permInvRead)
		m, lines, err := queries.StockMoveByKey(ctx, tx, scope, params.Key)
		if err != nil {
			return err //nolint:wrapcheck // đã bọc ở queries
		}
		var refs coverRefs
		for _, l := range lines {
			refs.add(l.VariantID, l.ImageID, l.ImageFileID)
		}
		covers, err := h.resolveCovers(ctx, tx, refs)
		if err != nil {
			return err
		}
		out = moveDetailOut(m, lines, covers, moveAccessOf(u))
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc phiếu nhập xuất kho: %w", err)
	}
	return out, nil
}

func moneyOut(v *int64) gen.OptMoney {
	if v == nil {
		return gen.OptMoney{}
	}
	return gen.NewOptMoney(gen.Money(*v))
}

// moveOut dựng dòng danh sách; thiếu quyền thì bỏ trống tiền, tên khách.
func moveOut(m queries.Move, access moveAccess) gen.StockMove {
	out := gen.StockMove{
		Key: m.Key, Code: m.Code, At: m.At, WarehouseId: m.WarehouseID, WarehouseName: m.WarehouseName,
		Direction: gen.StockMoveDirection(m.Direction), Source: gen.StockMoveSource(m.Source), Skus: int32n(m.SKUs),
		Units: int64(m.Units), Note: m.Note, CreatedByName: nonEmpty(m.CreatedByName), OrderCode: nonEmpty(m.OrderCode),
		OrderId: optUUIDOut(m.OrderID), DocumentId: optUUIDOut(m.DocumentID), StocktakeId: optUUIDOut(m.StocktakeID), Editable: m.Editable,
	}
	if access.money(m) {
		out.Total = moneyOut(m.Total)
	}
	if access.customer {
		out.CustomerName = nonEmpty(m.CustomerName)
	}
	return out
}

func moveDetailOut(m queries.Move, lines []queries.MoveLineRow, covers map[uuid.UUID]catalog.Image, access moveAccess,
) *gen.StockMoveDetail {
	r := moveOut(m, access)
	out := &gen.StockMoveDetail{
		Key: r.Key, Code: r.Code, At: r.At, WarehouseId: r.WarehouseId, WarehouseName: r.WarehouseName, Direction: r.Direction,
		Source: r.Source, Skus: r.Skus, Units: r.Units, Total: r.Total, Note: r.Note, CreatedByName: r.CreatedByName,
		CustomerName: r.CustomerName, OrderCode: r.OrderCode, OrderId: r.OrderId, DocumentId: r.DocumentId,
		StocktakeId: r.StocktakeId, Editable: r.Editable, Version: optInt(m.Version),
		Lines: make([]gen.StockMoveLine, 0, len(lines)),
	}
	for _, l := range lines {
		line := gen.StockMoveLine{
			VariantId: l.VariantID, ProductId: l.ProductID, Sku: l.SKU, ProductName: l.ProductName, Color: l.Color, Size: l.Size,
			Quantity: int32n(l.Quantity),
		}
		if access.money(m) {
			line.UnitPrice, line.Total = moneyOut(l.UnitPrice), moneyOut(l.Total)
		}
		if c, ok := covers[l.VariantID]; ok {
			line.Image = gen.NewOptProductCover(coverOut(c))
		}
		out.Lines = append(out.Lines, line)
	}
	return out
}
