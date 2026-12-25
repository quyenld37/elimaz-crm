package httpapi

import (
	"bytes"
	"context"
	"fmt"
	"maps"
	"net/http"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Kho: nhà cung cấp và chứng từ kho (kế hoạch M1, Task M1-29). Quyền inventory.* (trừ suppliers.manage) là quyền theo
// kho: guard chỉ kiểm có grant; handler kiểm đích bằng identity.Can với Scope{warehouse, <kho>} — kho của yêu cầu
// (tạo phiếu) hoặc kho của phiếu (đọc trong cùng transaction). Audit ghi ở đây (inventory không được nhập identity).

const (
	permInvRead       = identity.Permission("inventory.read")
	permBalanceRead   = identity.Permission("inventory.balance.read")
	permDocRead       = identity.Permission("inventory.documents.read")
	permDocDetail     = identity.Permission("inventory.documents.detail")
	permStocktakeRead = identity.Permission("inventory.stocktake.read")
	permMoveLinesRead = identity.Permission("inventory.move_lines.read")
	permDocCreate     = identity.Permission("inventory.documents.create")
	permDocPost       = identity.Permission("inventory.documents.post")
	permDocDelete     = identity.Permission("inventory.documents.delete")
	// Khóa kiểm trong handler (PQ-2): theo loại phiếu, theo phần sửa của phiếu đã ghi sổ.
	permReceiptCreate     = identity.Permission("inventory.receipt.create")
	permSupplierReturn    = identity.Permission("inventory.supplier_return.create")
	permDocUpdate         = identity.Permission("inventory.documents.update")
	permSupplierDocUpdate = identity.Permission("inventory.supplier_documents.update")
	permDocNote           = identity.Permission("inventory.documents.note")
	permMoveLinesUpdate   = identity.Permission("inventory.move_lines.update")
	permMoveLinesDelete   = identity.Permission("inventory.move_lines.delete")
	defaultDocLimit       = 50
)

func warehouseScope(id uuid.UUID) *identity.Scope {
	return &identity.Scope{Type: identity.ScopeWarehouse, ID: id.String()}
}

// canAt kiểm u có mọi quyền perms ở kho warehouseID; thiếu → errForbiddenTarget.
func canAt(u identity.AuthUser, warehouseID uuid.UUID, perms ...identity.Permission) error {
	for _, p := range perms {
		if !identity.Can(u, p, warehouseScope(warehouseID)) {
			return errForbiddenTarget
		}
	}
	return nil
}

// documentAt đọc phiếu id (trong tx) và kiểm u có mọi quyền perms ở kho của phiếu.
func documentAt(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID, perms ...identity.Permission) (inventory.Document, error) {
	d, err := inventory.GetDocument(ctx, tx, id)
	if err != nil {
		return inventory.Document{}, err //nolint:wrapcheck // sentinel của inventory
	}
	return d, canAt(u, d.WarehouseID, perms...)
}

func staffActor(u identity.AuthUser) inventory.Actor {
	return inventory.Actor{Type: inventory.ActorStaff, ID: u.UserID}
}

// ListWarehouses (GET /api/v1/inventory/warehouses, inventory.read): chỉ kho người gọi có inventory.read (toàn shop
// hoặc đúng kho đó).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListWarehouses(ctx context.Context) (gen.ListWarehousesRes, error) {
	out := gen.ListWarehousesOKApplicationJSON{}
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) error {
		ws, err := inventory.ListWarehouses(ctx, tx)
		for _, w := range ws {
			if canAt(u, w.ID, permInvRead) == nil {
				out = append(out, gen.Warehouse{ID: w.ID, Code: w.Code, Name: w.Name, Status: gen.WarehouseStatus(w.Status)})
			}
		}
		return err //nolint:wrapcheck // inventory đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc danh sách kho: %w", err)
	}
	return &out, nil
}

