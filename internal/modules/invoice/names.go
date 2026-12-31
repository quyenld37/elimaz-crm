package invoice

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// Tên xuất hóa đơn (plan hoa-don-dien-tu-may-chu, PR HD-2): tên sản phẩm in trên hóa đơn điện tử, nhiều sản phẩm (màu,
// size) ghép chung một tên (match.go). Hai tên chỉ khác hoa thường hay khoảng trắng là trùng, khác dấu là hai tên
// (name_fold = foldName). Tắt tên thì gỡ mọi ghép của tên đó trong cùng transaction. Thứ tự khóa: ADR-46 nhóm 12e,
// invoice.names trước invoice.variant_names.

const (
	maxInvoiceName = 200
	// MaxPage là số dòng tối đa của một trang danh sách tên, sản phẩm ghép.
	MaxPage     = 200
	defaultPage = 50
)

// Name là một tên xuất hóa đơn. MatchedCount: số sản phẩm (màu, size) chưa xóa đang ghép tên này.
type Name struct {
	ID           uuid.UUID
	Name         string
	Active       bool
	MatchedCount int64
	Version      int64
}

// AuditFields là phần trước/sau của dòng audit.
func (n Name) AuditFields() map[string]any {
	return map[string]any{"name": n.Name, "active": n.Active, "version": n.Version}
}

// NameFilter lọc danh sách tên. Q: tên chứa Q (không phân biệt hoa thường, có phân biệt dấu). Active, Matched nil: không lọc. Cursor:
// mã tên cuối của trang trước. Limit 0 → 50, còn lại kẹp vào 1..MaxPage.
type NameFilter struct {
	Q               string
	Active, Matched *bool
	Cursor          *uuid.UUID
	Limit           int
}

// NamePatch là phần sửa của một tên; trường nil giữ nguyên.
type NamePatch struct {
	Name   *string
	Active *bool
}

// ListNames trả một trang tên của tenant trong tx, tên mới trước; next khác nil khi còn trang sau. sellerID là người bán
// của các sản phẩm được đếm vào MatchedCount.
func ListNames(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, f NameFilter) (items []Name, next *uuid.UUID, err error) {
	limit := pageLimit(f.Limit)
	rows, err := store.New(tx).ListNames(ctx, store.ListNamesParams{
		SellerID: sellerID, Q: likePattern(textnorm.Fold(f.Q)), Active: optBool(f.Active), Matched: optBool(f.Matched),
		Cursor: f.Cursor, Lim: int32(limit + 1), //nolint:gosec // G115: limit ≤ MaxPage
	})
	if err != nil {
		return nil, nil, fmt.Errorf("đọc tên xuất hóa đơn: %w", err)
	}
	if len(rows) > limit {
		rows = rows[:limit]
		next = &rows[limit-1].ID
	}
	items = make([]Name, 0, len(rows))
	for _, r := range rows {
		items = append(items, nameOf(r))
	}
	return items, next, nil
}

// GetName đọc tên id kèm số sản phẩm đang ghép; không có → ErrNameNotFound.
func GetName(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID) (Name, error) {
	rows, err := store.New(tx).ListNames(ctx, store.ListNamesParams{SellerID: sellerID, ID: &id, Lim: 1})
	if err != nil {
		return Name{}, fmt.Errorf("đọc tên xuất hóa đơn: %w", err)
	}
	if len(rows) == 0 {
		return Name{}, ErrNameNotFound
	}
	return nameOf(rows[0]), nil
}

// CreateName thêm tên cho tenantID trong tx của bên gọi. Lỗi: ErrSettingOutOfRange (ô name: rỗng, quá 200 ký tự, có ký
// tự điều khiển), ErrNameTaken. Audit do bên gọi ghi.
func CreateName(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, name string, active bool) (Name, error) {
	name, err := cleanName(name)
	if err != nil {
		return Name{}, err
	}
	r, err := store.New(tx).InsertName(ctx, store.InsertNameParams{
		TenantID: tenantID, Name: name, NameFold: foldName(name), Active: active,
	})
	if errors.Is(err, pgx.ErrNoRows) || nameFoldTaken(err) {
		return Name{}, ErrNameTaken
	}
	if err != nil {
		return Name{}, fmt.Errorf("thêm tên xuất hóa đơn: %w", err)
	}
	return Name{ID: r.ID, Name: r.Name, Active: r.Active, Version: r.Version}, nil
}

