package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Xóa mềm 30 ngày, "Đã xóa", khôi phục cho mẫu, khách, nhà cung cấp (Task 570 / S1, HV23; ADR-49). Handler mỏng: đọc
// yêu cầu, gọi public API của module chủ; lỗi nghiệp vụ đổi sang HTTP ở errors_<vùng>.go.

// DeleteProduct (POST /api/v1/catalog/products/{id}/delete, catalog.delete).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) DeleteProduct(ctx context.Context, req *gen.SoftDeleteRequest, params gen.DeleteProductParams) (gen.DeleteProductRes, error) {
	out, err := h.catalogWriteAsDefaultSeller(ctx, http.StatusOK, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser, seller uuid.UUID) (any, error) {
		d, err := w.DeleteProduct(ctx, tx, seller, params.ID, req.Version, u)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của catalog
		}
		return deletedItemOut(d.ID, d.Code, d.Name, d.Version, d.DeletedAt, d.RestoreUntil, d.DeletedBy), nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.DeletedItem), nil //nolint:forcetypeassert // fn trên trả *gen.DeletedItem
}

// RestoreProduct (POST /api/v1/catalog/products/{id}/restore, catalog.delete): trả mẫu kèm ảnh sau khi khôi phục.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RestoreProduct(ctx context.Context, req *gen.SoftDeleteRequest, params gen.RestoreProductParams) (gen.RestoreProductRes, error) {
	out, err := h.catalogWriteAsDefaultSeller(ctx, http.StatusOK, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser, seller uuid.UUID) (any, error) {
		if _, err := w.RestoreProduct(ctx, tx, seller, params.ID, req.Version, u); err != nil {
			return nil, err //nolint:wrapcheck // sentinel của catalog
		}
		return h.productWithImages(ctx, tx, u, seller, params.ID)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Product), nil //nolint:forcetypeassert // fn trên trả *gen.Product
}

// ListDeletedProducts (GET /api/v1/catalog/deleted-products, catalog.delete).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListDeletedProducts(ctx context.Context) (gen.ListDeletedProductsRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var ds []catalog.DeletedProduct
	var covers map[uuid.UUID]catalog.Image
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		var err error
		if ds, err = catalog.ListDeletedProducts(ctx, tx, seller); err != nil {
			return err //nolint:wrapcheck // catalog đã bọc
		}
		var refs coverRefs
		for _, d := range ds {
			refs.add(d.ID, d.CoverImageID, d.CoverFileID)
		}
		covers, err = h.resolveCovers(ctx, tx, refs)
		return err
	}); err != nil {
		return nil, fmt.Errorf("đọc mẫu đã xóa: %w", err)
	}
	out := make(gen.ListDeletedProductsOKApplicationJSON, 0, len(ds))
	for _, d := range ds {
		it := deletedItemOut(d.ID, d.Code, d.Name, d.Version, d.DeletedAt, d.RestoreUntil, d.DeletedBy)
		if c, ok := covers[d.ID]; ok {
			it.Cover = gen.NewOptProductCover(coverOut(c))
		}
		out = append(out, *it)
	}
	return &out, nil
}

// DeleteCustomer (POST /api/v1/customers/{id}/delete, customer.delete): xóa cả nhóm của id.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) DeleteCustomer(ctx context.Context, req *gen.SoftDeleteRequest, params gen.DeleteCustomerParams) (gen.DeleteCustomerRes, error) {
	w := customer.Writer{Events: h.d.Events, Queue: queue.NewQueue(), Realtime: h.d.Realtime}
	out, err := h.refusableWrite(ctx, http.StatusOK, isCustomerRefusal, "xóa khách", func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		a := customer.Actor{Type: customer.ActorStaff, ID: u.UserID, RequestID: RequestID(ctx)}
		d, err := w.DeleteCustomer(ctx, tx, params.ID, req.Version, a, time.Now().UTC())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của customer
		}
		return deletedItemOut(d.ID, d.Code, string(d.FullName), d.Version, d.DeletedAt, d.RestoreUntil, d.DeletedBy), nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.DeletedItem), nil //nolint:forcetypeassert // fn trên trả *gen.DeletedItem
}

