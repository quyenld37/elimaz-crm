package catalog

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"unicode"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog/internal/store"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// Sửa, xóa thuộc tính và giá trị (SP-4). Biến thể lưu màu, size bằng chữ (variants.color, variants.size), ảnh gắn màu
// bằng product_images.color: đổi tên giá trị của thuộc tính color, size phải đổi cả những chỗ đó.
// Thứ tự khóa (ADR-46 nhóm 4): thuộc tính → giá trị → mẫu (id tăng dần) → dòng nối → ảnh → biến thể.

// Mã hai thuộc tính gắn với biến thể.
const (
	codeColor = "color"
	codeSize  = "size"
)

// AttributePatch là phần sửa của thuộc tính; trường nil giữ nguyên.
type AttributePatch struct {
	Name     *string
	Position *int
}

// AttributeValuePatch là phần sửa của giá trị; trường nil giữ nguyên.
type AttributeValuePatch struct {
	Value    *string
	Position *int
}

// AttributeInUseError báo thuộc tính hay giá trị còn Products mẫu chưa xóa đang dùng. errors.Is khớp ErrAttributeInUse.
type AttributeInUseError struct{ Products int }

func (e *AttributeInUseError) Error() string {
	return fmt.Sprintf("%v: %d mẫu", ErrAttributeInUse, e.Products)
}

// Is cho errors.Is(err, ErrAttributeInUse).
func (e *AttributeInUseError) Is(target error) bool { return target == ErrAttributeInUse }

// UpdateAttribute sửa tên, vị trí của thuộc tính id khi version còn khớp; version tăng 1. Lỗi: ErrNotFound,
// ErrVersionConflict, ErrInvalidInput.
func (w Writer) UpdateAttribute(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, p AttributePatch,
	actor identity.AuthUser,
) (Attribute, error) {
	if err := w.check(); err != nil {
		return Attribute{}, err
	}
	q := store.New(tx)
	before, err := lockAttribute(ctx, q, id, version)
	if err != nil {
		return Attribute{}, err
	}
	after := before
	if p.Name != nil {
		after.Name = strings.TrimSpace(*p.Name)
	}
	if after.Position, err = patchPosition(before.Position, p.Position); err != nil {
		return Attribute{}, err
	}
	if !validLine(after.Name, maxClassName) {
		return Attribute{}, ErrInvalidInput
	}
	if after.Version, err = q.UpdateAttribute(ctx, store.UpdateAttributeParams{
		ID: id, Version: version, Name: after.Name, Position: after.Position,
	}); err != nil {
		return Attribute{}, fmt.Errorf("sửa thuộc tính: %w", err)
	}
	if err := w.audit(ctx, tx, actor, "catalog.attribute.update", "catalog.attribute", id,
		attributeAudit(before), attributeAudit(after)); err != nil {
		return Attribute{}, err
	}
	all, err := ListAttributes(ctx, tx)
	if err != nil {
		return Attribute{}, err
	}
	for _, a := range all {
		if a.ID == id {
			return a, nil
		}
	}
	return Attribute{}, ErrNotFound // không xảy ra khi đã giữ khóa dòng
}

// DeleteAttribute xóa thuộc tính id cùng mọi giá trị khi version còn khớp và không mẫu chưa xóa nào dùng; dòng nối
// của mẫu đã xóa bị bỏ theo. Lỗi: ErrNotFound, ErrVersionConflict, ErrAttributeProtected (màu, size, thuộc tính bắt
// buộc để lên kệ), *AttributeInUseError.
func (w Writer) DeleteAttribute(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, actor identity.AuthUser) error {
	if err := w.check(); err != nil {
		return err
	}
	q := store.New(tx)
	row, err := lockAttributeRow(ctx, q, id)
	if err != nil {
		return err
	}
	if row.Version != version {
		return ErrVersionConflict
	}
	// Xóa thuộc tính bắt buộc để lên kệ (catalog.product_readiness_v) là mất điều kiện mà không ai biết.
	if row.Code == codeColor || row.Code == codeSize || row.RequiredForShelf {
		return ErrAttributeProtected
	}
	before := attributeFromRow(row)
	values, err := q.LockValuesOfAttribute(ctx, id)
	if err != nil {
		return fmt.Errorf("khóa giá trị của thuộc tính: %w", err)
	}
	if _, err := q.LockDeletedProductsByValues(ctx, values); err != nil {
		return fmt.Errorf("khóa mẫu đã xóa: %w", err)
	}
	// Chặn thêm giá trị và gán giá trị mới rồi mới đếm.
	if _, err := q.LockAttributeForDelete(ctx, id); err != nil {
		return fmt.Errorf("khóa thuộc tính: %w", err)
	}
	all, err := q.ListValuesOfAttribute(ctx, id)
	if err != nil {
		return fmt.Errorf("đọc giá trị của thuộc tính: %w", err)
	}
	values = values[:0]
	for _, v := range all {
		values = append(values, v.ID)
	}
	if err := deleteValues(ctx, q, id, values); err != nil {
		return err
	}
	if err := q.DeleteAttribute(ctx, id); err != nil {
		return fmt.Errorf("xóa thuộc tính: %w", err)
	}
	audit := attributeAudit(before)
	audit["values"] = len(values)
	return w.audit(ctx, tx, actor, "catalog.attribute.delete", "catalog.attribute", id, audit, nil)
}