// UpdateName sửa tên id khi version khớp, trong tx của bên gọi: khóa dòng tên, đổi tên và trạng thái; tắt tên (đang bật
// sang tắt) thì gỡ mọi ghép của tên, unmatched là số dòng đã gỡ. Trả tên trước và sau khi sửa (MatchedCount của after
// không điền: bên gọi đọc lại bằng GetName). Lỗi: ErrNameNotFound, ErrVersionConflict, ErrSettingOutOfRange (ô name),
// ErrNameTaken. Audit do bên gọi ghi.
func UpdateName(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, patch NamePatch,
) (before, after Name, unmatched int64, err error) {
	q := store.New(tx)
	r, err := q.LockName(ctx, id)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return Name{}, Name{}, 0, ErrNameNotFound
	case err != nil:
		return Name{}, Name{}, 0, fmt.Errorf("khóa tên xuất hóa đơn: %w", err)
	case r.Version != version:
		return Name{}, Name{}, 0, ErrVersionConflict
	}
	before = Name{ID: r.ID, Name: r.Name, Active: r.Active, Version: r.Version}
	next, err := patchedName(ctx, q, before, patch)
	if err != nil {
		return Name{}, Name{}, 0, err
	}
	u, err := q.UpdateName(ctx, store.UpdateNameParams{
		ID: id, Name: next.Name, NameFold: foldName(next.Name), Active: next.Active,
	})
	if nameFoldTaken(err) { // hai lần ghi cùng tên chạy song song: lần sau vướng unique sau khi NameFoldTaken đã qua
		return Name{}, Name{}, 0, ErrNameTaken
	}
	if err != nil {
		return Name{}, Name{}, 0, fmt.Errorf("sửa tên xuất hóa đơn: %w", err)
	}
	if before.Active && !u.Active {
		if unmatched, err = q.DeleteVariantNamesOfName(ctx, id); err != nil {
			return Name{}, Name{}, 0, fmt.Errorf("gỡ ghép của tên vừa tắt: %w", err)
		}
	}
	return before, Name{ID: u.ID, Name: u.Name, Active: u.Active, Version: u.Version}, unmatched, nil
}

// nameFoldTaken: err là vi phạm unique (23505) của (tenant_id, name_fold) trên invoice.names.
func nameFoldTaken(err error) bool {
	pe, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pe.Code == "23505" && pe.ConstraintName == "names_tenant_id_name_fold_key"
}

// patchedName áp patch lên cur và kiểm tên mới: sai luật → ErrSettingOutOfRange, trùng tên khác → ErrNameTaken.
func patchedName(ctx context.Context, q *store.Queries, cur Name, patch NamePatch) (Name, error) {
	if patch.Active != nil {
		cur.Active = *patch.Active
	}
	if patch.Name == nil {
		return cur, nil
	}
	name, err := cleanName(*patch.Name)
	if err != nil {
		return Name{}, err
	}
	taken, err := q.NameFoldTaken(ctx, store.NameFoldTakenParams{NameFold: foldName(name), ID: cur.ID})
	if err != nil {
		return Name{}, fmt.Errorf("kiểm tên xuất hóa đơn trùng: %w", err)
	}
	if taken {
		return Name{}, ErrNameTaken
	}
	cur.Name = name
	return cur, nil
}

// cleanName cắt khoảng trắng hai đầu và kiểm tên: 1 đến 200 ký tự, không ký tự điều khiển, còn chữ.
func cleanName(s string) (string, error) {
	s = strings.TrimSpace(s)
	if n := utf8.RuneCountInString(s); n < 1 || n > maxInvoiceName || !utf8.ValidString(s) ||
		strings.ContainsFunc(s, unicode.IsControl) || foldName(s) == "" {
		return "", &SettingOutOfRangeError{Field: "name"}
	}
	return s, nil
}

func nameOf(r store.ListNamesRow) Name {
	return Name{ID: r.ID, Name: r.Name, Active: r.Active, MatchedCount: r.MatchedCount, Version: r.Version}
}

// pageLimit: số dòng một trang; 0 (không nêu) → 50, còn lại kẹp vào 1..MaxPage.
func pageLimit(n int) int {
	if n == 0 {
		return defaultPage
	}
	return min(max(n, 1), MaxPage)
}

// likePattern thoát \, % và _ của chuỗi tìm cho LIKE … ESCAPE '\'.
func likePattern(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}

// optBool: nil → NULL (không lọc).
func optBool(b *bool) pgtype.Bool {
	return pgtype.Bool{Bool: b != nil && *b, Valid: b != nil}
}