// ListSuppliers (GET /api/v1/inventory/suppliers, inventory.read không cần đích).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListSuppliers(ctx context.Context, params gen.ListSuppliersParams) (gen.ListSuppliersRes, error) {
	var ss []inventory.Supplier
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, _ identity.AuthUser) (err error) {
		ss, err = inventory.ListSuppliers(ctx, tx, params.Q.Value, params.IncludeArchived.Value)
		return err //nolint:wrapcheck // inventory đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc nhà cung cấp: %w", err)
	}
	out := make(gen.ListSuppliersOKApplicationJSON, 0, len(ss))
	for _, s := range ss {
		out = append(out, *supplierOut(s))
	}
	return &out, nil
}

// CreateSupplier (POST /api/v1/inventory/suppliers, inventory.suppliers.manage) → 201.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateSupplier(ctx context.Context, req *gen.CreateSupplierRequest, _ gen.CreateSupplierParams) (gen.CreateSupplierRes, error) {
	in := inventory.SupplierInput{Name: req.Name, Phone: req.Phone.Value, Note: req.Note.Value}
	out, err := h.inventoryWrite(ctx, http.StatusCreated, func(tx pgx.Tx, _ inventory.Writer, u identity.AuthUser) (any, error) {
		s, err := inventory.CreateSupplier(ctx, tx, in, staffActor(u))
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của inventory
		}
		return supplierOut(s), h.audit(ctx, tx, u, "inventory.supplier.create", "inventory.supplier", s.ID, nil, supplierAudit(s))
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Supplier), nil //nolint:forcetypeassert // fn trên trả *gen.Supplier
}

// UpdateSupplier (PATCH /api/v1/inventory/suppliers/{id}, inventory.suppliers.manage): sửa, lưu trữ khi version khớp.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateSupplier(ctx context.Context, req *gen.UpdateSupplierRequest, params gen.UpdateSupplierParams) (gen.UpdateSupplierRes, error) {
	p := inventory.SupplierPatch{
		Name: optString(req.Name.Set, req.Name.Value), Phone: optString(req.Phone.Set, req.Phone.Value),
		Note: optString(req.Note.Set, req.Note.Value), Status: optString(req.Status.Set, string(req.Status.Value)),
	}
	out, err := h.inventoryWrite(ctx, http.StatusOK, func(tx pgx.Tx, _ inventory.Writer, u identity.AuthUser) (any, error) {
		s, err := inventory.UpdateSupplier(ctx, tx, params.ID, req.Version, p, staffActor(u))
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của inventory
		}
		return supplierOut(s), h.audit(ctx, tx, u, "inventory.supplier.update", "inventory.supplier", s.ID, nil, supplierAudit(s))
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Supplier), nil //nolint:forcetypeassert // fn trên trả *gen.Supplier
}

// documentPerms thêm vào base quyền riêng của loại phiếu. Phiếu điều chỉnh đổi tồn không qua kiểm kho nên đòi cả
// inventory.documents.post và inventory.stocktake.apply (vai trò Kho có quyền ghi sổ, không có quyền áp chênh lệch). Phiếu
// của nhà cung cấp: supplierDocPerms.
func documentPerms(kind, party string, hasSupplier bool, base identity.Permission) []identity.Permission {
	if kind == inventory.KindAdjust {
		return []identity.Permission{base, permDocPost, permStocktakeApply}
	}
	return supplierDocPerms(kind, party, hasSupplier, base)
}

// supplierDocPerms thêm vào base khóa của phiếu nhà cung cấp (PQ-2): phiếu nhập inventory.receipt.create, phiếu trả hàng
// inventory.supplier_return.create. Phiếu khác chỉ cần base.
func supplierDocPerms(kind, party string, hasSupplier bool, base identity.Permission) []identity.Permission {
	switch {
	case !inventory.IsSupplierDocument(kind, party, hasSupplier):
		return []identity.Permission{base}
	case kind == inventory.KindImport:
		return []identity.Permission{base, permReceiptCreate}
	default:
		return []identity.Permission{base, permSupplierReturn}
	}
}

