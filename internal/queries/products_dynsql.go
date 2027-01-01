package queries

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// ErrInvalidInput báo bộ lọc, chuỗi tìm, giới hạn hay con trỏ không hợp lệ.
var ErrInvalidInput = errors.New("queries: dữ liệu vào không hợp lệ")

// Giới hạn của danh sách và tìm.
const (
	MaxListLimit   = 100  // ProductFilter.Limit tối đa
	MaxSearchLimit = 100  // SearchVariants limit tối đa
	maxQueryRunes  = 100  // chuỗi tìm (sau khi bỏ khoảng trắng đầu cuối) tối đa
	maxQMatches    = 1000 // số mẫu khớp ProductFilter.Q tối đa (catalog.search_products)
)

// ProductSort là kiểu xếp của ListProducts.
type ProductSort string

// Các kiểu xếp. cost là Giá vốn (bảng inventory.variant_costs); cost, price xếp theo số nhỏ nhất của các biến thể,
// onHand theo tổng tồn trong phạm vi kho. Chưa có giá vốn (hay mẫu chưa có biến thể) đứng cuối ở cả hai chiều.
const (
	SortUpdated ProductSort = "updated"
	SortCode    ProductSort = "code"
	SortName    ProductSort = "name" // theo tên không dấu (name_search)
	SortCost    ProductSort = "cost"
	SortPrice   ProductSort = "price"
	SortOnHand  ProductSort = "onHand"
)

// cursorV2 mở đầu con trỏ có ghi kiểu xếp. Con trỏ cũ (updated giảm) bắt đầu bằng chữ số rồi dấu chấm.
const cursorV2 = "2|"

// Cursor là vị trí sau dòng cuối của một trang danh sách mẫu: kiểu xếp, chiều, giá trị xếp và id của dòng đó. Giá trị
// không (Sort rỗng, Asc sai) là thứ tự mặc định: updated_at giảm, rồi id giảm.
type Cursor struct {
	Sort      ProductSort // rỗng: updated
	Asc       bool
	UpdatedAt time.Time // giá trị xếp của updated
	Text      string    // giá trị xếp của code, name
	Num       *int64    // giá trị xếp của cost, price, onHand; nil: chưa có giá trị
	ID        uuid.UUID
}

func (c Cursor) sort() ProductSort {
	if c.Sort == "" {
		return SortUpdated
	}
	return c.Sort
}

// String mã hóa con trỏ thành chuỗi mờ cho API. Thứ tự mặc định giữ dạng cũ (base64url của "<unix micro>.<id>"); kiểu
// khác là base64url của "2|<kiểu>|<a tăng, d giảm>|<id>|<giá trị>".
func (c Cursor) String() string {
	micros := strconv.FormatInt(c.UpdatedAt.UnixMicro(), 10)
	s := c.sort()
	if s == SortUpdated && !c.Asc {
		return base64.RawURLEncoding.EncodeToString([]byte(micros + "." + c.ID.String()))
	}
	dir := "d"
	if c.Asc {
		dir = "a"
	}
	var value string
	switch {
	case s == SortUpdated:
		value = micros
	case s == SortCode || s == SortName:
		value = c.Text
	case c.Num != nil:
		value = strconv.FormatInt(*c.Num, 10)
	}
	return base64.RawURLEncoding.EncodeToString([]byte(cursorV2 + string(s) + "|" + dir + "|" + c.ID.String() + "|" + value))
}

// ParseCursor đọc chuỗi do Cursor.String tạo. Hỏng → ErrInvalidInput.
func ParseCursor(s string) (Cursor, error) {
	raw, err := base64.RawURLEncoding.DecodeString(s)
	if err == nil {
		var c Cursor
		var ok bool
		if rest, v2 := strings.CutPrefix(string(raw), cursorV2); v2 {
			c, ok = parseSortCursor(rest)
		} else {
			c, ok = parseUpdatedCursor(string(raw))
		}
		if ok {
			return c, nil
		}
	}
	return Cursor{}, fmt.Errorf("đọc con trỏ: %w", ErrInvalidInput)
}

