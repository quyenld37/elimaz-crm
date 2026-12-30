package httpapi

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/invoice"
)

// Phát hành, Cập nhật thông tin, tải tệp hóa đơn (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-4). Phát hành và
// Cập nhật thông tin (invoice.issue) chỉ đổi trạng thái và ghi việc nền, trả 202; gọi hãng là việc của worker. Tải tệp
// (invoice.read) gọi hãng ngay, ngoài transaction. Cả ba đi qua cổng giới hạn xem đơn (order_view.go).

// IssueInvoices (POST /api/v1/invoice/invoices/issue): hóa đơn nháp sang Đang phát hành, mỗi hóa đơn một lệnh gửi hãng.
// Audit một dòng trên tenant, ghi số lượng.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) IssueInvoices(ctx context.Context, req *gen.InvoiceIdsRequest, _ gen.IssueInvoicesParams) (gen.IssueInvoicesRes, error) {
	s := h.d.Invoice
	if s == nil {
		return nil, errInvoiceNotWired
	}
	out, err := h.invoiceBulk(ctx, http.StatusAccepted, "invoice.issue", "phát hành hóa đơn", len(req.Ids),
		func(tx pgx.Tx, u identity.AuthUser) (invoice.BulkResult, error) {
			return s.Issue(ctx, tx, u.TenantID, req.Ids, u.UserID)
		})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// RefreshInvoices (POST /api/v1/invoice/invoices/refresh): mỗi hóa đơn một lệnh hỏi hãng theo mã tham chiếu. Audit một
// dòng trên tenant, ghi số lượng.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RefreshInvoices(ctx context.Context, req *gen.InvoiceIdsRequest, _ gen.RefreshInvoicesParams) (gen.RefreshInvoicesRes, error) {
	s := h.d.Invoice
	if s == nil {
		return nil, errInvoiceNotWired
	}
	out, err := h.invoiceBulk(ctx, http.StatusAccepted, "invoice.refresh", "cập nhật thông tin hóa đơn", len(req.Ids),
		func(tx pgx.Tx, u identity.AuthUser) (invoice.BulkResult, error) {
			return s.Refresh(ctx, tx, u.TenantID, req.Ids)
		})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// GetInvoiceFile (GET /api/v1/invoice/invoices/{id}/file): tệp hãng giữ của hóa đơn đã phát hành. Tệp của hãng không che
// được SĐT: người không có quyền xem SĐT khách chỉ tải được hóa đơn không có SĐT người mua.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetInvoiceFile(ctx context.Context, params gen.GetInvoiceFileParams) (gen.GetInvoiceFileRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var inv invoice.Invoice
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, _ uuid.UUID) (err error) {
		inv, err = invoice.GetInvoice(ctx, tx, params.ID)
		return err //nolint:wrapcheck // sentinel của invoice
	}); err != nil {
		return nil, fmt.Errorf("đọc hóa đơn cần tải tệp: %w", err)
	}
	switch {
	case inv.Status != invoice.StatusIssued:
		return nil, fmt.Errorf("tải tệp hóa đơn: %w", invoice.ErrNotIssued)
	case inv.Buyer.Phone != "" && !canReadPhone(ctx):
		return nil, fmt.Errorf("tải tệp hóa đơn có SĐT người mua: %w", errForbiddenTarget)
	case h.d.Invoice == nil:
		return nil, errInvoiceNotWired
	}
	name, body, err := h.d.Invoice.File(ctx, u.TenantID, inv.Ref)
	if err != nil {
		return nil, fmt.Errorf("tải tệp hóa đơn: %w", err)
	}
	return &gen.GetInvoiceFileOKHeaders{
		ContentDisposition: gen.NewOptString(`attachment; filename="` + fileName(name) + `"`),
		Response:           gen.GetInvoiceFileOK{Data: bytes.NewReader(body)},
	}, nil
}

// fileName bỏ ký tự làm hỏng header Content-Disposition khỏi tên tệp hãng trả; rỗng thì dùng tên chung.
func fileName(name string) string {
	name = strings.Map(func(r rune) rune {
		if r < 0x20 || r > 0x7e || r == '"' || r == '\\' || r == '/' {
			return -1
		}
		return r
	}, name)
	if name == "" {
		return "hoa-don.pdf"
	}
	return name
}
