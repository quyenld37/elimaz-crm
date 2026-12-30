package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Pháp nhân xuất hóa đơn và tài khoản hãng (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-1). Mọi route cần
// invoice.settings.manage. Mật khẩu hãng chỉ đi vào, không bao giờ đi ra; audit không ghi tên đăng nhập, mật khẩu.

const (
	entityInvoiceEntity = "invoice.entity"
	// opPutInvoiceEntity: thân có mật khẩu hãng, mã băm thân lưu cùng khóa chống trùng được bọc HMAC (requestHash).
	opPutInvoiceEntity = "putInvoiceEntity"
)

var errInvoiceNotWired = errors.New("httpapi: chưa nối invoice.Service")

// GetInvoiceEntity (GET /api/v1/invoice/entity): pháp nhân của shop; chưa có → 404 invoice_entity_missing.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetInvoiceEntity(ctx context.Context) (gen.GetInvoiceEntityRes, error) {
	var e invoice.Entity
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		e, err = invoice.GetEntity(ctx, tx)
		return err //nolint:wrapcheck // invoice đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc pháp nhân xuất hóa đơn: %w", err)
	}
	return invoiceEntityOut(e), nil
}

// PutInvoiceEntity (PUT /api/v1/invoice/entity): thêm (version 0) hoặc sửa khi version khớp; tài khoản hãng đổi thì pháp
// nhân sang checking và lệnh kiểm chạy nền.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutInvoiceEntity(ctx context.Context, req *gen.PutInvoiceEntityRequest, _ gen.PutInvoiceEntityParams) (gen.PutInvoiceEntityRes, error) {
	s := h.d.Invoice
	if s == nil {
		return nil, errInvoiceNotWired
	}
	in := invoice.EntityInput{
		Name: req.Name, TaxCode: req.TaxCode, Address: req.Address, Place: req.Place, Active: req.Active,
		Provider: req.Provider, Username: req.Username, Password: logging.Secret(req.Password.Or("")), Series: req.Series,
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isInvoiceRefusal, "lưu pháp nhân xuất hóa đơn",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			var before map[string]any
			action := "invoice.entity.create"
			if req.Version != 0 {
				old, err := invoice.GetEntity(ctx, tx)
				if err != nil {
					return nil, err //nolint:wrapcheck // sentinel của invoice
				}
				before, action = old.AuditFields(), "invoice.entity.update"
			}
			e, err := s.SaveEntity(ctx, tx, u.TenantID, req.Version, in)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của invoice
			}
			after := e.AuditFields()
			if in.Password != "" {
				after["credentials"] = "changed"
			}
			return invoiceEntityOut(e), h.audit(ctx, tx, u, action, entityInvoiceEntity, e.ID, before, after)
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.InvoiceEntity), nil //nolint:forcetypeassert // fn trên trả *gen.InvoiceEntity
}

// CheckInvoiceEntity (POST /api/v1/invoice/entity/check): ghi lệnh kiểm kết nối lại, 202 {jobId}.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CheckInvoiceEntity(ctx context.Context, _ gen.CheckInvoiceEntityParams) (gen.CheckInvoiceEntityRes, error) {
	s := h.d.Invoice
	if s == nil {
		return nil, errInvoiceNotWired
	}
	out, err := h.refusableWrite(ctx, http.StatusAccepted, isInvoiceRefusal, "kiểm kết nối hãng hóa đơn",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			id, job, err := s.CheckEntity(ctx, tx, u.TenantID)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của invoice
			}
			return &gen.JobAccepted{JobId: job}, h.audit(ctx, tx, u, "invoice.entity.check", entityInvoiceEntity, id, nil,
				map[string]any{"jobId": job.String()})
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.JobAccepted), nil //nolint:forcetypeassert // fn trên trả *gen.JobAccepted
}

// ListInvoiceProviders (GET /api/v1/invoice/providers): hãng bật ở máy chủ này; chưa nối module hay chưa bật hãng nào
// → danh sách rỗng.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListInvoiceProviders(context.Context) (gen.ListInvoiceProvidersRes, error) {
	out := &gen.InvoiceProviderList{Items: []gen.InvoiceProvider{}}
	if h.d.Invoice == nil {
		return out, nil
	}
	for _, p := range h.d.Invoice.Providers() {
		out.Items = append(out.Items, gen.InvoiceProvider{Key: p.Key, Name: p.Name})
	}
	return out, nil
}

func invoiceEntityOut(e invoice.Entity) *gen.InvoiceEntity {
	out := &gen.InvoiceEntity{
		ID: e.ID, Kind: gen.InvoiceEntityKind(e.Kind), Active: e.Active, Name: e.Name, TaxCode: e.TaxCode, Address: e.Address,
		Place: e.Place, Provider: e.Provider, Username: e.Username, Series: e.Series, Status: gen.InvoiceEntityStatus(e.Status),
		HasCredentials: e.HasCredentials, Version: e.Version,
	}
	if e.LastCheckAt != nil {
		out.LastCheckAt = gen.NewOptDateTime(*e.LastCheckAt)
	}
	return out
}