func parseUpdatedCursor(raw string) (Cursor, bool) {
	ts, id, ok := strings.Cut(raw, ".")
	micros, errTS := strconv.ParseInt(ts, 10, 64)
	u, errID := uuid.Parse(id)
	if !ok || errTS != nil || errID != nil {
		return Cursor{}, false
	}
	return Cursor{UpdatedAt: time.UnixMicro(micros).UTC(), ID: u}, true
}

func parseSortCursor(raw string) (Cursor, bool) {
	parts := strings.SplitN(raw, "|", 4) // kiểu, chiều, id, giá trị (giá trị có thể chứa "|")
	if len(parts) != 4 || (parts[1] != "a" && parts[1] != "d") {
		return Cursor{}, false
	}
	id, err := uuid.Parse(parts[2])
	if err != nil {
		return Cursor{}, false
	}
	c := Cursor{Sort: ProductSort(parts[0]), Asc: parts[1] == "a", ID: id}
	value := parts[3]
	switch c.Sort {
	case SortUpdated:
		micros, err := strconv.ParseInt(value, 10, 64)
		c.UpdatedAt = time.UnixMicro(micros).UTC()
		return c, err == nil
	case SortCode, SortName:
		c.Text = value
		// PostgreSQL từ chối byte 0 và chuỗi không phải UTF-8: chặn ở đây để thành 400, không phải 500.
		return c, utf8.ValidString(value) && !strings.ContainsRune(value, 0)
	case SortCost, SortPrice, SortOnHand:
		if value == "" {
			return c, c.Sort != SortOnHand // tổng tồn luôn có số
		}
		n, err := strconv.ParseInt(value, 10, 64)
		c.Num = &n
		return c, err == nil
	}
	return Cursor{}, false
}

// ProductFilter là bộ lọc của ListProducts. SellerID bắt buộc (ADR-29). Q: tìm theo mã mẫu, SKU (tiền tố), barcode
// (đúng), tên không dấu (khớp hơn 1.000 mẫu: chỉ 1.000 mẫu sửa gần nhất). Status rỗng: mọi trạng thái trừ ngừng bán
// (discontinued), riêng Stock = StockShortage thì gồm cả ngừng bán (thiếu hàng của mẫu nào cũng phải xử lý, và khớp số
// đếm ProductCounts). CategoryID: danh mục đó và mọi danh mục con, cháu. WarehouseID khác uuid.Nil: thêm cột Available ở kho đó (bên gọi đã kiểm
// quyền xem kho). Code: khớp đúng mã mẫu, SKU (không phân biệt hoa thường) hoặc barcode; rỗng không lọc; có Code mà
// Status rỗng thì gồm cả ngừng bán (chủ shop 25/12/2026: gõ hay quét đúng mã thì phải ra). Sort rỗng:
// updated giảm (bỏ qua Desc); khác rỗng: chiều theo Desc. SeeCost: người gọi được xem Giá vốn (Sort cost cần). Phạm vi
// kho của StockInStock, StockAvailable và SortOnHand: đúng WarehouseID nếu có, không thì AllWarehouses hay WarehouseIDs.
// Cursor: trang sau, phải cùng kiểu và chiều xếp. Limit 1–100.
type ProductFilter struct {
	SellerID    uuid.UUID
	Q           string
	Status      []string
	CategoryID  *uuid.UUID
	TagID       *uuid.UUID
	WarehouseID uuid.UUID
	// Stock: StockLow, StockOut, StockShortage ở kho WarehouseID (bắt buộc đi cùng), hoặc StockInStock, StockAvailable
	// trong phạm vi kho; rỗng không lọc. MissingImage: chỉ mẫu chưa ngừng bán chưa có ảnh (Task 576).
	Stock         string
	MissingImage  bool
	Sort          ProductSort
	Desc          bool
	Code          string
	AllWarehouses bool
	WarehouseIDs  []uuid.UUID
	SeeCost       bool
	Cursor        *Cursor
	Limit         int
}

// order trả kiểu xếp và chiều có hiệu lực.
func (f ProductFilter) order() (ProductSort, bool) {
	if f.Sort == "" {
		return SortUpdated, true
	}
	return f.Sort, f.Desc
}

