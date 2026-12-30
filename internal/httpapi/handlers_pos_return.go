package httpapi

import (
	"context"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/pos"
	"elimaz.com.vn/crm/internal/queries"
)

// Trả hàng tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-4). Cần pos.return (bảng route). SĐT khách do phoneGate che.
// Audit chỉ có số tiền, không có tên, SĐT khách và ghi chú.

// CreatePosReturn (POST /api/v1/pos/returns): pos.Till.Return trong một transaction, hàng vào kho chính. Gửi lại cùng
// Idempotency-Key → câu trả lời cũ, không lập phiếu thứ hai.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreatePosReturn(ctx context.Context, req *gen.CreatePosReturnRequest, _ gen.CreatePosReturnParams) (gen.CreatePosReturnRes, error) {
	till, err := h.posTill()
	if err != nil {
		return nil, err
	}
	in := pos.ReturnInput{
		SaleID: req.SaleId, Fee: int64(req.Fee), RefundAmount: int64(req.RefundAmount), Method: string(req.Method), Note: req.Note.Or(""),
		Lines: make([]pos.ReturnLine, len(req.Lines)),
	}
	for i, l := range req.Lines {
		in.Lines[i] = pos.ReturnLine{SaleLineID: l.SaleLineId, Qty: l.Qty}
	}
	return posWrite(ctx, h, "trả hàng tại quầy", func(tx pgx.Tx, u identity.AuthUser) (*gen.PosReturn, error) {
		if err := requirePosWarehouse(ctx, tx, u); err != nil {
			return nil, err
		}
		r, err := till.Return(ctx, tx, u, in, h.now().UTC())
		if err != nil {
			return nil, err //nolint:wrapcheck // posWrite bọc
		}
		if err := h.audit(ctx, tx, u, "pos.return.create", "return", r.ID, nil, map[string]any{
			"code": r.Code, "saleId": r.SaleID.String(), "shiftId": r.ShiftID.String(), "method": r.Method, "fee": r.Fee,
			"refundAmount": r.RefundAmount, "lines": len(in.Lines),
		}); err != nil {
			return nil, err
		}
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return nil, err //nolint:wrapcheck // posWrite bọc
		}
		row, err := queries.PosReturnByID(ctx, tx, seller, r.ID)
		if err != nil {
			return nil, err //nolint:wrapcheck // posWrite bọc
		}
		out, err := h.posReturns(ctx, tx, []queries.PosReturn{row})
		if err != nil {
			return nil, err
		}
		return &out[0], nil
	})
}

// ListPosReturns (GET /api/v1/pos/returns): mới nhất trước, keyset; lọc như danh sách hóa đơn.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListPosReturns(ctx context.Context, params gen.ListPosReturnsParams) (gen.ListPosReturnsRes, error) {
	return careRead(ctx, h, "danh sách phiếu trả tại quầy", func(tx pgx.Tx, _ identity.AuthUser) (*gen.PosReturnPage, error) {
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		f, err := posSaleFilter(ctx, tx, gen.ListPosSalesParams(params))
		if err != nil {
			return nil, err
		}
		rows, next, err := queries.PosReturns(ctx, tx, seller, f)
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		items, err := h.posReturns(ctx, tx, rows)
		return &gen.PosReturnPage{Items: items, NextCursor: posNextCursor(next)}, err
	})
}

// posReturns đổi phiếu trả sang JSON, đường dẫn ảnh lấy một lần cho cả trang.
func (h *handler) posReturns(ctx context.Context, tx pgx.Tx, rows []queries.PosReturn) ([]gen.PosReturn, error) {
	out := make([]gen.PosReturn, len(rows))
	var thumbs lineThumbs
	for i, r := range rows {
		out[i] = posReturnOut(r)
		for j, l := range r.Lines {
			thumbs.add(l.Thumb, &out[i].Lines[j].Thumbnail)
		}
	}
	return out, h.fillThumbs(ctx, tx, thumbs)
}

func posReturnOut(r queries.PosReturn) gen.PosReturn {
	out := gen.PosReturn{
		ID: r.ID, Code: r.Code, CreatedAt: r.At, CreatedByName: r.CreatedByName, SaleId: r.Sale.ID, SaleCode: r.Sale.Code,
		CustomerName: r.CustomerName, Goods: gen.Money(r.Goods), Fee: gen.Money(r.Fee), RefundAmount: gen.Money(r.RefundAmount),
		Method: gen.PosRefundMethod(r.Method), Note: r.Note, ShiftId: r.ShiftID, Lines: make([]gen.PosReturnLine, len(r.Lines)),
	}
	if r.CustomerID != nil {
		out.CustomerId, out.CustomerCode = gen.NewOptUUID(*r.CustomerID), gen.NewOptString(r.CustomerCode)
	}
	if r.CustomerPhone != "" {
		out.CustomerPhone = gen.NewOptString(r.CustomerPhone)
	}
	if r.CreditUsedBy != nil {
		out.CreditUsedBy = gen.NewOptPosRef(gen.PosRef{ID: r.CreditUsedBy.ID, Code: r.CreditUsedBy.Code})
	}
	for i, l := range r.Lines {
		out.Lines[i] = gen.PosReturnLine{
			ID: l.ID, SaleLineId: l.SaleLineID, Sku: l.SKU, Name: l.Name, Color: l.Color, Size: l.Size, UnitPrice: gen.Money(l.UnitPrice),
			Qty: l.Qty, Discount: gen.Money(l.Qty*l.UnitPrice - l.Refund), Refund: gen.Money(l.Refund),
		}
	}
	return out
}