// editDenied là phần của phiếu đã ghi sổ cur mà u không được sửa (PQ-2), theo kho và loại (không đổi được) đang lưu; module
// so với phiếu dưới khóa.
func editDenied(u identity.AuthUser, cur inventory.Document) inventory.EditDeny {
	lacks := func(p identity.Permission) bool { return canAt(u, cur.WarehouseID, p) != nil }
	create := permSupplierReturn
	if cur.Kind == inventory.KindImport {
		create = permReceiptCreate
	}
	return inventory.EditDeny{
		Supplier: lacks(permSupplierDocUpdate), NewSupplier: lacks(create), Other: lacks(permDocUpdate), Note: lacks(permDocNote),
		Lines: lacks(permMoveLinesUpdate), RemoveLines: lacks(permMoveLinesDelete), HiddenCost: !costAccess(u).Allowed,
	}
}

// CreateStockDocument (POST /api/v1/inventory/documents, inventory.documents.create theo kho; quyền thêm theo loại
// phiếu: documentPerms) → 201.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateStockDocument(ctx context.Context, req *gen.CreateStockDocumentRequest, _ gen.CreateStockDocumentParams) (gen.CreateStockDocumentRes, error) {
	in := inventory.DocumentInput{
		WarehouseID: req.WarehouseId, Kind: string(req.Kind), Party: string(req.Party.Value), Note: req.Note.Value,
	}
	if req.SupplierId.Set {
		in.SupplierID = &req.SupplierId.Value
	}
	perms := documentPerms(in.Kind, in.Party, in.SupplierID != nil, permDocCreate)
	out, err := h.inventoryWrite(ctx, http.StatusCreated, func(tx pgx.Tx, _ inventory.Writer, u identity.AuthUser) (any, error) {
		if err := canAt(u, in.WarehouseID, perms...); err != nil {
			return nil, err
		}
		d, err := inventory.CreateDocument(ctx, tx, in, staffActor(u))
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của inventory
		}
		return h.documentAudited(ctx, tx, u, "inventory.document.create", nil, d)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.StockDocument), nil //nolint:forcetypeassert // fn trên trả *gen.StockDocument
}

// ReplaceStockDocumentLines (PUT …/documents/{id}/lines, inventory.documents.create ở kho của phiếu; quyền thêm theo
// loại phiếu đang lưu: documentPerms).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ReplaceStockDocumentLines(ctx context.Context, req *gen.ReplaceStockDocumentLinesRequest,
	params gen.ReplaceStockDocumentLinesParams,
) (gen.ReplaceStockDocumentLinesRes, error) {
	lines := make([]inventory.DocumentLine, 0, len(req.Lines))
	for _, l := range req.Lines {
		lines = append(lines, inventory.DocumentLine{VariantID: l.VariantId, Quantity: l.Quantity, UnitCost: optMoney(l.UnitCost)})
	}
	out, err := h.inventoryWrite(ctx, http.StatusOK, func(tx pgx.Tx, _ inventory.Writer, u identity.AuthUser) (any, error) {
		cur, err := inventory.GetDocument(ctx, tx, params.ID)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của inventory
		}
		if err := canAt(u, cur.WarehouseID, documentPerms(cur.Kind, cur.Party, cur.SupplierID != nil, permDocCreate)...); err != nil {
			return nil, err
		}
		d, err := inventory.ReplaceLines(ctx, tx, params.ID, req.Version, lines)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của inventory
		}
		return h.documentAudited(ctx, tx, u, "inventory.document.lines", &cur, d)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.StockDocument), nil //nolint:forcetypeassert // fn trên trả *gen.StockDocument
}