// ProductRow là một mẫu của danh sách. CategoryPath: tên danh mục từ gốc tới lá (rỗng khi chưa gán). MinPrice,
// MaxPrice: 0 khi mẫu chưa có biến thể. Available: tổng có thể bán của các biến thể ở kho của bộ lọc (có thể âm:
// thiếu so với phần giữ; 0 khi chưa có dòng số dư nào ở kho đó); nil khi bộ lọc không có kho. Ảnh bìa: ảnh có vị trí
// nhỏ nhất.
type ProductRow struct {
	ProductID    uuid.UUID
	Code         string
	Name         string
	Status       string
	CategoryID   *uuid.UUID
	CategoryPath []string
	VariantCount int
	MinPrice     int64
	MaxPrice     int64
	Available    *int64
	UpdatedAt    time.Time
	// CoverImageID, CoverFileID: ảnh đang hiện đứng đầu của mẫu (catalog.product_images_v); nil khi chưa có ảnh.
	// Bên gọi lấy đường dẫn bằng catalog.ResolveImages.
	CoverImageID *uuid.UUID
	CoverFileID  *uuid.UUID
}

// productRecord là một dòng của câu trang: mẫu, giá trị xếp (cho con trỏ) và tổng số mẫu khớp bộ lọc.
type productRecord struct {
	ProductRow
	sortNum  *int64
	sortText *string
	total    int64
}

// ListProducts trả một trang mẫu (chưa xóa) của người bán f.SellerID theo f.Sort (mặc định sửa gần nhất trước), con trỏ
// trang sau (nil khi hết) và tổng số mẫu khớp bộ lọc (không tính con trỏ). Chạy trong tenancy.WithTenant. Lỗi:
// ErrInvalidInput.
func ListProducts(ctx context.Context, tx pgx.Tx, f ProductFilter) ([]ProductRow, *Cursor, int, error) {
	var tree categoryTree
	var inCategory []uuid.UUID
	if f.CategoryID != nil {
		var err error
		if tree, err = readCategoryTree(ctx, tx); err != nil {
			return nil, nil, 0, err
		}
		inCategory = tree.subtree(*f.CategoryID)
	}
	// JIT biên dịch câu này mất khoảng 380 ms trong khi chạy chỉ 170 ms (CI, 3.000 mẫu × 12): tắt tới hết transaction.
	if _, err := tx.Exec(ctx, "SELECT set_config('jit', 'off', true)"); err != nil {
		return nil, nil, 0, fmt.Errorf("tắt JIT: %w", err)
	}
	recs, err := readProducts(ctx, tx, f, inCategory)
	if err != nil {
		return nil, nil, 0, err
	}
	var next *Cursor
	if len(recs) > f.Limit {
		recs = recs[:f.Limit]
		next = cursorAfter(f, recs[len(recs)-1])
	}
	total := 0
	switch {
	case len(recs) > 0:
		total = int(recs[0].total)
	case f.Cursor != nil:
		// Trang sau rỗng (mẫu vừa bị xóa hay đổi): tổng đi theo dòng, nên đọc lại từ đầu một dòng.
		first := f
		first.Cursor, first.Limit = nil, 1
		head, err := readProducts(ctx, tx, first, inCategory)
		if err != nil {
			return nil, nil, 0, err
		}
		if len(head) > 0 {
			total = int(head[0].total)
		}
	}
	out := make([]ProductRow, 0, len(recs))
	for _, r := range recs {
		out = append(out, r.ProductRow)
	}
	if tree == nil && slices.ContainsFunc(out, func(p ProductRow) bool { return p.CategoryID != nil }) {
		if tree, err = readCategoryTree(ctx, tx); err != nil {
			return nil, nil, 0, err
		}
	}
	for i := range out {
		if out[i].CategoryID != nil {
			out[i].CategoryPath = tree.path(*out[i].CategoryID)
		}
	}
	return out, next, total, nil
}

// readProducts chạy câu trang của f (tối đa Limit + 1 dòng).
func readProducts(ctx context.Context, tx pgx.Tx, f ProductFilter, inCategory []uuid.UUID) ([]productRecord, error) {
	q, err := buildProductsQuery(f, inCategory)
	if err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, q.statement(), q.args...)
	if err != nil {
		return nil, fmt.Errorf("đọc danh sách mẫu: %w", err)
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (productRecord, error) {
		var p productRecord
		var n int64
		err := r.Scan(&p.ProductID, &p.Code, &p.Name, &p.Status, &p.CategoryID, &n, &p.MinPrice, &p.MaxPrice,
			&p.Available, &p.UpdatedAt, &p.CoverImageID, &p.CoverFileID, &p.sortNum, &p.sortText, &p.total)
		p.VariantCount = int(n)
		return p, err //nolint:wrapcheck // bọc ở dưới
	})
	if err != nil {
		return nil, fmt.Errorf("đọc danh sách mẫu: %w", err)
	}
	return out, nil
}

