package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Hóa đơn nháp (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-3): danh sách, số trên tab, chi tiết
// (invoice.read); tạo, tạo lại, thông tin xuất hóa đơn của đơn (invoice.draft.create); xóa nháp (invoice.draft.delete).
// Mọi route đi qua cổng giới hạn xem đơn (order_view.go) và cổng che SĐT (phone_mask.go). Audit không ghi người mua.

const (
	entityInvoice      = "invoice.invoice"
	entityInvoiceBuyer = "invoice.order_buyer"
)

// isInvoiceDraftRefusal: lỗi nghiệp vụ của lệnh trên hóa đơn nháp, kể cả đơn không có.
func isInvoiceDraftRefusal(err error) bool {
	return isInvoiceRefusal(err) || errors.Is(err, order.ErrNotFound)
}

// ListInvoices (GET /api/v1/invoice/invoices): hóa đơn theo tab, mới trước, kèm dòng hàng.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListInvoices(ctx context.Context, params gen.ListInvoicesParams) (gen.ListInvoicesRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	f := invoiceFilter(params)
	out := &gen.InvoicePage{Items: []gen.Invoice{}}
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, _ uuid.UUID) error {
		items, next, err := invoice.ListInvoices(ctx, tx, f)
		if err != nil {
			return err //nolint:wrapcheck // invoice đã bọc
		}
		for _, inv := range items {
			out.Items = append(out.Items, *invoiceOut(inv))
		}
		if next != nil {
			out.NextCursor = gen.NewOptUUID(*next)
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc hóa đơn: %w", err)
	}
	return out, nil
}

func invoiceFilter(p gen.ListInvoicesParams) invoice.Filter {
	f := invoice.Filter{
		Ref: p.Ref.Or(""), Number: p.Number.Or(""), Action: string(p.Action.Or("")), Limit: p.Limit.Or(0),
		Cursor: optUUID(p.Cursor),
	}
	if tab := p.Tab.Or(gen.ListInvoicesTabAll); tab != gen.ListInvoicesTabAll {
		f.Status = string(tab)
	}
	if p.Reason.Set {
		f.Reasons = []string{string(p.Reason.Value)}
	}
	// Ba khoảng ngày: tham số vắng mặt thì để nil (không lọc).
	for _, d := range []struct {
		to   **time.Time
		from gen.OptDateTime
	}{
		{&f.SoldFrom, p.SoldFrom},
		{&f.SoldTo, p.SoldTo},
		{&f.CreatedFrom, p.CreatedFrom},
		{&f.CreatedTo, p.CreatedTo},
		{&f.IssuedFrom, p.IssuedFrom},
		{&f.IssuedTo, p.IssuedTo},
	} {
		if d.from.Set {
			*d.to = &d.from.Value
		}
	}
	return f
}

// CountInvoices (GET /api/v1/invoice/invoices/counts): số hóa đơn trên từng tab.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CountInvoices(ctx context.Context) (gen.CountInvoicesRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	out := &gen.InvoiceCounts{}
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, _ uuid.UUID) error {
		n, err := invoice.CountInvoices(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // invoice đã bọc
		}
		*out = gen.InvoiceCounts{
			All: n.Todo + n.Draft + n.Issuing + n.Issued + n.Skipped, Todo: n.Todo, Draft: n.Draft, Issuing: n.Issuing,
			Issued: n.Issued, Skipped: n.Skipped,
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đếm hóa đơn: %w", err)
	}
	return out, nil
}

// GetInvoice (GET /api/v1/invoice/invoices/{id}): một hóa đơn kèm dòng hàng và lịch sử.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetInvoice(ctx context.Context, params gen.GetInvoiceParams) (gen.GetInvoiceRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var out *gen.Invoice
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, _ uuid.UUID) error {
		inv, err := invoice.GetInvoice(ctx, tx, params.ID)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của invoice
		}
		out = invoiceOut(inv)
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc hóa đơn: %w", err)
	}
	return out, nil
}

// ListOrderInvoices (GET /api/v1/orders/{id}/invoices): các hóa đơn của một đơn, không kèm người mua.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListOrderInvoices(ctx context.Context, params gen.ListOrderInvoicesParams) (gen.ListOrderInvoicesRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	out := &gen.OrderInvoiceList{Items: []gen.OrderInvoiceSummary{}}
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		if _, err := order.Get(ctx, tx, seller, params.ID); err != nil {
			return err //nolint:wrapcheck // sentinel của order
		}
		items, err := invoice.OrderInvoices(ctx, tx, params.ID)
		if err != nil {
			return err //nolint:wrapcheck // invoice đã bọc
		}
		for _, inv := range items {
			out.Items = append(out.Items, orderInvoiceOut(inv))
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc hóa đơn của đơn: %w", err)
	}
	return out, nil
}