// PostStockDocument (POST …/documents/{id}/post, inventory.documents.post ở kho của phiếu; quyền thêm theo loại phiếu
// đang lưu: documentPerms): ghi sổ, đổi tồn, tính lại Giá vốn. updateImportPrice: đổi cả Giá nhập của sản phẩm, đòi
// thêm catalog.cost.read.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PostStockDocument(ctx context.Context, req *gen.PostStockDocumentRequest, params gen.PostStockDocumentParams) (gen.PostStockDocumentRes, error) {
	out, err := h.inventoryWrite(ctx, http.StatusOK, func(tx pgx.Tx, w inventory.Writer, u identity.AuthUser) (any, error) {
		cur, err := documentAt(ctx, tx, u, params.ID, permDocPost)
		if err != nil {
			return nil, err
		}
		if err := canAt(u, cur.WarehouseID, documentPerms(cur.Kind, cur.Party, cur.SupplierID != nil, permDocPost)...); err != nil {
			return nil, err
		}
		if req.UpdateImportPrice.Value {
			if err := h.setImportPrices(ctx, tx, u, cur, req.Version); err != nil {
				return nil, err
			}
		}
		d, err := w.PostDocument(ctx, tx, params.ID, req.Version, staffActor(u))
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của inventory
		}
		return h.documentAudited(ctx, tx, u, "inventory.document.post", &cur, d)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.StockDocument), nil //nolint:forcetypeassert // fn trên trả *gen.StockDocument
}

// setImportPrices đặt Giá nhập của sản phẩm theo giá của phiếu nhập cur (đọc không khóa) trước khi ghi sổ: catalog khóa
// trước phiếu và tồn (ADR-46 nhóm 4 trước 11). Dòng không giá và phiếu loại khác: không đổi. PostDocument sau đó khóa
// phiếu và so lại version, nên dòng đã đọc là dòng được ghi sổ. Thiếu catalog.cost.read → errForbiddenTarget.
func (h *handler) setImportPrices(ctx context.Context, tx pgx.Tx, u identity.AuthUser, cur inventory.Document, version int64) error {
	switch {
	case !costAccess(u).Allowed:
		return errForbiddenTarget
	case cur.Status != inventory.StatusDraft:
		return inventory.ErrDocumentNotDraft
	case cur.Version != version:
		return inventory.ErrVersionConflict
	case cur.Kind != inventory.KindImport:
		return nil
	}
	bySeller := map[uuid.UUID]map[uuid.UUID]int64{}
	for _, l := range cur.Lines {
		if l.UnitCost == nil {
			continue
		}
		if bySeller[l.SellerID] == nil {
			bySeller[l.SellerID] = map[uuid.UUID]int64{}
		}
		bySeller[l.SellerID][l.VariantID] = *l.UnitCost
	}
	sellers := slices.SortedFunc(maps.Keys(bySeller), func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
	for _, s := range sellers {
		if err := h.catalogWriter(ctx).SetImportCosts(ctx, tx, s, bySeller[s], u); err != nil {
			return fmt.Errorf("đổi giá nhập theo phiếu: %w", err)
		}
	}
	return nil
}

// postedWrite là inventoryWrite trên phiếu id khi người gọi có quyền perm ở kho của phiếu; cur là phiếu trước
// khi ghi (đọc không khóa).
func (h *handler) postedWrite(ctx context.Context, status int, id uuid.UUID, perm identity.Permission,
	change func(tx pgx.Tx, w inventory.Writer, u identity.AuthUser, cur inventory.Document) (any, error),
) (any, error) {
	return h.inventoryWrite(ctx, status, func(tx pgx.Tx, w inventory.Writer, u identity.AuthUser) (any, error) {
		cur, err := documentAt(ctx, tx, u, id, perm)
		if err != nil {
			return nil, err
		}
		return change(tx, w, u, cur)
	})
}

// EditPostedStockDocument (PUT …/documents/{id}/posted, inventory.documents.post ở kho của phiếu; quyền thêm theo phần
// sửa: editDenied): sửa phiếu nhập, xuất đã ghi sổ. Người thiếu catalog.cost.read gửi được giá (gõ từ giấy của nhà cung
// cấp, như phiếu nháp) nhưng không đọc lại được; dòng không gửi unitCost giữ giá cũ.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) EditPostedStockDocument(ctx context.Context, req *gen.EditPostedStockDocumentRequest,
	params gen.EditPostedStockDocumentParams,
) (gen.EditPostedStockDocumentRes, error) {
	in := inventory.DocumentEdit{
		Party: string(req.Party), Note: req.Note, Lines: make([]inventory.DocumentLine, 0, len(req.Lines)),
	}
	for _, l := range req.Lines {
		line := inventory.DocumentLine{VariantID: l.VariantId, Quantity: l.Quantity, KeepCost: !l.UnitCost.Set}
		if v, ok := l.UnitCost.Get(); ok {
			line.UnitCost = &v
		}
		in.Lines = append(in.Lines, line)
	}
	out, err := h.postedWrite(ctx, http.StatusOK, params.ID, permDocPost, func(tx pgx.Tx, w inventory.Writer, u identity.AuthUser, cur inventory.Document) (any, error) {
		in.Deny = editDenied(u, cur)
		d, err := w.EditPosted(ctx, tx, params.ID, req.Version, in, staffActor(u))
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của inventory
		}
		return h.documentAudited(ctx, tx, u, "inventory.document.edit", &cur, d)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.StockDocument), nil //nolint:forcetypeassert // fn trên trả *gen.StockDocument
}