// UpdateAttributeValue sửa chữ, vị trí của giá trị id khi version còn khớp; version tăng 1. Đổi tên giá trị của thuộc
// tính màu, size thì đổi cả biến thể, ảnh gắn màu đang mang đúng tên cũ (version biến thể, version mẫu tăng 1, phát
// product.updated); SKU, mã vạch, tên trong đơn cũ không đổi. Lỗi: ErrNotFound, ErrVersionConflict, ErrInvalidInput,
// ErrAlreadyExists (trùng giá trị khác theo sameValueName), ErrDuplicateOption (mẫu đã có biến thể tên mới).
// Lỗi trả về thì tx phải lùi.
func (w Writer) UpdateAttributeValue(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, p AttributeValuePatch,
	actor identity.AuthUser,
) (AttributeValue, error) {
	if err := w.check(); err != nil {
		return AttributeValue{}, err
	}
	q := store.New(tx)
	attr, before, err := lockValue(ctx, q, id, version)
	if err != nil {
		return AttributeValue{}, err
	}
	after := before
	if after.Position, err = patchPosition(before.Position, p.Position); err != nil {
		return AttributeValue{}, err
	}
	products := 0
	if p.Value != nil && strings.TrimSpace(*p.Value) != before.Value {
		after.Value = strings.TrimSpace(*p.Value)
		variantText := attr.Code == codeColor || attr.Code == codeSize
		limit := maxClassName
		if variantText {
			limit = maxOption
		}
		if !validValue(after.Value, limit) {
			return AttributeValue{}, ErrInvalidInput
		}
		if err := valueNameFree(ctx, q, attr.ID, id, after.Value); err != nil {
			return AttributeValue{}, err
		}
		if variantText {
			if products, err = w.renameOption(ctx, tx, actor.TenantID, attr.Code, before.Value, after.Value); err != nil {
				return AttributeValue{}, err
			}
		}
	}
	// Câu này nâng khóa dòng giá trị lên FOR UPDATE nên chạy sau khi đã khóa mẫu.
	if after.Version, err = q.UpdateAttributeValue(ctx, store.UpdateAttributeValueParams{
		ID: id, Version: version, Value: after.Value, Position: after.Position,
	}); err != nil {
		return AttributeValue{}, fmt.Errorf("sửa giá trị thuộc tính: %w", mapWriteError(err))
	}
	audit := valueAudit(after)
	audit["products"] = products
	if err := w.audit(ctx, tx, actor, "catalog.attribute.update_value", "catalog.attribute", attr.ID,
		valueAudit(before), audit); err != nil {
		return AttributeValue{}, err
	}
	counts, err := attributeUsage(ctx, q)
	if err != nil {
		return AttributeValue{}, err
	}
	after.ProductCount = counts[id]
	return after, nil
}

// DeleteAttributeValue xóa giá trị id khi version còn khớp và không mẫu chưa xóa nào dùng (dòng nối; với màu, size
// còn tính chữ ở biến thể); dòng nối của mẫu đã xóa bị bỏ theo. Lỗi: ErrNotFound, ErrVersionConflict,
// *AttributeInUseError.
func (w Writer) DeleteAttributeValue(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, actor identity.AuthUser) error {
	if err := w.check(); err != nil {
		return err
	}
	ids, q := []uuid.UUID{id}, store.New(tx)
	attr, before, err := lockValue(ctx, q, id, version)
	if err != nil {
		return err
	}
	if _, err := q.LockDeletedProductsByValues(ctx, ids); err != nil {
		return fmt.Errorf("khóa mẫu đã xóa: %w", err)
	}
	if err := deleteValues(ctx, q, id, ids); err != nil {
		return err
	}
	return w.audit(ctx, tx, actor, "catalog.attribute.delete_value", "catalog.attribute", attr.ID, valueAudit(before), nil)
}