// RestoreCustomer (POST /api/v1/customers/{id}/restore, customer.delete): trả hồ sơ theo gốc sau khi khôi phục.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RestoreCustomer(ctx context.Context, req *gen.SoftDeleteRequest, params gen.RestoreCustomerParams) (gen.RestoreCustomerRes, error) {
	return h.customerWrite(ctx, http.StatusOK, func(tx pgx.Tx, w customer.Writer, a customer.Actor, now time.Time) (uuid.UUID, error) {
		c, err := w.RestoreCustomer(ctx, tx, params.ID, req.Version, a, now)
		return c.ID, err //nolint:wrapcheck // sentinel của customer
	})
}

// ListDeletedCustomers (GET /api/v1/deleted-customers, customer.delete).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListDeletedCustomers(ctx context.Context) (gen.ListDeletedCustomersRes, error) {
	var ds []customer.DeletedCustomer
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		var err error
		ds, err = customer.ListDeleted(ctx, tx, time.Now().UTC())
		return err //nolint:wrapcheck // customer đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc khách đã xóa: %w", err)
	}
	out := make(gen.ListDeletedCustomersOKApplicationJSON, 0, len(ds))
	for _, d := range ds {
		out = append(out, *deletedItemOut(d.ID, d.Code, string(d.FullName), d.Version, d.DeletedAt, d.RestoreUntil, d.DeletedBy))
	}
	return &out, nil
}

// DeleteSupplier (POST /api/v1/inventory/suppliers/{id}/delete, inventory.suppliers.manage).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) DeleteSupplier(ctx context.Context, req *gen.SoftDeleteRequest, params gen.DeleteSupplierParams) (gen.DeleteSupplierRes, error) {
	out, err := h.inventoryWrite(ctx, http.StatusOK, func(tx pgx.Tx, _ inventory.Writer, u identity.AuthUser) (any, error) {
		d, err := inventory.DeleteSupplier(ctx, tx, params.ID, req.Version, staffActor(u))
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của inventory
		}
		return deletedItemOut(d.ID, "", d.Name, d.Version, d.DeletedAt, d.RestoreUntil, d.DeletedBy),
			h.audit(ctx, tx, u, "inventory.supplier.delete", "inventory.supplier", d.ID,
				map[string]any{"version": req.Version}, map[string]any{"version": d.Version})
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.DeletedItem), nil //nolint:forcetypeassert // fn trên trả *gen.DeletedItem
}

// RestoreSupplier (POST /api/v1/inventory/suppliers/{id}/restore, inventory.suppliers.manage).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RestoreSupplier(ctx context.Context, req *gen.SoftDeleteRequest, params gen.RestoreSupplierParams) (gen.RestoreSupplierRes, error) {
	out, err := h.inventoryWrite(ctx, http.StatusOK, func(tx pgx.Tx, _ inventory.Writer, u identity.AuthUser) (any, error) {
		s, err := inventory.RestoreSupplier(ctx, tx, params.ID, req.Version, staffActor(u))
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của inventory
		}
		return supplierOut(s), h.audit(ctx, tx, u, "inventory.supplier.restore", "inventory.supplier", s.ID, nil, supplierAudit(s))
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Supplier), nil //nolint:forcetypeassert // fn trên trả *gen.Supplier
}

// ListDeletedSuppliers (GET /api/v1/inventory/deleted-suppliers, inventory.read).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListDeletedSuppliers(ctx context.Context) (gen.ListDeletedSuppliersRes, error) {
	var ds []inventory.DeletedSupplier
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, _ identity.AuthUser) error {
		var err error
		ds, err = inventory.ListDeletedSuppliers(ctx, tx)
		return err //nolint:wrapcheck // inventory đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc nhà cung cấp đã xóa: %w", err)
	}
	out := make(gen.ListDeletedSuppliersOKApplicationJSON, 0, len(ds))
	for _, d := range ds {
		out = append(out, *deletedItemOut(d.ID, "", d.Name, d.Version, d.DeletedAt, d.RestoreUntil, d.DeletedBy))
	}
	return &out, nil
}

func deletedItemOut(id uuid.UUID, code, name string, version int64, at, until time.Time, by *uuid.UUID) *gen.DeletedItem {
	out := &gen.DeletedItem{ID: id, Name: name, Version: version, DeletedAt: at, RestoreUntil: until}
	if code != "" {
		out.Code = gen.NewOptString(code)
	}
	if by != nil {
		out.DeletedBy = gen.NewOptUUID(*by)
	}
	return out
}
