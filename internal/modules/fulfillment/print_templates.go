package fulfillment

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
)

// Mẫu in của shop (plan cai-dat-may-chu, CD-3): mỗi lần Lưu là một dòng mới của fulfillment.print_template_versions, bản
// mới nhất là bản đang dùng. Mẫu gốc nằm ở console; máy chủ chỉ giữ bản shop đã sửa.

// ErrPrintVersionNotFound: không có bản mẫu in với mã này (hay của tenant khác).
var ErrPrintVersionNotFound = errors.New("fulfillment: không có bản mẫu in này")

const (
	minCopies = 1
	maxCopies = 5
	// maxPrintHistory là số dòng lịch sử tối đa của một lần đọc.
	maxPrintHistory = 200
)

// PrintTemplate là mẫu đang dùng của một loại phiếu. Body nil: mẫu gốc của CRM. Version 0: chưa lưu lần nào.
type PrintTemplate struct {
	Kind    string
	Body    *string
	Copies  int16
	Version int32
}

// PrintTemplateChange là mẫu trước và sau một lần lưu. ID là bản vừa thêm, uuid.Nil khi nội dung không đổi (không thêm
// bản nào).
type PrintTemplateChange struct {
	ID            uuid.UUID
	Before, After PrintTemplate
}

// PrintTemplateVersion là một dòng của lịch sử mẫu in.
type PrintTemplateVersion struct {
	ID        uuid.UUID
	Kind      string
	Version   int32
	Copies    int16
	CreatedBy uuid.UUID
	CreatedAt time.Time
}

// PrintTemplateDetail là một bản kèm nội dung và nội dung của bản ngay trước (nil: mẫu gốc).
type PrintTemplateDetail struct {
	PrintTemplateVersion
	Body, Previous *string
	PreviousCopies int16
}

// PrintHistoryFilter lọc lịch sử mẫu in; ô rỗng là không lọc. Khoảng giờ [From, To).
type PrintHistoryFilter struct {
	Kind      string
	CreatedBy uuid.UUID
	From, To  time.Time
}

// ListPrintTemplates trả mẫu đang dùng của mọi loại phiếu, theo thứ tự PrintKinds.
func ListPrintTemplates(ctx context.Context, tx pgx.Tx) ([]PrintTemplate, error) {
	rows, err := store.New(tx).CurrentPrintTemplates(ctx)
	if err != nil {
		return nil, fmt.Errorf("đọc mẫu in: %w", err)
	}
	kinds := PrintKinds()
	out := make([]PrintTemplate, len(kinds))
	for i, k := range kinds {
		out[i] = PrintTemplate{Kind: k, Copies: minCopies}
	}
	for _, r := range rows {
		if i := slices.Index(kinds, r.Kind); i >= 0 {
			out[i] = PrintTemplate{Kind: r.Kind, Body: textPtr(r.Body), Copies: r.Copies, Version: r.Version}
		}
	}
	return out, nil
}

