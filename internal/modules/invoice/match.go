package invoice

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// Ghép sản phẩm (màu, size) với tên xuất hóa đơn (plan hoa-don-dien-tu-may-chu, PR HD-2). Mỗi sản phẩm ghép tối đa một
// tên; chỉ ghép được tên đang bật. Sản phẩm, danh mục đọc qua view đã công bố của catalog, luôn theo người bán.

// MaxUnmatch là số sản phẩm tối đa của một lần hủy ghép.
const MaxUnmatch = 200

// Variant là một dòng của tab Ghép sản phẩm: sản phẩm (màu, size) kèm tên đang ghép (NameID nil: chưa ghép).
type Variant struct {
	VariantID, ProductID                       uuid.UUID
	ProductCode, ProductName, Color, Size, SKU string
	Price                                      int64
	Unit, CategoryName                         string
	NameID                                     *uuid.UUID
	InvoiceName                                string
}

// VariantFilter lọc danh sách sản phẩm ghép. UnmatchedOnly: tab Sản phẩm chưa ghép. Q: tên sản phẩm chứa Q (không phân
// biệt hoa thường, dấu), hoặc SKU, mã sản phẩm bắt đầu bằng Q. Cursor: mã sản phẩm (màu, size) cuối của trang trước.
// Limit 0 → 50, còn lại kẹp vào 1..MaxPage.
type VariantFilter struct {
	UnmatchedOnly              bool
	Q                          string
	CategoryID, NameID, Cursor *uuid.UUID
	Limit                      int
}

// ListVariants trả một trang sản phẩm (màu, size) của người bán sellerID, mẫu mới trước; next khác nil khi còn trang sau.
func ListVariants(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, f VariantFilter) (items []Variant, next *uuid.UUID, err error) {
	limit := pageLimit(f.Limit)
	q := strings.TrimSpace(f.Q)
	rows, err := store.New(tx).ListVariants(ctx, store.ListVariantsParams{
		SellerID: sellerID, UnmatchedOnly: f.UnmatchedOnly, NameID: f.NameID, CategoryID: f.CategoryID,
		QFold: likePattern(textnorm.Fold(q)), QCode: likePattern(strings.ToUpper(q)), Cursor: f.Cursor,
		Lim: int32(limit + 1), //nolint:gosec // G115: limit ≤ MaxPage
	})
	if err != nil {
		return nil, nil, fmt.Errorf("đọc sản phẩm ghép tên xuất hóa đơn: %w", err)
	}
	if len(rows) > limit {
		rows = rows[:limit]
		next = &rows[limit-1].VariantID
	}
	items = make([]Variant, 0, len(rows))
	for _, r := range rows {
		items = append(items, Variant{
			VariantID: r.VariantID, ProductID: r.ProductID, ProductCode: r.ProductCode, ProductName: r.ProductName,
			Color: r.Color, Size: r.Size, SKU: r.Sku, Price: r.Price, Unit: r.Unit, CategoryName: r.CategoryName,
			NameID: r.NameID, InvoiceName: r.InvoiceName,
		})
	}
	return items, next, nil
}

// CountVariants đếm cho hai tab: mọi sản phẩm (màu, size) của người bán sellerID, và số chưa ghép.
func CountVariants(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID) (all, unmatched int64, err error) {
	r, err := store.New(tx).CountVariants(ctx, sellerID)
	if err != nil {
		return 0, 0, fmt.Errorf("đếm sản phẩm ghép tên xuất hóa đơn: %w", err)
	}
	return r.Total, r.Unmatched, nil
}

// MatchVariant ghép sản phẩm variantID của người bán sellerID với tên nameID (đang ghép tên khác thì đổi), trong tx của
// bên gọi; by là người ghép. Giữ khóa chia sẻ dòng tên tới hết transaction nên không ghép lọt vào tên đang bị tắt. Lỗi:
// ErrVariantNotFound, ErrNameNotFound, ErrNameInactive. Audit do bên gọi ghi.
func MatchVariant(ctx context.Context, tx pgx.Tx, tenantID, sellerID, variantID, nameID, by uuid.UUID) error {
	q := store.New(tx)
	found, err := q.VariantExists(ctx, store.VariantExistsParams{VariantID: variantID, SellerID: sellerID})
	if err != nil {
		return fmt.Errorf("đọc sản phẩm cần ghép: %w", err)
	}
	if !found {
		return ErrVariantNotFound
	}
	n, err := q.LockNameShared(ctx, nameID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return ErrNameNotFound
	case err != nil:
		return fmt.Errorf("khóa tên xuất hóa đơn để ghép: %w", err)
	case !n.Active:
		return ErrNameInactive
	}
	if err := q.UpsertVariantName(ctx, store.UpsertVariantNameParams{
		TenantID: tenantID, VariantID: variantID, NameID: nameID, MatchedBy: &by,
	}); err != nil {
		return fmt.Errorf("ghép sản phẩm với tên xuất hóa đơn: %w", err)
	}
	return nil
}

// UnmatchVariants hủy ghép các sản phẩm ids trong tx của bên gọi, trả số dòng đã gỡ (dòng chưa ghép thì bỏ qua). Rỗng
// hoặc quá MaxUnmatch mã → ErrSettingOutOfRange (ô variantIds). Audit do bên gọi ghi.
func UnmatchVariants(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (int64, error) {
	if len(ids) == 0 || len(ids) > MaxUnmatch {
		return 0, &SettingOutOfRangeError{Field: "variantIds"}
	}
	n, err := store.New(tx).DeleteVariantNames(ctx, ids)
	if err != nil {
		return 0, fmt.Errorf("hủy ghép sản phẩm: %w", err)
	}
	return n, nil
}
