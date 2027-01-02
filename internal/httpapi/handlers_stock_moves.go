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

// moveAccess là quyền xem các trường nhạy cảm của phiếu; order: ghi chú nội bộ của đơn.
type moveAccess struct{ cost, customer, order bool }

func moveAccessOf(u identity.AuthUser) moveAccess {
	return moveAccess{
		cost: costAccess(u).Allowed, customer: identity.Can(u, permCustomerRead, nil), order: identity.Can(u, permOrdRead, nil),
	}
}

// money: tiền của phiếu giao hàng, bán lẻ, trả hàng tại quầy là tiền bán, ai xem được phiếu đều thấy; tiền của phiếu khác
// là giá nhập.
func (a moveAccess) money(m queries.Move) bool {
	switch m.Source {
	case queries.MoveDelivery, queries.MoveRetail, queries.MoveRetailReturn:
		return true
	}
	return a.cost
}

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

// moveFilterOf đọc tham số lọc chung của listStockMoves, listStockMoveLines; phạm vi kho do bên gọi thêm.
func (h *handler) moveFilterOf(params gen.ListStockMovesParams) (f queries.MoveFilter, err error) {
	f = queries.MoveFilter{
		Code: strings.TrimSpace(params.Code.Value), Direction: string(params.Direction.Value), Source: string(params.Source.Value),
		Limit: int(params.Limit.Or(0)),
	}
	if s, ok := params.Cursor.Get(); ok {
		c, ok := queries.ParseMoveCursor(s)
		if !ok {
			return f, fmt.Errorf("con trỏ phiếu kho: %w", queries.ErrInvalidInput)
		}
		f.Cursor = &c
	}
	if f.Code == "" {
		f.From, f.To, err = moveWindow(params.From, params.To, h.now())
	}
	return f, err
}

// moveRead đặt phạm vi kho mà người gọi có quyền perm vào f (warehouse không có quyền → 403) rồi đọc trong cùng transaction.
func (h *handler) moveRead(ctx context.Context, f *queries.MoveFilter, warehouse gen.OptUUID, perm identity.Permission,
	read func(pgx.Tx, moveAccess) error,
) error {
	return h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) (err error) {
		if f.Scope.AllWarehouses, f.Scope.WarehouseIDs, err = invListScope(u, warehouse, perm); err != nil {
			return err
		}
		return read(tx, moveAccessOf(u))
	})
}