// deleteValues chặn gán mới (FOR UPDATE), đếm mẫu đang dùng counted (mã thuộc tính hoặc mã giá trị) rồi xóa dòng nối
// của mẫu đã xóa và các giá trị ids.
func deleteValues(ctx context.Context, q *store.Queries, counted uuid.UUID, ids []uuid.UUID) error {
	if _, err := q.LockAttributeValuesForDelete(ctx, ids); err != nil {
		return fmt.Errorf("khóa giá trị thuộc tính: %w", err)
	}
	counts, err := attributeUsage(ctx, q)
	if err != nil {
		return err
	}
	if n := counts[counted]; n > 0 {
		return &AttributeInUseError{Products: n}
	}
	if err := q.DeleteDeletedProductValueLinks(ctx, ids); err != nil {
		return fmt.Errorf("bỏ dòng nối của mẫu đã xóa: %w", err)
	}
	if err := q.DeleteAttributeValuesByID(ctx, ids); err != nil {
		return fmt.Errorf("xóa giá trị thuộc tính: %w", mapWriteError(err))
	}
	return nil
}

// renameOption đổi tên màu (code color) hay size (code size) từ oldName sang newName ở biến thể và ảnh của mọi mẫu,
// cả mẫu đã xóa (khôi phục vẫn đúng tên); trả số mẫu đã đổi.
func (w Writer) renameOption(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, code, oldName, newName string) (int, error) {
	q := store.New(tx)
	products, err := q.LockProductsByOptionName(ctx, store.LockProductsByOptionNameParams{Code: code, Name: oldName})
	if err != nil {
		return 0, fmt.Errorf("khóa mẫu dùng giá trị: %w", err)
	}
	if len(products) == 0 {
		return 0, nil
	}
	ids := make([]uuid.UUID, 0, len(products))
	for _, p := range products {
		ids = append(ids, p.ID)
	}
	if code == codeColor {
		if _, err := q.LockImagesByColor(ctx, store.LockImagesByColorParams{ProductIds: ids, Color: oldName}); err != nil {
			return 0, fmt.Errorf("khóa ảnh gắn màu: %w", err)
		}
	}
	if _, err := q.LockVariantsByOptionName(ctx, store.LockVariantsByOptionNameParams{
		ProductIds: ids, Code: code, Name: oldName,
	}); err != nil {
		return 0, fmt.Errorf("khóa biến thể: %w", err)
	}
	if code == codeColor {
		if err := q.RenameImageColor(ctx, store.RenameImageColorParams{ProductIds: ids, OldName: oldName, NewName: newName}); err != nil {
			return 0, fmt.Errorf("đổi màu của ảnh: %w", err)
		}
		err = q.RenameVariantColor(ctx, store.RenameVariantColorParams{ProductIds: ids, OldName: oldName, NewName: newName})
	} else {
		err = q.RenameVariantSize(ctx, store.RenameVariantSizeParams{ProductIds: ids, OldName: oldName, NewName: newName})
	}
	if err != nil {
		return 0, fmt.Errorf("đổi tên ở biến thể: %w", mapWriteError(err))
	}
	for _, p := range products {
		if err := w.bumpProduct(ctx, tx, tenantID, Product{ID: p.ID, SellerID: p.SellerID, Version: p.Version}); err != nil {
			return 0, err
		}
	}
	return len(products), nil
}

// lockAttributeRow khóa dòng thuộc tính id; không có trong shop → ErrNotFound.
func lockAttributeRow(ctx context.Context, q *store.Queries, id uuid.UUID) (store.LockAttributeRow, error) {
	row, err := q.LockAttribute(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return store.LockAttributeRow{}, ErrNotFound
	}
	if err != nil {
		return store.LockAttributeRow{}, fmt.Errorf("khóa thuộc tính: %w", err)
	}
	return row, nil
}

// lockAttribute khóa dòng thuộc tính id và so version.
func lockAttribute(ctx context.Context, q *store.Queries, id uuid.UUID, version int64) (Attribute, error) {
	row, err := lockAttributeRow(ctx, q, id)
	if err != nil {
		return Attribute{}, err
	}
	if row.Version != version {
		return Attribute{}, ErrVersionConflict
	}
	return attributeFromRow(row), nil
}

