package catalog

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog/internal/store"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Thương hiệu (docs/plan/san-pham.md việc 15): một cấp, dùng chung cả shop như danh mục.

// Trạng thái thương hiệu. Ẩn: không hiện ở ô chọn của form sản phẩm; mẫu đang gắn vẫn giữ.
const (
	BrandActive = "active"
	BrandHidden = "hidden"
)

// Giới hạn dữ liệu vào (CHECK tương ứng ở migrations/0925_catalog_brands.sql).
const (
	maxBrandCode = 64
	maxBrandNote = 1000
)

// Brand là một thương hiệu. Code rỗng là chưa có mã. ProductCount: số mẫu chưa xóa đang gắn, chỉ ListBrands điền.
type Brand struct {
	ID           uuid.UUID
	Name, Code   string
	Note         string
	Position     int32
	Status       string
	Version      int64
	ProductCount int
}

// BrandInput là toàn bộ phần nhập của thương hiệu, khi tạo và khi sửa. Status rỗng → active.
type BrandInput struct {
	Name, Code, Note string
	Position         int32
	Status           string
}

// BrandInUseError báo thương hiệu còn Products mẫu chưa xóa đang gắn. errors.Is khớp ErrBrandInUse.
type BrandInUseError struct{ Products int }

func (e *BrandInUseError) Error() string {
	return fmt.Sprintf("%v: %d mẫu", ErrBrandInUse, e.Products)
}

// Is cho errors.Is(err, ErrBrandInUse).
func (e *BrandInUseError) Is(target error) bool { return target == ErrBrandInUse }

// normalize cắt khoảng trắng và kiểm giới hạn.
func (in BrandInput) normalize() (BrandInput, error) {
	in.Name, in.Code, in.Note = strings.TrimSpace(in.Name), strings.TrimSpace(in.Code), strings.TrimSpace(in.Note)
	if in.Status == "" {
		in.Status = BrandActive
	}
	badNote := !utf8.ValidString(in.Note) || utf8.RuneCountInString(in.Note) > maxBrandNote ||
		strings.ContainsFunc(in.Note, func(r rune) bool { return r != '\n' && isControl(r) })
	if !validLine(in.Name, maxClassName) || in.Code != "" && !validLine(in.Code, maxBrandCode) || badNote ||
		in.Status != BrandActive && in.Status != BrandHidden {
		return BrandInput{}, ErrInvalidInput
	}
	return in, nil
}

// ListBrands trả mọi thương hiệu của shop (cả đang ẩn) theo thứ tự, rồi tên.
func ListBrands(ctx context.Context, tx pgx.Tx) ([]Brand, error) {
	rows, err := store.New(tx).ListBrands(ctx)
	if err != nil {
		return nil, fmt.Errorf("đọc thương hiệu: %w", err)
	}
	out := make([]Brand, 0, len(rows))
	for _, r := range rows {
		out = append(out, Brand{
			ID: r.ID, Name: r.Name, Code: r.Code, Note: r.Note, Position: r.Position, Status: r.Status, Version: r.Version,
			ProductCount: int(r.ProductCount),
		})
	}
	return out, nil
}

// brandInput kiểm Writer rồi chuẩn hóa phần nhập.
func (w Writer) brandInput(in BrandInput) (BrandInput, error) {
	if err := w.check(); err != nil {
		return BrandInput{}, err
	}
	return in.normalize()
}

// CreateBrand tạo thương hiệu. Lỗi: ErrInvalidInput, ErrAlreadyExists (trùng tên hay mã).
func (w Writer) CreateBrand(ctx context.Context, tx pgx.Tx, in BrandInput, actor identity.AuthUser) (Brand, error) {
	in, err := w.brandInput(in)
	if err != nil {
		return Brand{}, err
	}
	row, err := store.New(tx).InsertBrand(ctx, store.InsertBrandParams{
		TenantID: actor.TenantID, Name: in.Name, Code: in.Code, Note: in.Note, Position: in.Position, Status: in.Status,
	})
	if err != nil {
		return Brand{}, fmt.Errorf("ghi thương hiệu: %w", mapWriteError(err))
	}
	b := brandFromRow(store.LockBrandRow(row))
	if err := w.audit(ctx, tx, actor, "catalog.brand.create", "catalog.brand", b.ID, nil, brandAudit(b)); err != nil {
		return Brand{}, err
	}
	return b, nil
}

