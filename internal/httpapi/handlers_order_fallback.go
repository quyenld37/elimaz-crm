package httpapi

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Đơn: bảng tính đơn dự phòng và nhập lại (kế hoạch M7, Task 268 = M7-23; 06 mục 6). Quyền order.fallback.import
// (owner, manager; guard kiểm). Đơn tạo ra thuộc người bán mặc định, kho chính.

// GetFallbackTemplate (GET /api/v1/order-fallback/template): tệp .xlsx mẫu ba trang, 300 Mã dòng có sẵn.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetFallbackTemplate(ctx context.Context) (gen.GetFallbackTemplateRes, error) {
	now := h.now()
	var body []byte
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		var err error
		body, err = order.BuildFallbackTemplate(ctx, tx, now, order.FallbackTemplateRows)
		return err //nolint:wrapcheck // lỗi của order đã bọc
	}); err != nil {
		return nil, fmt.Errorf("sinh mẫu đơn dự phòng: %w", err)
	}
	return &gen.GetFallbackTemplateOKHeaders{
		ContentDisposition: gen.NewOptString(`attachment; filename="` + order.FallbackTemplateName(now) + `"`),
		Response:           gen.GetFallbackTemplateOK{Data: bytes.NewReader(body)},
	}, nil
}

// CreateFallbackImport (POST /api/v1/order-fallback/imports): đọc, băm, kiểm tiêu đề tệp ngoài transaction (ADR-46),
// rồi ghi bản nhập queued và xếp lệnh order.fallback_import → 202. Cùng tệp đã nhập → 409 import_exists kèm existingId
// (từ chối, không lưu theo khóa chống trùng).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateFallbackImport(ctx context.Context, req *gen.CreateFallbackImportRequest,
	_ gen.CreateFallbackImportParams,
) (gen.CreateFallbackImportRes, error) {
	u, ok := authUser(ctx)
	switch {
	case !ok:
		return nil, errNoAuthUser
	case h.d.Files == nil:
		return nil, errNoFileStore
	}
	f, err := order.PrepareFallbackImport(ctx, h.d.DB, h.d.Files, u.TenantID, req.FileId)
	if err != nil {
		return nil, fmt.Errorf("đọc tệp đơn dự phòng: %w", err)
	}
	out, err := h.refusableWrite(ctx, http.StatusAccepted, isFallbackRefusal, "nhập đơn dự phòng",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			imp, err := order.CreateFallbackImport(ctx, tx, queue.NewQueue(), f, orderActor(u))
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của order
			}
			return fallbackImportOut(imp), h.audit(ctx, tx, u, "order.fallback_import.create", "fallback_import", imp.ID,
				nil, map[string]any{"fileId": imp.FileID.String()})
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.FallbackImport), nil //nolint:forcetypeassert // fn trên trả *gen.FallbackImport
}

// isFallbackRefusal: từ chối nghiệp vụ của lần tạo bản nhập (không lưu theo khóa chống trùng).
func isFallbackRefusal(err error) bool {
	return errors.Is(err, order.ErrFallbackImportExists) || errors.Is(err, order.ErrInvalidInput)
}

// GetFallbackImport (GET /api/v1/order-fallback/imports/{id}): kết quả một lần nhập; tenant khác → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetFallbackImport(ctx context.Context, params gen.GetFallbackImportParams) (gen.GetFallbackImportRes, error) {
	var imp order.FallbackImport
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		var err error
		imp, err = order.GetFallbackImport(ctx, tx, params.ID)
		return err //nolint:wrapcheck // lỗi của order đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc bản nhập đơn dự phòng: %w", err)
	}
	return fallbackImportOut(imp), nil
}

func fallbackImportOut(imp order.FallbackImport) *gen.FallbackImport {
	out := &gen.FallbackImport{
		ID: imp.ID, Status: gen.BackgroundImportStatus(imp.Status), OrdersInFile: count32(imp.OrdersTotal),
		OrdersCreated: count32(imp.OrdersCreated), OrdersDuplicate: count32(imp.OrdersDuplicate),
		OrdersFailed: count32(imp.OrdersFailed), Warnings: append([]string{}, imp.Warnings...),
		Rows: make([]gen.FallbackImportRow, 0, len(imp.Rows)), CreatedAt: imp.CreatedAt,
	}
	if imp.FinishedAt != nil {
		out.FinishedAt = gen.NewOptDateTime(*imp.FinishedAt)
	}
	for _, r := range imp.Rows {
		row := gen.FallbackImportRow{
			RowCode: r.RowCode, FirstRow: count32(r.FirstRow), Outcome: gen.FallbackImportRowOutcome(r.Outcome),
			ErrorCodes: append([]string{}, r.ErrorCodes...), NeedsTrackingCode: r.NeedsTrackingCode,
		}
		if r.OrderID != nil {
			row.OrderId = gen.NewOptUUID(*r.OrderID)
		}
		if r.OrderCode != "" {
			row.OrderCode = gen.NewOptString(r.OrderCode)
		}
		out.Rows = append(out.Rows, row)
	}
	return out
}

// RecordOrderAudit ghi một dòng audit do order dựng (lệnh nhập đơn dự phòng chạy ở worker; order không nhập
// identity). cmd/crm truyền hàm này vào order.FallbackImportDeps.Audit.
func RecordOrderAudit(ctx context.Context, tx pgx.Tx, r order.AuditRecord) error {
	e := identity.AuditEntry{
		TenantID: r.TenantID, ActorType: r.ActorType, Action: r.Action, EntityType: r.EntityType,
		EntityID: r.EntityID.String(), After: r.After, RequestID: RequestID(ctx),
	}
	if r.ActorID != uuid.Nil { // uuid.Nil: hệ thống, không có người
		e.ActorID = r.ActorID.String()
	}
	return recordAudit(ctx, tx, e)
}