// SavePrintTemplate kiểm next rồi thêm một bản mới trong tx của bên gọi; next.Version là version người dùng đang xem.
// Trùng nội dung và số bản in với bản đang dùng → không thêm. Mẫu sai → lỗi của ValidateBody; số bản in sai →
// ErrSettingOutOfRange; version lệch, hay người khác vừa lưu cùng lúc → ErrVersionConflict. Audit do bên gọi ghi.
func SavePrintTemplate(ctx context.Context, tx pgx.Tx, a Actor, next PrintTemplate) (PrintTemplateChange, error) {
	if !slices.Contains(PrintKinds(), next.Kind) {
		return PrintTemplateChange{}, &SettingOutOfRangeError{Field: "kind"}
	}
	if next.Copies < minCopies || next.Copies > maxCopies {
		return PrintTemplateChange{}, &SettingOutOfRangeError{Field: "copies"}
	}
	if next.Body != nil {
		if err := ValidateBody(next.Kind, *next.Body); err != nil {
			return PrintTemplateChange{}, err
		}
	}
	q := store.New(tx)
	now := PrintTemplate{Kind: next.Kind, Copies: minCopies}
	row, err := q.CurrentPrintTemplate(ctx, next.Kind)
	switch {
	case err == nil:
		now = PrintTemplate{Kind: row.Kind, Body: textPtr(row.Body), Copies: row.Copies, Version: row.Version}
	case !errors.Is(err, pgx.ErrNoRows):
		return PrintTemplateChange{}, fmt.Errorf("đọc mẫu in: %w", err)
	}
	if now.Version != next.Version {
		return PrintTemplateChange{}, fmt.Errorf("lưu mẫu in: %w", ErrVersionConflict)
	}
	if now.Copies == next.Copies && textParam(now.Body) == textParam(next.Body) {
		return PrintTemplateChange{Before: now, After: now}, nil
	}
	next.Version++
	id, err := q.InsertPrintTemplateVersion(ctx, store.InsertPrintTemplateVersionParams{
		TenantID: a.TenantID, Kind: next.Kind, Version: next.Version, Body: textParam(next.Body),
		Copies: next.Copies, CreatedBy: a.UserID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return PrintTemplateChange{}, fmt.Errorf("lưu mẫu in: %w", ErrVersionConflict)
	}
	if err != nil {
		return PrintTemplateChange{}, fmt.Errorf("lưu mẫu in: %w", err)
	}
	return PrintTemplateChange{ID: id, Before: now, After: next}, nil
}

// ListPrintTemplateVersions trả lịch sử mẫu in, mới nhất trước, tối đa maxPrintHistory dòng; more: còn dòng cũ hơn.
func ListPrintTemplateVersions(ctx context.Context, tx pgx.Tx, f PrintHistoryFilter) (out []PrintTemplateVersion, more bool, err error) {
	rows, err := store.New(tx).ListPrintTemplateVersions(ctx, store.ListPrintTemplateVersionsParams{
		Kind:      pgtype.Text{String: f.Kind, Valid: f.Kind != ""},
		CreatedBy: pgtype.UUID{Bytes: f.CreatedBy, Valid: f.CreatedBy != uuid.Nil},
		FromAt:    pgtype.Timestamptz{Time: f.From, Valid: !f.From.IsZero()},
		ToAt:      pgtype.Timestamptz{Time: f.To, Valid: !f.To.IsZero()},
		RowLimit:  maxPrintHistory + 1,
	})
	if err != nil {
		return nil, false, fmt.Errorf("đọc lịch sử mẫu in: %w", err)
	}
	if len(rows) > maxPrintHistory {
		rows, more = rows[:maxPrintHistory], true
	}
	out = make([]PrintTemplateVersion, 0, len(rows))
	for _, r := range rows {
		out = append(out, PrintTemplateVersion{
			ID: r.ID, Kind: r.Kind, Version: r.Version, Copies: r.Copies, CreatedBy: r.CreatedBy, CreatedAt: r.CreatedAt,
		})
	}
	return out, more, nil
}

// GetPrintTemplateVersion đọc một bản theo mã; không có → ErrPrintVersionNotFound.
func GetPrintTemplateVersion(ctx context.Context, tx pgx.Tx, id uuid.UUID) (PrintTemplateDetail, error) {
	r, err := store.New(tx).GetPrintTemplateVersion(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return PrintTemplateDetail{}, ErrPrintVersionNotFound
	}
	if err != nil {
		return PrintTemplateDetail{}, fmt.Errorf("đọc bản mẫu in: %w", err)
	}
	return PrintTemplateDetail{
		PrintTemplateVersion: PrintTemplateVersion{
			ID: r.ID, Kind: r.Kind, Version: r.Version, Copies: r.Copies, CreatedBy: r.CreatedBy, CreatedAt: r.CreatedAt,
		},
		Body: textPtr(r.Body), Previous: textPtr(r.PreviousBody), PreviousCopies: r.PreviousCopies,
	}, nil
}

func textPtr(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	return &t.String
}

func textParam(s *string) pgtype.Text {
	if s == nil {
		return pgtype.Text{}
	}
	return pgtype.Text{String: *s, Valid: true}
}