// ListStockMoves (GET /api/v1/inventory/moves, inventory.documents.read): không có warehouseId → mọi kho người gọi được xem; có
// warehouseId mà không có quyền ở kho đó → 403.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListStockMoves(ctx context.Context, params gen.ListStockMovesParams) (gen.ListStockMovesRes, error) {
	f, err := h.moveFilterOf(params)
	if err != nil {
		return nil, err
	}
	page := &gen.StockMovePage{}
	if err := h.moveRead(ctx, &f, params.WarehouseId, permDocRead, func(tx pgx.Tx, access moveAccess) error {
		rows, next, total, err := queries.StockMoves(ctx, tx, f)
		if err != nil {
			return err //nolint:wrapcheck // đã bọc ở queries
		}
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

// GetStockMove (GET /api/v1/inventory/moves/{key}, inventory.documents.detail ở kho của phiếu): phiếu ở kho khác → 404 như
// không có.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetStockMove(ctx context.Context, params gen.GetStockMoveParams) (gen.GetStockMoveRes, error) {
	var out *gen.StockMoveDetail
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) error {
		var scope queries.StockScope
		scope.AllWarehouses, scope.WarehouseIDs = readableWarehouses(u, permDocDetail)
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

// ListStockMoveLines (GET /api/v1/inventory/move-lines, inventory.move_lines.read): phạm vi kho, ẩn giá, ẩn tên khách như
// ListStockMoves.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListStockMoveLines(ctx context.Context, params gen.ListStockMoveLinesParams) (gen.ListStockMoveLinesRes, error) {
	base, err := h.moveFilterOf(gen.ListStockMovesParams{
		Code: params.Code, Direction: params.Direction, Source: params.Source, From: params.From, To: params.To,
		Cursor: params.Cursor, Limit: params.Limit,
	})
	if err != nil {
		return nil, err
	}
	f := queries.MoveLineFilter{MoveFilter: base}
	if id, ok := params.VariantId.Get(); ok {
		f.VariantID = &id
	}
	if id, ok := params.ProductId.Get(); ok {
		f.ProductID = &id
	}
	page := &gen.StockMoveLinePage{}
	if err := h.moveRead(ctx, &f.MoveFilter, params.WarehouseId, permMoveLinesRead, func(tx pgx.Tx, access moveAccess) error {
		rows, next, total, err := queries.StockMoveLines(ctx, tx, f)
		if err != nil {
			return err //nolint:wrapcheck // đã bọc ở queries
		}
		var refs coverRefs
		for _, r := range rows {
			refs.add(r.Line.VariantID, r.Line.ImageID, r.Line.ImageFileID)
		}
		covers, err := h.resolveCovers(ctx, tx, refs)
		if err != nil {
			return err
		}
		page.Total, page.Items = int32n(total), make([]gen.StockMoveLineItem, 0, len(rows))
		for _, r := range rows {
			page.Items = append(page.Items, moveLineItemOut(r, covers, access))
		}
		if next != nil {
			page.NextCursor = gen.NewOptString(next.String())
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc từng lần nhập xuất kho: %w", err)
	}
	return page, nil
}

// moveLineItemOut dựng một dòng từ phần phiếu (moveOut đã ẩn tên khách) và phần biến thể.
func moveLineItemOut(r queries.MoveWithLine, covers map[uuid.UUID]catalog.Image, access moveAccess) gen.StockMoveLineItem {
	m, l := moveOut(r.Move, access), r.Line
	out := gen.StockMoveLineItem{
		ID: m.Key + ":" + l.VariantID.String(), MoveKey: m.Key, Code: m.Code, At: m.At, WarehouseId: m.WarehouseId,
		WarehouseName: m.WarehouseName, Direction: m.Direction, Source: m.Source, VariantId: l.VariantID, Sku: l.SKU,
		ProductName: l.ProductName, Color: l.Color, Size: l.Size, Quantity: int32n(l.Quantity), Total: m.Total, Note: m.Note,
		CreatedByName: m.CreatedByName, CustomerName: m.CustomerName, OrderCode: m.OrderCode, OrderId: m.OrderId,
		Discount: m.Discount, OrderNote: m.OrderNote,
	}
	if access.money(r.Move) {
		out.UnitPrice = moneyOut(l.UnitPrice)
	}
	if c, ok := covers[l.VariantID]; ok {
		out.Image = gen.NewOptProductCover(coverOut(c))
	}
	return out
}

func moneyOut(v *int64) gen.OptMoney {
	if v == nil {
		return gen.OptMoney{}
	}
	return gen.NewOptMoney(gen.Money(*v))
}

// discountOut là phần giảm giá: tiền theo giá bán gốc trừ tiền thật; thiếu một trong hai thì vắng.
func discountOut(gross, total *int64) gen.OptMoney {
	if gross == nil || total == nil {
		return gen.OptMoney{}
	}
	return gen.NewOptMoney(gen.Money(*gross - *total))
}

// moveProfitOut là lợi nhuận của phiếu: tổng tiền trừ Giá vốn lúc giao; vắng khi có dòng thiếu tiền hay thiếu Giá vốn.
func moveProfitOut(lines []queries.MoveLineRow) gen.OptInt64 {
	var sum int64
	for _, l := range lines {
		if l.Total == nil || l.Cost == nil {
			return gen.OptInt64{}
		}
		sum += *l.Total - *l.Cost
	}
	return gen.NewOptInt64(sum)
}

// moveOut dựng dòng danh sách; thiếu quyền thì bỏ trống tiền, tên khách, ghi chú của đơn.
func moveOut(m queries.Move, access moveAccess) gen.StockMove {
	out := gen.StockMove{
		Key: m.Key, Code: m.Code, At: m.At, WarehouseId: m.WarehouseID, WarehouseName: m.WarehouseName,
		Direction: gen.StockMoveDirection(m.Direction), Source: gen.StockMoveSource(m.Source), Skus: int32n(m.SKUs),
		Units: int64(m.Units), Note: m.Note, CreatedByName: nonEmpty(m.CreatedByName), OrderCode: nonEmpty(m.OrderCode),
		OrderId: optUUIDOut(m.OrderID), DocumentId: optUUIDOut(m.DocumentID), StocktakeId: optUUIDOut(m.StocktakeID), Editable: m.Editable,
	}
	if access.money(m) {
		out.Total, out.Discount = moneyOut(m.Total), discountOut(m.Gross, m.Total)
	}
	if access.order {
		out.OrderNote = nonEmpty(m.OrderNote)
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
		StocktakeId: r.StocktakeId, Editable: r.Editable, Version: optInt(m.Version), Discount: r.Discount, OrderNote: r.OrderNote,
		Lines: make([]gen.StockMoveLine, 0, len(lines)),
	}
	if access.cost {
		out.Profit = moveProfitOut(lines)
	}
	for _, l := range lines {
		line := gen.StockMoveLine{
			VariantId: l.VariantID, ProductId: l.ProductID, Sku: l.SKU, ProductName: l.ProductName, Color: l.Color, Size: l.Size,
			Quantity: int32n(l.Quantity),
		}
		if access.money(m) {
			line.UnitPrice, line.Total, line.Discount = moneyOut(l.UnitPrice), moneyOut(l.Total), discountOut(l.Gross, l.Total)
		}
		if c, ok := covers[l.VariantID]; ok {
			line.Image = gen.NewOptProductCover(coverOut(c))
		}
		out.Lines = append(out.Lines, line)
	}
	return out
}
