package httpapi

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/queries"
)

// ListCustomerPurchases (GET /api/v1/customers/{id}/purchases, customer.detail và order.read): món đã mua, đã trả của cả
// nhóm khách, mới nhất trước, trang theo nextCursor; con trỏ hỏng → 400 invalid_input; khách không có hay của tenant
// khác → 404. Route khai customer.detail; order.read kiểm ở đây (thiếu → 403). Không trả giá vốn.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCustomerPurchases(ctx context.Context, params gen.ListCustomerPurchasesParams) (gen.ListCustomerPurchasesRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	if !identity.Can(u, permOrdRead, nil) {
		return nil, errForbiddenTarget
	}
	f := queries.PurchaseFilter{Type: string(params.Type.Or("")), Limit: int(params.Limit.Or(0))}
	if v, ok := params.From.Get(); ok {
		f.From = &v
	}
	if v, ok := params.To.Get(); ok {
		f.To = &v
	}
	if s, ok := params.Cursor.Get(); ok {
		c, ok := queries.ParsePurchaseCursor(s)
		if !ok {
			return nil, fmt.Errorf("con trỏ lịch sử mua: %w", customer.ErrInvalidInput)
		}
		f.Cursor = &c
	}
	out := &gen.CustomerPurchasePage{}
	err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		if _, err := customer.RootOf(ctx, tx, params.ID); err != nil {
			return err //nolint:wrapcheck // lỗi của customer đã bọc
		}
		rows, next, total, err := queries.CustomerPurchases(ctx, tx, params.ID, f)
		if err != nil {
			return err //nolint:wrapcheck // đã bọc ở queries
		}
		out.Total, out.Items = int32(total), make([]gen.CustomerPurchase, 0, len(rows)) //nolint:gosec // số dòng của một khách
		for _, r := range rows {
			out.Items = append(out.Items, purchaseOut(r))
		}
		if next != nil {
			out.NextCursor = gen.NewOptString(next.String())
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("lịch sử mua của khách: %w", err)
	}
	return out, nil
}

// purchaseOut dựng dòng API; dòng trả không gửi discount.
func purchaseOut(r queries.PurchaseRow) gen.CustomerPurchase {
	out := gen.CustomerPurchase{
		Type: gen.CustomerPurchaseType(r.Type), At: r.At, Code: r.Code, OrderId: r.OrderID, OrderCode: r.OrderCode,
		VariantId: r.VariantID, Sku: r.SKU, ProductName: r.ProductName, Color: r.Color, Size: r.Size,
		Quantity:  int32(r.Quantity), //nolint:gosec // ≤ số của dòng đơn (int)
		UnitPrice: gen.Money(r.UnitPrice), Total: gen.SignedMoney(r.Total),
	}
	if r.Type == queries.PurchaseSale {
		out.Discount = gen.NewOptMoney(gen.Money(r.Discount))
	}
	return out
}