// cursorAfter là con trỏ đứng sau dòng last của danh sách lọc f.
func cursorAfter(f ProductFilter, last productRecord) *Cursor {
	sort, desc := f.order()
	c := &Cursor{ID: last.ProductID, Asc: !desc, Num: last.sortNum}
	if sort != SortUpdated || c.Asc {
		c.Sort = sort // thứ tự mặc định để trống: con trỏ giữ dạng cũ
	}
	if sort == SortUpdated {
		c.UpdatedAt = last.UpdatedAt
	}
	if last.sortText != nil {
		c.Text = *last.sortText
	}
	return c
}

// categoryTree là cây danh mục của shop (catalog.categories_v, mọi trạng thái), theo mã. Cây nhỏ và có giới hạn (tối
// đa 3 cấp, danh mục do nhân viên tạo tay) nên đọc cả cây một lần mỗi trang thay vì ghép vào câu danh sách.
type categoryTree map[uuid.UUID]categoryNode

type categoryNode struct {
	parent *uuid.UUID
	name   string
}

func readCategoryTree(ctx context.Context, tx pgx.Tx) (categoryTree, error) {
	rows, err := tx.Query(ctx, "SELECT category_id, parent_id, name FROM catalog.categories_v")
	if err != nil {
		return nil, fmt.Errorf("đọc cây danh mục: %w", err)
	}
	tree := categoryTree{}
	var id uuid.UUID
	var n categoryNode
	_, err = pgx.ForEachRow(rows, []any{&id, &n.parent, &n.name}, func() error {
		tree[id] = n
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("đọc cây danh mục: %w", err)
	}
	return tree, nil
}

// subtree trả id cùng mọi danh mục con, cháu của nó (rỗng khi không có danh mục id).
func (t categoryTree) subtree(id uuid.UUID) []uuid.UUID {
	out := []uuid.UUID{}
	for c := range t {
		for cur, depth := c, 0; depth < 3; depth++ {
			if cur == id {
				out = append(out, c)
				break
			}
			n := t[cur]
			if n.parent == nil {
				break
			}
			cur = *n.parent
		}
	}
	return out
}

// path trả tên từ gốc tới id (tối đa 3 cấp).
func (t categoryTree) path(id uuid.UUID) []string {
	var out []string
	for cur, depth := &id, 0; cur != nil && depth < 3; depth++ {
		n, ok := t[*cur]
		if !ok {
			break
		}
		out = append([]string{n.name}, out...)
		cur = n.parent
	}
	return out
}

// productsQuery là câu trang của ListProducts, tách phần để thêm cột tổng số.
type productsQuery struct {
	with, cols, count, from string
	args                    []any
}

// page là câu trang không có cột tổng (explain_test đọc phần này qua productsSQL).
func (q productsQuery) page() string { return q.with + q.cols + "\n" + q.from }

// statement là câu ListProducts chạy: thêm tổng số mẫu khớp bộ lọc làm cột cuối. Câu con đó không tương quan nên
// PostgreSQL chỉ tính một lần cho cả trang.
func (q productsQuery) statement() string { return q.with + q.cols + ", (" + q.count + ")\n" + q.from }

// productsSQL trả phần trang của câu ListProducts (không có cột tổng) và tham số.
func productsSQL(f ProductFilter, inCategory []uuid.UUID) (string, []any, error) {
	q, err := buildProductsQuery(f, inCategory)
	if err != nil {
		return "", nil, err
	}
	return q.page(), q.args, nil
}

// productKey là biểu thức xếp của một kiểu: lateral (rỗng khi xếp theo cột của mẫu) đặt bí danh sk, cột k.
type productKey struct {
	expr, cast, lateral string
	nullable            bool
}

// productSortKey lấy biểu thức xếp từ bảng cố định (không ghép chữ của người gọi). scope trả điều kiện phạm vi kho.
func productSortKey(sort ProductSort, scope func(col string) string) (productKey, error) {
	switch sort {
	case SortUpdated:
		return productKey{expr: "p.updated_at", cast: "timestamptz"}, nil
	case SortCode:
		return productKey{expr: "p.code", cast: "text"}, nil
	case SortName:
		return productKey{expr: "p.name_search", cast: "text"}, nil
	case SortPrice:
		return productKey{expr: "sk.k", cast: "bigint", nullable: true, lateral: `SELECT min(pv.price) AS k
		FROM catalog.variants_v AS pv
		WHERE pv.seller_id = p.seller_id AND pv.product_id = p.product_id`}, nil
	case SortCost:
		return productKey{expr: "sk.k", cast: "bigint", nullable: true, lateral: `SELECT min(cc.avg_cost) AS k
		FROM catalog.variants_v AS cv
		JOIN inventory.variant_costs_v AS cc ON cc.variant_id = cv.variant_id
		WHERE cv.seller_id = p.seller_id AND cv.product_id = p.product_id`}, nil
	case SortOnHand:
		return productKey{expr: "sk.k", cast: "bigint", lateral: `SELECT coalesce(sum(ha.on_hand), 0)::bigint AS k
		FROM catalog.variants_v AS hv
		JOIN inventory.stock_available_v AS ha ON ha.variant_id = hv.variant_id
		WHERE hv.seller_id = p.seller_id AND hv.product_id = p.product_id` + scope("ha.warehouse_id")}, nil
	}
	return productKey{}, fmt.Errorf("kiểu xếp %q: %w", sort, ErrInvalidInput)
}

// cursorCond là điều kiện "đứng sau con trỏ c" theo key, chiều desc. arg thêm một tham số.
func cursorCond(c Cursor, key productKey, desc bool, arg func(any) string) string {
	op := " > "
	if desc {
		op = " < "
	}
	id := arg(c.ID) + "::uuid"
	if key.nullable {
		// Dòng không có giá trị đứng cuối ở cả hai chiều.
		if c.Num == nil {
			return "(" + key.expr + " IS NULL AND p.product_id" + op + id + ")"
		}
		v := arg(*c.Num) + "::bigint"
		return "(" + key.expr + op + v + " OR (" + key.expr + " = " + v + " AND p.product_id" + op + id + ") OR " +
			key.expr + " IS NULL)"
	}
	var value any
	switch key.cast {
	case "timestamptz":
		value = c.UpdatedAt
	case "text":
		value = c.Text
	default:
		value = c.Num
	}
	return "(" + key.expr + ", p.product_id)" + op + "(" + arg(value) + "::" + key.cast + ", " + id + ")"
}

// buildProductsQuery dựng câu của ListProducts (lấy Limit + 1 dòng để biết còn trang sau). Câu con k chọn mã và thứ tự
// của đúng một trang; số biến thể, giá, ảnh bìa, tồn chỉ tính cho các dòng của trang. inCategory: danh mục của bộ lọc
// cùng con, cháu (chỉ dùng khi f.CategoryID khác nil).
func buildProductsQuery(f ProductFilter, inCategory []uuid.UUID) (productsQuery, error) {
	none := productsQuery{}
	sort, desc, err := checkProductFilter(f)
	if err != nil {
		return none, err
	}
	args := &sqlArgs{}
	args.add(f.SellerID) // $1
	conds, err := productConds(f, inCategory, args)
	if err != nil {
		return none, err
	}
	key, err := productSortKey(sort, func(col string) string { return warehouseCond(f, col, args) })
	if err != nil {
		return none, err
	}
	dir, last := " ASC", ""
	if desc {
		dir = " DESC"
	}
	if key.nullable {
		last = " NULLS LAST"
	}
	where := "p.seller_id = $1 AND p.deleted_at IS NULL" + conds
	source, with := "catalog.products_v AS p", ""
	if f.Stock == StockInStock || f.Stock == StockAvailable {
		// Lọc này cộng tồn của mọi mẫu: tính một lần, trang và tổng số cùng đọc kết quả.
		with = "WITH m AS MATERIALIZED (\n\tSELECT p.seller_id, p.product_id, p.code, p.name, p.name_search, p.status, p.category_id, p.updated_at" +
			"\n\tFROM catalog.products_v AS p\n\tWHERE " + where + "\n)\n"
		source, where = "m AS p", "true"
	}
	var page strings.Builder
	page.WriteString("SELECT p.seller_id, p.product_id, p.code, p.name, p.status, p.category_id, p.updated_at, " + key.expr +
		" AS sk\n\tFROM " + source)
	if key.lateral != "" {
		page.WriteString("\n\tCROSS JOIN LATERAL (" + key.lateral + ") AS sk")
	}
	page.WriteString("\n\tWHERE " + where)
	if f.Cursor != nil {
		page.WriteString("\n\tAND " + cursorCond(*f.Cursor, key, desc, args.add))
	}
	page.WriteString("\n\tORDER BY " + key.expr + dir + last + ", p.product_id" + dir + "\n\tLIMIT " + strconv.Itoa(f.Limit+1))
	return productsQuery{
		with:  with,
		cols:  productCols(f, key, args),
		count: "SELECT count(*) FROM " + source + " WHERE " + where,
		from:  productsFrom(page.String(), "ORDER BY k.sk"+dir+last+", k.product_id"+dir),
		args:  args.args,
	}, nil
}

// checkProductFilter kiểm giới hạn, trạng thái, quyền xếp theo giá vốn và con trỏ; trả kiểu và chiều xếp.
func checkProductFilter(f ProductFilter) (ProductSort, bool, error) {
	if f.Limit < 1 || f.Limit > MaxListLimit {
		return "", false, fmt.Errorf("giới hạn %d: %w", f.Limit, ErrInvalidInput)
	}
	for _, s := range f.Status {
		if !slices.Contains([]string{"draft", "active", "out_of_stock", "discontinued"}, s) {
			return "", false, fmt.Errorf("trạng thái %q: %w", s, ErrInvalidInput)
		}
	}
	sort, desc := f.order()
	if sort == SortCost && !f.SeeCost {
		return "", false, fmt.Errorf("xếp theo giá vốn khi không được xem giá: %w", ErrInvalidInput)
	}
	if c := f.Cursor; c != nil && (c.sort() != sort || c.Asc == desc) {
		return "", false, fmt.Errorf("con trỏ của thứ tự khác: %w", ErrInvalidInput)
	}
	return sort, desc, nil
}

// warehouseCond là điều kiện phạm vi kho của bộ lọc trên cột col (rỗng khi mọi kho).
func warehouseCond(f ProductFilter, col string, args *sqlArgs) string {
	ids := f.WarehouseIDs
	switch {
	case f.WarehouseID != uuid.Nil:
		ids = []uuid.UUID{f.WarehouseID}
	case f.AllWarehouses:
		return ""
	}
	return " AND " + col + " = ANY(" + args.add(ids) + "::uuid[])"
}

// productConds trả các điều kiện "AND …" của bộ lọc trên bí danh p (người bán $1 và chưa xóa do bên gọi đặt).
func productConds(f ProductFilter, inCategory []uuid.UUID, args *sqlArgs) (string, error) {
	var where strings.Builder
	and := func(cond string) { where.WriteString("\n\tAND " + cond) }
	switch {
	case len(f.Status) > 0:
		and("p.status = ANY(" + args.add(f.Status) + "::text[])")
	case f.Stock != StockShortage && strings.TrimSpace(f.Code) == "":
		and("p.status <> 'discontinued'")
	}
	if f.CategoryID != nil {
		and("p.category_id = ANY(" + args.add(inCategory) + "::uuid[])")
	}
	if f.TagID != nil {
		and("EXISTS (SELECT 1 FROM catalog.product_tags_v AS t WHERE t.product_id = p.product_id AND t.tag_id = " +
			args.add(*f.TagID) + ")")
	}
	if f.Stock != "" {
		cond, err := productStockCond(f, args)
		if err != nil {
			return "", err
		}
		and(cond)
	}
	if f.MissingImage {
		and(missingImageCond)
	}
	if q := strings.TrimSpace(f.Q); q != "" {
		folded, err := foldQuery(q)
		if err != nil {
			return "", err
		}
		and("p.product_id IN (SELECT catalog.search_products($1, " + args.add(folded) + ", " + args.add(q) + ", " +
			strconv.Itoa(maxQMatches) + "))")
	}
	if code := strings.TrimSpace(f.Code); code != "" {
		and(codeCond(code, args))
	}
	return where.String(), nil
}

// productStockCond: lọc tồn theo phạm vi kho (in_stock, available) hoặc ở đúng một kho (low, out, shortage).
func productStockCond(f ProductFilter, args *sqlArgs) (string, error) {
	if f.Stock == StockInStock || f.Stock == StockAvailable {
		return stockSumCond(f.Stock, warehouseCond(f, "ta.warehouse_id", args))
	}
	if f.WarehouseID == uuid.Nil {
		return "", fmt.Errorf("lọc tồn thiếu kho: %w", ErrInvalidInput)
	}
	return stockCond(f.Stock, args.add(f.WarehouseID))
}

// codeCond khớp đúng mã mẫu, SKU (lưu chữ hoa) hoặc barcode. Ba nhánh UNION để mỗi nhánh đi đúng index duy nhất.
func codeCond(code string, args *sqlArgs) string {
	upper := args.add(strings.ToUpper(code))
	return `p.product_id IN (
		SELECT cp.product_id FROM catalog.products_v AS cp WHERE cp.seller_id = $1 AND cp.code = ` + upper + `
		UNION SELECT cs.product_id FROM catalog.variants_v AS cs WHERE cs.seller_id = $1 AND cs.sku = ` + upper + `
		UNION SELECT cb.product_id FROM catalog.variants_v AS cb WHERE cb.seller_id = $1 AND cb.barcode = ` + args.add(code) + `)`
}

// productCols là danh sách cột của câu trang (không gồm cột tổng); hai cột cuối là giá trị xếp cho con trỏ.
func productCols(f ProductFilter, key productKey, args *sqlArgs) string {
	available := "NULL::bigint"
	if f.WarehouseID != uuid.Nil {
		available = `(SELECT coalesce(sum(a.available), 0)
		FROM catalog.variants_v AS v
		JOIN inventory.stock_available_v AS a ON a.variant_id = v.variant_id
		WHERE v.seller_id = k.seller_id AND v.product_id = k.product_id AND a.warehouse_id = ` + args.add(f.WarehouseID) + `)`
	}
	num, text := "NULL::bigint", "NULL::text"
	switch key.cast {
	case "bigint":
		num = "k.sk"
	case "text":
		text = "k.sk"
	}
	return `SELECT k.product_id, k.code, k.name, k.status, k.category_id, vs.n, coalesce(vs.min_price, 0), coalesce(vs.max_price, 0), ` +
		available + `, k.updated_at, cov.image_id, cov.file_id, ` + num + `, ` + text
}

// productsFrom ghép phần FROM: trang k rồi số biến thể, giá, ảnh bìa của từng dòng.
func productsFrom(page, order string) string {
	return `FROM (
	` + page + `
) AS k
CROSS JOIN LATERAL (
	SELECT count(*) AS n, min(v.price) AS min_price, max(v.price) AS max_price
	FROM catalog.variants_v AS v
	WHERE v.seller_id = k.seller_id AND v.product_id = k.product_id
) AS vs
LEFT JOIN LATERAL (
	SELECT i.image_id, i.file_id
	FROM catalog.product_images_v AS i
	WHERE i.product_id = k.product_id
	ORDER BY i.position, i.image_id
	LIMIT 1
) AS cov ON true
` + order
}

// foldQuery kiểm độ dài chuỗi tìm (1–100 ký tự sau khi bỏ khoảng trắng đầu cuối) và trả dạng không dấu.
func foldQuery(q string) (string, error) {
	q = strings.TrimSpace(q)
	if q == "" || utf8.RuneCountInString(q) > maxQueryRunes {
		return "", fmt.Errorf("chuỗi tìm: %w", ErrInvalidInput)
	}
	return textnorm.Fold(q), nil
}

// VariantHit là một biến thể tìm được. Sellable: nhân viên lên đơn được (mẫu Mới hay Đang bán, biến thể
// đang bán). SaleStatus: trạng thái bán của mẫu (draft, active, out_of_stock, discontinued); mẫu draft, active mà
// Sellable sai là biến thể Ngừng bán.
type VariantHit struct {
	VariantID   uuid.UUID
	ProductID   uuid.UUID
	SKU         string
	Barcode     string
	ProductCode string
	ProductName string
	Color       string
	Size        string
	Price       int64
	Sellable    bool
	SaleStatus  string
}

// SearchOpts là tùy chọn của SearchVariants. ActiveOnly bỏ mẫu Ngừng bán, Hết hàng và biến thể Ngừng bán, trừ khi chữ tìm khớp đúng SKU hay mã vạch
// (ô tìm của phiếu nhập, xuất). Limit 1–100.
type SearchOpts struct {
	ActiveOnly bool
	Limit      int
}

// SearchVariants tìm biến thể của người bán sellerID theo barcode (đúng cả chuỗi, phân biệt hoa thường), SKU, mã mẫu (tiền tố, không phân biệt hoa
// thường), tên không dấu (các từ theo thứ tự) qua catalog.search_variants_v2; tối đa o.Limit dòng, barcode khớp
// trước. Không khớp gì thì hiểu từ đầu là mã mẫu đủ, các từ sau là màu, size ("EA26.103 vang m"). Chạy trong
// tenancy.WithTenant. Lỗi: ErrInvalidInput.
func SearchVariants(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, q string, o SearchOpts) ([]VariantHit, error) {
	if o.Limit < 1 || o.Limit > MaxSearchLimit {
		return nil, fmt.Errorf("giới hạn %d: %w", o.Limit, ErrInvalidInput)
	}
	folded, err := foldQuery(q)
	if err != nil {
		return nil, err
	}
	hits, err := searchVariants(ctx, tx, sellerID, folded, strings.TrimSpace(q), o)
	if err != nil || len(hits) > 0 {
		return hits, err
	}
	words := strings.FieldsFunc(folded, func(r rune) bool { return r == ' ' || r == ',' })
	if len(words) < 2 {
		return hits, nil
	}
	code := words[0]
	hits, err = searchVariants(ctx, tx, sellerID, code, code, SearchOpts{ActiveOnly: o.ActiveOnly, Limit: MaxSearchLimit})
	if err != nil {
		return nil, err
	}
	return pickColorSize(hits, code, words[1:], o.Limit), nil
}

func searchVariants(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, folded, raw string, o SearchOpts) ([]VariantHit, error) {
	rows, err := tx.Query(ctx, `SELECT variant_id, product_id, sku, barcode, product_code, product_name, color, size,
	price, sellable, product_status FROM catalog.search_variants_v2($1, $2, $3, $4, $5)`,
		sellerID, folded, raw, o.Limit, o.ActiveOnly)
	if err != nil {
		return nil, fmt.Errorf("tìm biến thể: %w", err)
	}
	hits, err := pgx.CollectRows(rows, pgx.RowToStructByPos[VariantHit])
	if err != nil {
		return nil, fmt.Errorf("tìm biến thể: %w", err)
	}
	return hits, nil
}

// pickColorSize giữ biến thể của mẫu có mã đúng bằng code mà mọi từ trong words (đã bỏ dấu, chữ thường; bỏ qua "mau",
// "size") khớp một từ của màu hoặc size; tối đa limit dòng. Có dòng khớp cả từ thì chỉ trả các dòng đó, không thì khớp
// đoạn đầu từ (đang gõ dở).
func pickColorSize(hits []VariantHit, code string, words []string, limit int) []VariantHit {
	pick := func(match func(have, want string) bool) []VariantHit {
		var out []VariantHit
		for _, h := range hits {
			if !strings.EqualFold(h.ProductCode, code) || len(out) == limit {
				continue
			}
			have := strings.FieldsFunc(textnorm.Fold(h.Color+" "+h.Size), func(r rune) bool {
				return !unicode.IsLetter(r) && !unicode.IsDigit(r)
			})
			if !slices.ContainsFunc(words, func(w string) bool {
				return w != "mau" && w != "size" && !slices.ContainsFunc(have, func(x string) bool { return match(x, w) })
			}) {
				out = append(out, h)
			}
		}
		return out
	}
	if exact := pick(func(have, want string) bool { return have == want }); len(exact) > 0 {
		return exact
	}
	return pick(strings.HasPrefix)
}