// DeletePostedStockDocument (POST …/documents/{id}/delete, inventory.documents.delete ở kho của phiếu): xóa phiếu nhập, xuất
// đã ghi sổ → 204.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) DeletePostedStockDocument(ctx context.Context, req *gen.StockDocumentVersion,
	params gen.DeletePostedStockDocumentParams,
) (gen.DeletePostedStockDocumentRes, error) {
	if _, err := h.postedWrite(ctx, http.StatusNoContent, params.ID, permDocDelete, func(tx pgx.Tx, w inventory.Writer, u identity.AuthUser, cur inventory.Document) (any, error) {
		if err := w.DeletePosted(ctx, tx, params.ID, req.Version, staffActor(u)); err != nil {
			return nil, err //nolint:wrapcheck // sentinel của inventory
		}
		return nil, h.audit(ctx, tx, u, "inventory.document.delete", "inventory.stock_document", cur.ID, documentAudit(cur), nil)
	}); err != nil {
		return nil, err
	}
	return &gen.DeletePostedStockDocumentNoContent{}, nil
}

// CancelStockDocument (POST …/documents/{id}/cancel, inventory.documents.create ở kho của phiếu; phiếu nhà cung cấp:
// supplierDocPerms): hủy phiếu nháp.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CancelStockDocument(ctx context.Context, req *gen.StockDocumentVersion, params gen.CancelStockDocumentParams) (gen.CancelStockDocumentRes, error) {
	out, err := h.inventoryWrite(ctx, http.StatusOK, func(tx pgx.Tx, _ inventory.Writer, u identity.AuthUser) (any, error) {
		cur, err := documentAt(ctx, tx, u, params.ID, permDocCreate)
		if err != nil {
			return nil, err
		}
		if err := canAt(u, cur.WarehouseID, supplierDocPerms(cur.Kind, cur.Party, cur.SupplierID != nil, permDocCreate)...); err != nil {
			return nil, err
		}
		if err := inventory.CancelDocument(ctx, tx, params.ID, req.Version, staffActor(u)); err != nil {
			return nil, err //nolint:wrapcheck // sentinel của inventory
		}
		d, err := inventory.GetDocument(ctx, tx, params.ID)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của inventory
		}
		return h.documentAudited(ctx, tx, u, "inventory.document.cancel", &cur, d)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.StockDocument), nil //nolint:forcetypeassert // fn trên trả *gen.StockDocument
}