// CreateInvoice (POST /api/v1/invoice/invoices): tạo hóa đơn nháp cho một đơn đã giao; đã có thì trả hóa đơn đó.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateInvoice(ctx context.Context, req *gen.CreateInvoiceRequest, _ gen.CreateInvoiceParams) (gen.CreateInvoiceRes, error) {
	out, err := h.refusableWrite(ctx, http.StatusOK, isInvoiceDraftRefusal, "tạo hóa đơn nháp",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			seller, err := catalog.DefaultSeller(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của catalog
			}
			id, created, err := invoice.CreateForOrder(ctx, tx, u.TenantID, seller, req.OrderId, u.UserID)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của invoice
			}
			inv, err := invoice.GetInvoice(ctx, tx, id)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của invoice
			}
			if !created {
				return invoiceOut(inv), nil
			}
			return invoiceOut(inv), h.audit(ctx, tx, u, "invoice.draft.create", entityInvoice, id, nil, inv.AuditFields())
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Invoice), nil //nolint:forcetypeassert // fn trên trả *gen.Invoice
}

// RebuildInvoices (POST /api/v1/invoice/invoices/rebuild): dựng lại các hóa đơn chưa gửi hãng. Audit một dòng trên
// tenant, ghi số lượng. Hóa đơn nháp, cần xử lý của đơn không còn Thành công chỉ bị xóa khi người gọi có thêm quyền
// invoice.draft.delete; có xóa thì ghi thêm một dòng audit invoice.draft.delete cùng dạng với lệnh Xóa.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RebuildInvoices(ctx context.Context, req *gen.InvoiceIdsRequest, _ gen.RebuildInvoicesParams) (gen.RebuildInvoicesRes, error) {
	out, err := h.invoiceBulk(ctx, http.StatusOK, "invoice.draft.rebuild", "tạo lại hóa đơn", len(req.Ids),
		func(tx pgx.Tx, u identity.AuthUser) (invoice.BulkResult, error) {
			seller, err := catalog.DefaultSeller(ctx, tx)
			if err != nil {
				return invoice.BulkResult{}, fmt.Errorf("đọc người bán mặc định: %w", err)
			}
			res, err := invoice.Rebuild(ctx, tx, u.TenantID, seller, req.Ids, u.UserID, identity.Can(u, "invoice.draft.delete", nil))
			if err != nil || res.Deleted == 0 {
				return res, err //nolint:wrapcheck // sentinel của invoice
			}
			fields := invoice.BulkResult{Done: res.Deleted}.AuditFields()
			fields["requested"] = len(req.Ids)
			return res, h.audit(ctx, tx, u, "invoice.draft.delete", entityInvoice, u.TenantID, nil, fields)
		})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// DeleteInvoices (POST /api/v1/invoice/invoices/delete): xóa các hóa đơn nháp, cần xử lý. Audit một dòng trên tenant,
// ghi số lượng.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) DeleteInvoices(ctx context.Context, req *gen.InvoiceIdsRequest, _ gen.DeleteInvoicesParams) (gen.DeleteInvoicesRes, error) {
	out, err := h.invoiceBulk(ctx, http.StatusOK, "invoice.draft.delete", "xóa hóa đơn nháp", len(req.Ids),
		func(tx pgx.Tx, _ identity.AuthUser) (invoice.BulkResult, error) {
			return invoice.Delete(ctx, tx, req.Ids)
		})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// invoiceBulk chạy một lệnh nhiều hóa đơn trong WriteTx và ghi một dòng audit action với số đã làm, số bỏ qua; status là
// mã HTTP của câu trả lời (200, hoặc 202 khi lệnh chỉ ghi việc nền).
func (h *handler) invoiceBulk(ctx context.Context, status int, action, what string, requested int,
	run func(tx pgx.Tx, u identity.AuthUser) (invoice.BulkResult, error),
) (*gen.InvoiceBulkResult, error) {
	out, err := h.refusableWrite(ctx, status, isInvoiceDraftRefusal, what,
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			res, err := run(tx, u)
			if err != nil {
				return nil, err
			}
			body := &gen.InvoiceBulkResult{Done: res.Done, Skipped: []gen.InvoiceBulkSkip{}}
			if res.Deleted > 0 { // chỉ lệnh Tạo lại có: hóa đơn của đơn không còn Thành công bị xóa
				body.Deleted = gen.NewOptInt(res.Deleted)
			}
			for _, s := range res.Skipped {
				body.Skipped = append(body.Skipped, gen.InvoiceBulkSkip{Ref: s.Ref, Code: s.Code})
			}
			fields := res.AuditFields()
			fields["requested"] = requested
			return body, h.audit(ctx, tx, u, action, entityInvoice, u.TenantID, nil, fields)
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.InvoiceBulkResult), nil //nolint:forcetypeassert // fn trên trả *gen.InvoiceBulkResult
}

// GetOrderInvoiceBuyer (GET /api/v1/orders/{id}/invoice-buyer): thông tin xuất hóa đơn của đơn; chưa điền thì bản trống.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetOrderInvoiceBuyer(ctx context.Context, params gen.GetOrderInvoiceBuyerParams) (gen.GetOrderInvoiceBuyerRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var out *gen.OrderInvoiceBuyer
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		b, err := invoice.GetOrderBuyer(ctx, tx, seller, params.ID)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của invoice, order
		}
		out = orderBuyerOut(b)
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc thông tin xuất hóa đơn của đơn: %w", err)
	}
	return out, nil
}