func attributeFromRow(r store.LockAttributeRow) Attribute {
	return Attribute{ID: r.ID, Code: r.Code, Name: r.Name, Position: r.Position, Version: r.Version}
}

// lockValue khóa thuộc tính rồi giá trị id (ADR-46 nhóm 4) và so version của giá trị.
func lockValue(ctx context.Context, q *store.Queries, id uuid.UUID, version int64) (store.LockAttributeRow, AttributeValue, error) {
	var none store.LockAttributeRow
	attributeID, err := q.GetAttributeValueAttributeID(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return none, AttributeValue{}, ErrNotFound
	}
	if err != nil {
		return none, AttributeValue{}, fmt.Errorf("đọc thuộc tính của giá trị: %w", err)
	}
	attr, err := lockAttributeRow(ctx, q, attributeID)
	if err != nil {
		return none, AttributeValue{}, err
	}
	row, err := q.LockAttributeValue(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return none, AttributeValue{}, ErrNotFound
	}
	if err != nil {
		return none, AttributeValue{}, fmt.Errorf("khóa giá trị thuộc tính: %w", err)
	}
	if row.Version != version {
		return none, AttributeValue{}, ErrVersionConflict
	}
	return attr, valueFromRow(row), nil
}

// valueNameFree: không giá trị nào khác self của thuộc tính trùng tên value (sameValueName).
func valueNameFree(ctx context.Context, q *store.Queries, attributeID, self uuid.UUID, value string) error {
	rows, err := q.ListValuesOfAttribute(ctx, attributeID)
	if err != nil {
		return fmt.Errorf("đọc giá trị của thuộc tính: %w", err)
	}
	for _, r := range rows {
		if r.ID != self && sameValueName(r.Value, value) {
			return ErrAlreadyExists
		}
	}
	return nil
}

// sameValueName: tên đang gõ typed có trùng giá trị đã có have không. Không kể hoa thường, khoảng trắng thừa; có kể dấu,
// để có "Đỏ" vẫn thêm được "Đô". Riêng typed không dấu thì so bỏ dấu: "den" là "Đen" đã có. Dấu rời (NFD) cũng so bỏ dấu,
// vì không so từng chữ được với dạng dựng sẵn. Màn hình dùng cùng luật (findValue trong console).
func sameValueName(have, typed string) bool {
	plain := func(s string) string { return strings.ToLower(strings.Join(strings.Fields(s), " ")) }
	h, t, folded := plain(have), plain(typed), textnorm.Fold(typed)
	if h == t {
		return true
	}
	loose := strings.ContainsFunc(h+t, func(r rune) bool { return unicode.Is(unicode.Mn, r) })
	return (t == folded || loose) && textnorm.Fold(have) == folded
}

// attributeUsage trả số mẫu chưa xóa dùng mỗi thuộc tính, giá trị (theo mã).
func attributeUsage(ctx context.Context, q *store.Queries) (map[uuid.UUID]int, error) {
	rows, err := q.CountAttributeUsage(ctx)
	if err != nil {
		return nil, fmt.Errorf("đếm mẫu dùng thuộc tính: %w", err)
	}
	out := make(map[uuid.UUID]int, len(rows))
	for _, r := range rows {
		out[r.ID] = int(r.Products)
	}
	return out, nil
}

// validValue: một dòng 1..limit ký tự, không có ";" (tách nhiều giá trị trong ô Excel).
func validValue(s string, limit int) bool { return validLine(s, limit) && !strings.Contains(s, ";") }

func patchPosition(cur int32, p *int) (int32, error) {
	if p == nil {
		return cur, nil
	}
	if *p < math.MinInt32 || *p > math.MaxInt32 {
		return 0, ErrInvalidInput
	}
	return int32(*p), nil
}

func valueFromRow(r store.LockAttributeValueRow) AttributeValue {
	return AttributeValue{ID: r.ID, AttributeID: r.AttributeID, Value: r.Value, Position: r.Position, Version: r.Version}
}

func attributeAudit(a Attribute) map[string]any {
	return map[string]any{"code": a.Code, "name": a.Name, "position": a.Position, "version": a.Version}
}

func valueAudit(v AttributeValue) map[string]any {
	return map[string]any{"valueId": v.ID.String(), "value": v.Value, "position": v.Position, "version": v.Version}
}
