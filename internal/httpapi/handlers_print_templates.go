package httpapi

import (
	"context"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Vùng print_templates (plan cai-dat-may-chu, CD-3): mẫu in của shop và lịch sử. Đọc mẫu đang dùng chỉ cần đăng nhập (ai
// in cũng cần); lịch sử cần print.templates.read, sửa cần print.templates.manage (bảng route). Audit ghi ở đây, cùng tx,
// không ghi nội dung mẫu.

// GetPrintTemplates (GET /api/v1/settings/print-templates): 6 loại phiếu, chưa lưu lần nào thì body null, version 0.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetPrintTemplates(ctx context.Context) (gen.GetPrintTemplatesRes, error) {
	out := &gen.PrintTemplateList{}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		rows, err := fulfillment.ListPrintTemplates(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // fulfillment đã bọc
		}
		out.Items = make([]gen.PrintTemplate, 0, len(rows))
		for _, r := range rows {
			t, err := printTemplateOut(r)
			if err != nil {
				return err
			}
			out.Items = append(out.Items, *t)
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc mẫu in: %w", err)
	}
	return out, nil
}

// SavePrintTemplate (PUT /api/v1/settings/print-templates/{kind}): thêm một bản mới khi version khớp. Mẫu sai → 422 kèm
// name; version cũ → 409 version_conflict. Không đổi gì so với bản đang dùng thì không thêm bản, không ghi audit.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) SavePrintTemplate(ctx context.Context, req *gen.SavePrintTemplateRequest, params gen.SavePrintTemplateParams) (gen.SavePrintTemplateRes, error) {
	next := fulfillment.PrintTemplate{Kind: string(params.Kind), Copies: req.Copies, Version: req.Version}
	if body, ok := req.Body.Get(); ok {
		next.Body = &body
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isShipmentRefusal, "lưu mẫu in",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			c, err := fulfillment.SavePrintTemplate(ctx, tx, fulfillment.Actor{TenantID: u.TenantID, UserID: u.UserID}, next)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của fulfillment
			}
			t, err := printTemplateOut(c.After)
			if err != nil || c.ID == uuid.Nil {
				return t, err
			}
			return t, h.audit(ctx, tx, u, "print.template.save", "print.template", c.ID,
				printTemplateAudit(c.Before), printTemplateAudit(c.After))
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.PrintTemplate), nil //nolint:forcetypeassert // fn trên trả *gen.PrintTemplate
}

// ListPrintTemplateHistory (GET /api/v1/settings/print-templates/history): lọc theo loại, người tạo, ngày Việt Nam (tính
// cả hai đầu).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListPrintTemplateHistory(ctx context.Context, params gen.ListPrintTemplateHistoryParams) (gen.ListPrintTemplateHistoryRes, error) {
	f := fulfillment.PrintHistoryFilter{Kind: string(params.Kind.Or("")), CreatedBy: params.CreatedBy.Or(uuid.Nil)}
	if d, ok := params.From.Get(); ok {
		f.From = vnDayStart(d)
	}
	if d, ok := params.To.Get(); ok {
		f.To = vnDayStart(d).AddDate(0, 0, 1)
	}
	out := &gen.PrintTemplateHistory{}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		rows, more, err := fulfillment.ListPrintTemplateVersions(ctx, tx, f)
		if err != nil {
			return err //nolint:wrapcheck // fulfillment đã bọc
		}
		names, err := actorNamesOf(ctx, tx, rows, func(v fulfillment.PrintTemplateVersion) *uuid.UUID { return &v.CreatedBy })
		if err != nil {
			return err
		}
		out.HasMore, out.Items = more, make([]gen.PrintTemplateVersion, 0, len(rows))
		for _, r := range rows {
			out.Items = append(out.Items, printVersionOut(r, names))
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("lịch sử mẫu in: %w", err)
	}
	return out, nil
}

// GetPrintTemplateVersion (GET /api/v1/settings/print-templates/history/{id}): một bản và nội dung bản ngay trước.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetPrintTemplateVersion(ctx context.Context, params gen.GetPrintTemplateVersionParams) (gen.GetPrintTemplateVersionRes, error) {
	var out *gen.PrintTemplateVersionDetail
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		d, err := fulfillment.GetPrintTemplateVersion(ctx, tx, params.ID)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của fulfillment
		}
		names, err := staffNames(ctx, tx, []uuid.UUID{d.CreatedBy})
		if err != nil {
			return err
		}
		out = &gen.PrintTemplateVersionDetail{
			Version: printVersionOut(d.PrintTemplateVersion, names),
			Body:    nilString(d.Body), Previous: nilString(d.Previous), PreviousCopies: d.PreviousCopies,
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc bản mẫu in: %w", err)
	}
	return out, nil
}

func printTemplateOut(t fulfillment.PrintTemplate) (*gen.PrintTemplate, error) {
	words, err := fulfillment.PrintKeywords(t.Kind)
	if err != nil {
		return nil, err //nolint:wrapcheck // fulfillment đã bọc
	}
	out := &gen.PrintTemplate{
		Kind: gen.PrintKind(t.Kind), Body: nilString(t.Body), Copies: t.Copies, Version: t.Version,
		Keywords: make([]gen.PrintKeyword, 0, len(words)),
	}
	for _, w := range words {
		out.Keywords = append(out.Keywords, gen.PrintKeyword{
			Key: w.Key, Label: w.Label, Group: w.Group, Type: gen.PrintKeywordType(w.Type), List: nonEmpty(w.List),
		})
	}
	return out, nil
}

func printVersionOut(v fulfillment.PrintTemplateVersion, names map[uuid.UUID]string) gen.PrintTemplateVersion {
	return gen.PrintTemplateVersion{
		ID: v.ID, Kind: gen.PrintKind(v.Kind), Version: v.Version, Copies: v.Copies,
		CreatedBy: v.CreatedBy, CreatedByName: names[v.CreatedBy], CreatedAt: v.CreatedAt,
	}
}

func nilString(s *string) gen.NilString {
	if s == nil {
		return gen.NilString{Null: true}
	}
	return gen.NewNilString(*s)
}

// printTemplateAudit: chỉ version, số bản in, có phải mẫu riêng và độ dài; nội dung nằm ở lịch sử mẫu in.
func printTemplateAudit(t fulfillment.PrintTemplate) map[string]any {
	size := 0
	if t.Body != nil {
		size = len(*t.Body)
	}
	return map[string]any{"kind": t.Kind, "version": t.Version, "copies": t.Copies, "custom": t.Body != nil, "bytes": size}
}