// PutOrderInvoiceBuyer (PUT /api/v1/orders/{id}/invoice-buyer): lưu thông tin xuất hóa đơn của đơn. Audit chỉ ghi khách
// có lấy hóa đơn không và loại người mua.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutOrderInvoiceBuyer(ctx context.Context, req *gen.OrderInvoiceBuyer, params gen.PutOrderInvoiceBuyerParams) (gen.PutOrderInvoiceBuyerRes, error) {
	in := invoice.OrderBuyer{
		WantsInvoice: req.WantsInvoice, Kind: string(req.Kind), Name: req.Name, TaxCode: req.TaxCode,
		Address: logging.Address(req.Address), Receiver: req.Receiver, Phone: logging.Phone(req.Phone), Email: req.Email,
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isInvoiceDraftRefusal, "lưu thông tin xuất hóa đơn của đơn",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			seller, err := catalog.DefaultSeller(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của catalog
			}
			b, err := invoice.PutOrderBuyer(ctx, tx, u.TenantID, seller, params.ID, in, u.UserID)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của invoice, order
			}
			return orderBuyerOut(b), h.audit(ctx, tx, u, "invoice.order_buyer.update", entityInvoiceBuyer, params.ID, nil,
				map[string]any{"wantsInvoice": b.WantsInvoice, "kind": b.Kind})
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.OrderInvoiceBuyer), nil //nolint:forcetypeassert // fn trên trả *gen.OrderInvoiceBuyer
}

func orderBuyerOut(b invoice.OrderBuyer) *gen.OrderInvoiceBuyer {
	return &gen.OrderInvoiceBuyer{
		WantsInvoice: b.WantsInvoice, Kind: gen.OrderInvoiceBuyerKind(b.Kind), Name: b.Name, TaxCode: b.TaxCode,
		Address: string(b.Address), Receiver: b.Receiver, Phone: string(b.Phone), Email: b.Email,
	}
}

func invoiceOut(inv invoice.Invoice) *gen.Invoice {
	out := &gen.Invoice{
		ID: inv.ID, Ref: inv.Ref, OrderId: inv.OrderID, OrderCode: inv.OrderCode, Channel: inv.Channel,
		Kind: gen.InvoiceKind(inv.Kind), Status: gen.InvoiceStatus(inv.Status), Action: gen.InvoiceAction(inv.Action),
		Buyer: gen.InvoiceBuyer{
			Name: inv.Buyer.Name, Phone: string(inv.Buyer.Phone), Address: string(inv.Buyer.Address), TaxCode: inv.Buyer.TaxCode,
		},
		Lines: make([]gen.InvoiceLine, 0, len(inv.Lines)), Total: inv.Total, Pay: inv.PayMethod, SoldAt: inv.SoldAt,
		CreatedAt: inv.CreatedAt, Number: nonEmpty(inv.Number), TaxAuthCode: nonEmpty(inv.TaxAuthCode),
		Error: nonEmpty(inv.ErrorText), Version: inv.Version,
	}
	if inv.Reason != "" {
		out.Reason = gen.NewOptInvoiceReason(gen.InvoiceReason(inv.Reason))
	}
	out.IssuedAt = optTime(inv.IssuedAt)
	if inv.OriginRef != "" {
		out.Origin = gen.NewOptInvoiceOrigin(gen.InvoiceOrigin{Ref: inv.OriginRef, Number: inv.OriginNumber})
	}
	for _, l := range inv.Lines {
		line := gen.InvoiceLine{
			LineNo: l.LineNo, Kind: gen.InvoiceLineKind(l.Kind), Code: l.Code, Name: l.Name, Unit: l.Unit, Qty: l.Qty,
			UnitPrice: l.UnitPrice, Amount: l.Amount,
		}
		if l.VariantID != nil {
			line.VariantId = gen.NewOptUUID(*l.VariantID)
		}
		out.Lines = append(out.Lines, line)
	}
	for _, e := range inv.Events {
		out.Events = append(out.Events, gen.InvoiceEvent{At: e.At, Kind: e.Kind, ByName: nonEmpty(e.ByName)})
	}
	return out
}

func orderInvoiceOut(inv invoice.Invoice) gen.OrderInvoiceSummary {
	out := gen.OrderInvoiceSummary{
		ID: inv.ID, Ref: inv.Ref, Kind: gen.OrderInvoiceSummaryKind(inv.Kind), Status: gen.InvoiceStatus(inv.Status),
		Action: gen.InvoiceAction(inv.Action), Error: nonEmpty(inv.ErrorText), Total: inv.Total,
		Number: nonEmpty(inv.Number), CreatedAt: inv.CreatedAt,
	}
	if inv.Reason != "" {
		out.Reason = gen.NewOptInvoiceReason(gen.InvoiceReason(inv.Reason))
	}
	out.IssuedAt = optTime(inv.IssuedAt)
	return out
}