// GetStockDocument (GET …/documents/{id}, inventory.documents.detail ở kho của phiếu); phiếu đã xóa → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetStockDocument(ctx context.Context, params gen.GetStockDocumentParams) (gen.GetStockDocumentRes, error) {
	var out *gen.StockDocument
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) error {
		d, err := inventory.GetDocument(ctx, tx, params.ID)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của inventory
		}
		if err := canAt(u, d.WarehouseID, permDocDetail); err != nil {
			return err
		}
		if d.DeletedAt != nil {
			return inventory.ErrNotFound
		}
		out, err = h.documentNamed(ctx, tx, u, d)
		return err
	}); err != nil {
		return nil, fmt.Errorf("đọc phiếu kho: %w", err)
	}
	return out, nil
}

// ListStockDocuments (GET /api/v1/inventory/documents, inventory.documents.read): không có warehouseId → mọi kho người gọi được
// xem; có warehouseId mà không có quyền ở kho đó → 403.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListStockDocuments(ctx context.Context, params gen.ListStockDocumentsParams) (gen.ListStockDocumentsRes, error) {
	f := inventory.DocumentFilter{
		Status: string(params.Status.Value), Kind: string(params.Kind.Value), Limit: params.Limit.Or(defaultDocLimit),
	}
	if params.Cursor.Set {
		f.Cursor = &params.Cursor.Value
	}
	ds, next, names, err := invListPage(ctx, h, params.WarehouseId, permDocRead,
		func(tx pgx.Tx, all bool, ids []uuid.UUID) ([]inventory.Document, *uuid.UUID, error) {
			f.AllWarehouses, f.WarehouseIDs = all, ids
			return inventory.ListDocuments(ctx, tx, f)
		}, func(d inventory.Document) *uuid.UUID { return d.CreatedBy })
	if err != nil {
		return nil, fmt.Errorf("đọc danh sách phiếu kho: %w", err)
	}
	u, _ := authUser(ctx) // invListPage đã từ chối yêu cầu không có người dùng
	page := &gen.StockDocumentPage{Items: make([]gen.StockDocument, 0, len(ds))}
	for _, d := range ds {
		page.Items = append(page.Items, *documentOut(d, names, costAccess(u), nil))
	}
	if next != nil {
		page.NextCursor = gen.NewOptUUID(*next)
	}
	return page, nil
}

// invListPage đọc một trang danh sách cần quyền perm trong phạm vi kho của người gọi (invListScope), kèm tên người
// (actor) của từng dòng đọc cùng tx.
func invListPage[T any](ctx context.Context, h *handler, wh gen.OptUUID, perm identity.Permission,
	list func(tx pgx.Tx, all bool, ids []uuid.UUID) ([]T, *uuid.UUID, error), actor func(T) *uuid.UUID,
) ([]T, *uuid.UUID, map[uuid.UUID]string, error) {
	var items []T
	var next *uuid.UUID
	var names map[uuid.UUID]string
	err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) error {
		all, ids, err := invListScope(u, wh, perm)
		if err != nil {
			return err
		}
		if items, next, err = list(tx, all, ids); err != nil {
			return err
		}
		names, err = actorNamesOf(ctx, tx, items, actor)
		return err
	})
	return items, next, names, err
}

// invListScope là phạm vi kho của một danh sách cần quyền perm (phiếu kho, lần kiểm, nhập xuất): có warehouseId → đúng kho
// đó (không có quyền → 403); không có → mọi kho người gọi được xem.
func invListScope(u identity.AuthUser, wh gen.OptUUID, perm identity.Permission) (bool, []uuid.UUID, error) {
	if !wh.Set {
		all, ids := readableWarehouses(u, perm)
		return all, ids, nil
	}
	if err := canAt(u, wh.Value, perm); err != nil {
		return false, nil, err
	}
	return false, []uuid.UUID{wh.Value}, nil
}