// UpdateBrand thay phần nhập của thương hiệu id khi version còn khớp; version tăng 1. Trả kèm số mẫu đang gắn. Lỗi:
// ErrNotFound, ErrVersionConflict, ErrInvalidInput, ErrAlreadyExists.
func (w Writer) UpdateBrand(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, in BrandInput,
	actor identity.AuthUser,
) (Brand, error) {
	in, err := w.brandInput(in)
	if err != nil {
		return Brand{}, err
	}
	q := store.New(tx)
	before, err := w.lockBrand(ctx, q, id, version)
	if err != nil {
		return Brand{}, err
	}
	after := Brand{ID: id, Name: in.Name, Code: in.Code, Note: in.Note, Position: in.Position, Status: in.Status}
	if after.Version, err = q.UpdateBrand(ctx, store.UpdateBrandParams{
		ID: id, Version: version, Name: in.Name, Code: in.Code, Note: in.Note, Position: in.Position, Status: in.Status,
	}); err != nil {
		return Brand{}, fmt.Errorf("sửa thương hiệu: %w", mapWriteError(err))
	}
	if err := w.audit(ctx, tx, actor, "catalog.brand.update", "catalog.brand", id, brandAudit(before), brandAudit(after)); err != nil {
		return Brand{}, err
	}
	n, err := q.CountBrandProducts(ctx, id)
	if err != nil {
		return Brand{}, fmt.Errorf("đếm mẫu của thương hiệu: %w", err)
	}
	after.ProductCount = int(n)
	return after, nil
}

// DeleteBrand xóa thương hiệu id khi version còn khớp và không mẫu chưa xóa nào gắn; mẫu đã xóa đang gắn thì bỏ thương
// hiệu. Lỗi: ErrNotFound, ErrVersionConflict, *BrandInUseError.
func (w Writer) DeleteBrand(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, actor identity.AuthUser) error {
	q := store.New(tx)
	before, err := w.lockBrand(ctx, q, id, version)
	if err != nil {
		return err
	}
	n, err := q.CountBrandProducts(ctx, id)
	if err != nil {
		return fmt.Errorf("đếm mẫu của thương hiệu: %w", err)
	}
	if n > 0 {
		return &BrandInUseError{Products: int(n)}
	}
	if err := q.UnlinkDeletedProductsOfBrand(ctx, id); err != nil {
		return fmt.Errorf("bỏ thương hiệu ở mẫu đã xóa: %w", err)
	}
	if err := q.DeleteBrand(ctx, id); err != nil {
		return fmt.Errorf("xóa thương hiệu: %w", err)
	}
	return w.audit(ctx, tx, actor, "catalog.brand.delete", "catalog.brand", id, brandAudit(before), nil)
}

// lockBrand khóa dòng thương hiệu (ADR-46 nhóm 4: trước mẫu) và so version.
func (w Writer) lockBrand(ctx context.Context, q *store.Queries, id uuid.UUID, version int64) (Brand, error) {
	if err := w.check(); err != nil {
		return Brand{}, err
	}
	row, err := q.LockBrand(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Brand{}, ErrNotFound
	}
	if err != nil {
		return Brand{}, fmt.Errorf("khóa thương hiệu: %w", err)
	}
	if row.Version != version {
		return Brand{}, ErrVersionConflict
	}
	return brandFromRow(row), nil
}

// shareLockBrand giữ thương hiệu sắp gắn cho mẫu tới hết transaction; nil thì bỏ qua. Không có → ErrNotFound.
func shareLockBrand(ctx context.Context, q *store.Queries, id *uuid.UUID) error {
	if id == nil {
		return nil
	}
	_, err := q.ShareLockBrand(ctx, *id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return fmt.Errorf("khóa thương hiệu của mẫu: %w", err)
	}
	return nil
}

func brandFromRow(r store.LockBrandRow) Brand {
	return Brand{ID: r.ID, Name: r.Name, Code: r.Code, Note: r.Note, Position: r.Position, Status: r.Status, Version: r.Version}
}

func brandAudit(b Brand) map[string]any {
	return map[string]any{
		"name": b.Name, "code": b.Code, "noteLength": utf8.RuneCountInString(b.Note), "position": b.Position, "status": b.Status,
		"version": b.Version,
	}
}