// readableWarehouses: kho người gọi có quyền perm (grant all → mọi kho; mã đích không phải uuid bị bỏ).
func readableWarehouses(u identity.AuthUser, perm identity.Permission) (bool, []uuid.UUID) {
	all, ids := identity.ScopesFor(u, perm)
	if all {
		return true, nil
	}
	out := make([]uuid.UUID, 0, len(ids))
	for _, s := range ids {
		if id, err := uuid.Parse(s); err == nil {
			out = append(out, id)
		}
	}
	return false, out
}

// inventoryRead chạy read trong tenancy.WithTenant của người gọi, transaction chỉ đọc (db.TxAPIRead).
func (h *handler) inventoryRead(ctx context.Context, read func(tx pgx.Tx, u identity.AuthUser) error) error {
	u, ok := authUser(ctx)
	if !ok {
		return errNoAuthUser
	}
	return tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) error { return read(tx, u) }, db.TxAPIRead) //nolint:wrapcheck // lỗi của read
}

// inventoryWrite chạy change trong refusableWrite với một inventory.Writer của yêu cầu: lỗi nghiệp vụ của inventory và
// thiếu quyền ở kho là câu trả lời không đổi gì (không lưu vào khóa chống trùng).
func (h *handler) inventoryWrite(ctx context.Context, status int,
	change func(tx pgx.Tx, w inventory.Writer, u identity.AuthUser) (any, error),
) (any, error) {
	w := inventory.Writer{Events: h.d.Events, Queue: queue.NewQueue(), Realtime: h.d.Realtime}
	return h.refusableWrite(ctx, status, isInventoryRefusal, "ghi kho", func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		return change(tx, w, u)
	})
}

func isInventoryRefusal(err error) bool {
	_, _, ok := inventoryError(err)
	return ok
}

// audit ghi một dòng audit của nhân viên u trong tx (không dữ liệu cá nhân).
func (h *handler) audit(ctx context.Context, tx pgx.Tx, u identity.AuthUser, action, entityType string, id uuid.UUID,
	before, after map[string]any,
) error {
	return recordAudit(ctx, tx, identity.AuditEntry{
		TenantID: u.TenantID, ActorType: "staff", ActorID: u.UserID.String(), Action: action,
		EntityType: entityType, EntityID: id.String(), Before: before, After: after, RequestID: RequestID(ctx),
	})
}

// recordAudit ghi dòng audit e trong tx (h.audit của nhân viên, auditService của khóa dịch vụ).
func recordAudit(ctx context.Context, tx pgx.Tx, e identity.AuditEntry) error {
	if err := identity.RecordAudit(ctx, tx, e); err != nil {
		return fmt.Errorf("ghi audit %s: %w", e.Action, err)
	}
	return nil
}

// supplierAudit: không ghi SĐT, ghi chú (dữ liệu cá nhân có thể có), chỉ có hay không.
func supplierAudit(s inventory.Supplier) map[string]any {
	return map[string]any{
		"name": s.Name, "status": s.Status, "version": s.Version, "hasPhone": s.Phone != "", "noteLength": len([]rune(s.Note)),
	}
}

func documentAudit(d inventory.Document) map[string]any {
	m := map[string]any{
		"code": d.Code, "kind": d.Kind, "status": d.Status, "warehouseId": d.WarehouseID.String(), "version": d.Version,
		"lines": len(d.Lines), "supplierId": nil,
	}
	if d.SupplierID != nil {
		m["supplierId"] = d.SupplierID.String()
	}
	return m
}

func supplierOut(s inventory.Supplier) *gen.Supplier {
	return &gen.Supplier{
		ID: s.ID, Name: s.Name, Phone: string(s.Phone), Note: s.Note, Status: gen.SupplierStatus(s.Status), Version: s.Version,
	}
}

// documentOut dựng StockDocument; names là tên hiển thị của người tạo phiếu (staffNames), tên rỗng nếu tài khoản đã bị
// xóa. Phiếu cũ không có người tạo (created_by NULL) thì không có createdBy.
// Chỉ costs.Allowed mới có unitCost, totalValue. images là ảnh đã lấy đường dẫn theo mã biến thể.
func documentOut(d inventory.Document, names map[uuid.UUID]string, costs costView, images map[uuid.UUID]catalog.Image,
) *gen.StockDocument {
	out := &gen.StockDocument{
		ID: d.ID, Code: d.Code, WarehouseId: d.WarehouseID, Kind: gen.StockDocumentKind(d.Kind),
		Status: gen.StockDocumentStatus(d.Status), SupplierName: d.SupplierName, Note: d.Note, Version: d.Version,
		Party: gen.StockDocumentParty(d.Party), CreatedAt: d.CreatedAt, Lines: make([]gen.StockDocumentLineDetail, 0, len(d.Lines)),
	}
	if d.SupplierID != nil {
		out.SupplierId = gen.NewOptUUID(*d.SupplierID)
	}
	if d.PostedAt != nil {
		out.PostedAt = gen.NewOptDateTime(*d.PostedAt)
	}
	if d.CreatedBy != nil {
		out.CreatedBy = gen.NewOptActor(gen.Actor{ID: *d.CreatedBy, Name: names[*d.CreatedBy]})
	}
	if d.TotalUnits != nil {
		out.TotalUnits = gen.NewOptInt32(*d.TotalUnits)
	}
	if d.TotalValue != nil && costs.Allowed {
		out.TotalValue = gen.NewOptMoney(gen.Money(*d.TotalValue))
	}
	for _, l := range d.Lines {
		gl := gen.StockDocumentLineDetail{
			VariantId: l.VariantID, Quantity: l.Quantity, ProductId: l.ProductID, Sku: l.SKU, Barcode: l.Barcode,
			ProductName: l.ProductName, Color: l.Color, Size: l.Size,
		}
		if l.UnitCost != nil && costs.Allowed {
			gl.UnitCost = gen.NewOptMoney(gen.Money(*l.UnitCost))
		}
		if c, ok := images[l.VariantID]; ok {
			gl.Image = gen.NewOptProductCover(coverOut(c))
		}
		out.Lines = append(out.Lines, gl)
	}
	return out
}

// documentNamed là documentOut cho người gọi u, với tên người tạo và ảnh của dòng đọc cùng tx (đường ghi và đường đọc một
// phiếu).
func (h *handler) documentNamed(ctx context.Context, tx pgx.Tx, u identity.AuthUser, d inventory.Document,
) (*gen.StockDocument, error) {
	names, err := actorNamesOf(ctx, tx, []inventory.Document{d}, func(d inventory.Document) *uuid.UUID { return d.CreatedBy })
	if err != nil {
		return nil, err
	}
	var refs coverRefs
	for _, l := range d.Lines {
		refs.add(l.VariantID, l.ImageID, l.ImageFileID)
	}
	images, err := h.resolveCovers(ctx, tx, refs)
	if err != nil {
		return nil, err
	}
	return documentOut(d, names, costAccess(u), images), nil
}

// documentAudited dựng thân phiếu d (kèm tên người tạo) và ghi audit action của lệnh ghi; before nil khi phiếu mới tạo.
func (h *handler) documentAudited(ctx context.Context, tx pgx.Tx, u identity.AuthUser, action string, before *inventory.Document, d inventory.Document) (any, error) {
	body, err := h.documentNamed(ctx, tx, u, d)
	if err != nil {
		return nil, err
	}
	var prev map[string]any
	if before != nil {
		prev = documentAudit(*before)
	}
	return body, h.audit(ctx, tx, u, action, "inventory.stock_document", d.ID, prev, documentAudit(d))
}
