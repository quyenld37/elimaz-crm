package customer

import (
	"context"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/customer/internal/store"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Cách khớp của một dòng tìm (CustomerListItem.matchedBy).
const (
	MatchedByCode      = "code"
	MatchedByPhone     = "phone"
	MatchedByPhoneTail = "phone_tail"
	MatchedByName      = "name"
)

// Giới hạn của Search và List.
const (
	DefaultSearchLimit = 20  // Search khi limit ≤ 0
	MaxListLimit       = 100 // Search, List tối đa
	minTailDigits      = 4   // đuôi số ngắn nhất
	minNameRunes       = 2   // tên (sau chuẩn hóa) ngắn nhất
	maxQueryRunes      = 100 // chuỗi tìm dài nhất (khớp maxLength của tham số q)
	searchCandidates   = 500 // số hồ sơ khớp tối đa đọc trước khi gom theo gốc
)

// codePattern: mã khách KH + chữ số, không phân biệt hoa thường.
var codePattern = regexp.MustCompile(`^(?i)KH[0-9]+$`)

// SearchHit là một nhóm khách (theo gốc) khớp chuỗi tìm, hay một dòng của danh sách: mã, tên, chỉ số của gốc, SĐT của
// cả nhóm. MatchedBy là một hằng MatchedBy* (rỗng ở List).
type SearchHit struct {
	RootID    uuid.UUID
	Code      string
	FullName  Name
	Phones    []logging.Phone
	MatchedBy string
	Stats     Stats
	// Birthday, DefaultAddress: DefaultAddress chỉ có ở ListHits.
	Birthday       *Birthday
	DefaultAddress *Address
	Standing       Standing
}

// Search tìm khách trong tenant của tx theo q, gom theo gốc, tối đa limit nhóm (≤ 0: DefaultSearchLimit; tối đa
// MaxListLimit), mua gần nhất trước. Phân loại q:
//   - "KH" + chữ số (không phân biệt hoa thường): mã đúng;
//   - chỉ chữ số sau khi bỏ khoảng trắng, chấm, gạch, "+": SĐT chuẩn hóa được → khớp đúng SĐT; không thì từ 4 chữ số
//     → đuôi số; dưới 4 chữ số → ErrQueryTooShort;
//   - còn lại: tên không dấu (textnorm.Fold), mỗi từ phải có trong tên, không theo thứ tự; dưới 2 ký tự sau chuẩn
//     hóa → ErrQueryTooShort.
//
// Không ghi q vào log hay lỗi (có thể là SĐT, tên).
func Search(ctx context.Context, tx pgx.Tx, q string, limit int) ([]SearchHit, error) {
	limit = clampLimit(limit, DefaultSearchLimit)
	q = strings.TrimSpace(q)
	if utf8.RuneCountInString(q) > maxQueryRunes {
		return nil, ErrInvalidInput
	}
	roots, matched, err := matchRoots(ctx, store.New(tx), q, false)
	if err != nil {
		return nil, err
	}
	if len(roots) == 0 {
		return []SearchHit{}, nil
	}
	return readRoots(ctx, tx, roots, matched, limit)
}

// readRoots đọc dòng gốc (chưa xóa) của roots cùng SĐT, mua gần nhất trước, tối đa limit.
func readRoots(ctx context.Context, tx pgx.Tx, roots []uuid.UUID, matched string, limit int) ([]SearchHit, error) {
	rows, err := store.New(tx).ListSearchRoots(ctx, store.ListSearchRootsParams{RootIds: roots, Lim: int32(limit)}) //nolint:gosec // bên gọi đã chặn
	if err != nil {
		return nil, fmt.Errorf("đọc khách gốc của kết quả tìm: %w", err)
	}
	hits := make([]SearchHit, 0, len(rows))
	for _, r := range rows {
		h := hitOf(r.ID, r.Code, r.FullName, r.OrderCount, r.DeliveredCount, r.ReturnedCount, r.TotalSpent,
			r.LastOrderAt, matched).withPurchases(r.FirstPurchaseAt, r.LastPurchaseAt)
		h.Birthday = birthdayOf(r.Birthday)
		hits = append(hits, h)
	}
	return hits, fillGroups(ctx, tx, hits)
}

// ListSearch là phần tìm của listCustomers đã giải. Tìm theo tên: NamePatterns (mẫu LIKE, tên phải khớp đủ), câu danh
// sách tự lọc (tên phổ biến khớp hàng chục nghìn khách, không kéo mã về Go), Roots nil. Tìm theo mã, SĐT, đuôi SĐT:
// Roots là mọi gốc khớp (không cắt), khác nil kể cả khi không khớp ai.
type ListSearch struct {
	Roots        []uuid.UUID
	NamePatterns []string
	MatchedBy    string
}

// ResolveSearch phân loại q như Search nhưng không cắt số khách khớp, để bên gọi lọc, đếm, phân trang trên đủ tập. Không
// ghi q vào log hay lỗi.
func ResolveSearch(ctx context.Context, tx pgx.Tx, q string) (ListSearch, error) {
	q = strings.TrimSpace(q)
	if utf8.RuneCountInString(q) > maxQueryRunes {
		return ListSearch{}, ErrInvalidInput
	}
	if _, digits := phoneDigits(q); !digits && !codePattern.MatchString(q) {
		words, err := nameWords(q)
		if err != nil {
			return ListSearch{}, err
		}
		return ListSearch{NamePatterns: likePatterns(words), MatchedBy: MatchedByName}, nil
	}
	roots, matched, err := matchRoots(ctx, store.New(tx), q, true)
	if err != nil {
		return ListSearch{}, err
	}
	if roots == nil {
		roots = []uuid.UUID{}
	}
	return ListSearch{Roots: roots, MatchedBy: matched}, nil
}

// ListHits trả dòng danh sách của các gốc ids, đúng thứ tự ids (gốc đã xóa hay không có thì bỏ), kèm SĐT, ngày sinh,
// địa chỉ. matched: cách khớp ghi vào mọi dòng (rỗng khi không tìm).
func ListHits(ctx context.Context, tx pgx.Tx, ids []uuid.UUID, matched string) ([]SearchHit, error) {
	if len(ids) == 0 {
		return []SearchHit{}, nil
	}
	hits, err := readRoots(ctx, tx, ids, matched, len(ids))
	if err != nil {
		return nil, err
	}
	at := make(map[uuid.UUID]int, len(ids))
	for i, id := range ids {
		at[id] = i
	}
	slices.SortFunc(hits, func(a, b SearchHit) int { return at[a.RootID] - at[b.RootID] })
	return hits, fillAddresses(ctx, tx, hits, ids)
}

// fillAddresses gắn DefaultAddress cho hits từ địa chỉ của mọi hồ sơ trong các nhóm gốc roots.
func fillAddresses(ctx context.Context, tx pgx.Tx, hits []SearchHit, roots []uuid.UUID) error {
	q := store.New(tx)
	members, err := q.ListRootMembers(ctx, roots)
	if err != nil {
		return fmt.Errorf("đọc hồ sơ của các nhóm khách: %w", err)
	}
	ids, rootOf := make([]uuid.UUID, len(members)), make(map[uuid.UUID]uuid.UUID, len(members))
	for i, m := range members {
		ids[i], rootOf[m.ID] = m.ID, m.RootID
	}
	rows, err := q.ListGroupAddresses(ctx, ids)
	if err != nil {
		return fmt.Errorf("đọc địa chỉ của danh sách khách: %w", err)
	}
	groups := map[uuid.UUID][]Address{}
	for _, r := range rows {
		groups[rootOf[r.CustomerID]] = append(groups[rootOf[r.CustomerID]], addressOf(r))
	}
	for i := range hits {
		hits[i].DefaultAddress = pickAddress(hits[i].RootID, groups[hits[i].RootID])
	}
	return nil
}

// pickAddress chọn địa chỉ của một nhóm từ rows (thứ tự của ListGroupAddresses: cùng hạng thì cũ trước): mặc định của gốc, rồi mặc định của hồ sơ con, rồi địa chỉ
// thêm gần nhất. nil khi không có.
func pickAddress(root uuid.UUID, rows []Address) *Address {
	var best *Address
	rank := 0
	for i := range rows {
		r := 1
		if rows[i].IsDefault {
			r = 2
			if rows[i].CustomerID == root {
				r = 3
			}
		}
		if r >= rank {
			best, rank = &rows[i], r
		}
	}
	return best
}

// matchRoots phân loại q và trả các gốc khớp (không trùng) cùng cách khớp. all = false: tối đa searchCandidates; all chỉ
// đổi cách tìm đuôi số.
func matchRoots(ctx context.Context, s *store.Queries, q string, all bool) ([]uuid.UUID, string, error) {
	if codePattern.MatchString(q) {
		roots, err := s.SearchCode(ctx, strings.ToUpper(q))
		if err != nil {
			return nil, "", fmt.Errorf("tìm khách theo mã: %w", err)
		}
		return dedupe(roots), MatchedByCode, nil
	}
	if digits, ok := phoneDigits(q); ok {
		if p, err := NormalizePhone(q); err == nil {
			roots, err := s.SearchPhoneExact(ctx, string(p))
			if err != nil {
				return nil, "", fmt.Errorf("tìm khách theo SĐT: %w", err)
			}
			return dedupe(roots), MatchedByPhone, nil
		}
		if len(digits) < minTailDigits {
			return nil, "", ErrQueryTooShort
		}
		roots, err := searchTail(ctx, s, digits, all)
		return roots, MatchedByPhoneTail, err
	}
	words, err := nameWords(q)
	if err != nil {
		return nil, "", err
	}
	roots, err := searchName(ctx, s, words)
	return roots, MatchedByName, err
}

// nameWords đổi q thành các từ tìm theo tên; quá ngắn → ErrQueryTooShort.
func nameWords(q string) ([]string, error) {
	folded := NormalizeName(q)
	if utf8.RuneCountInString(folded) < minNameRunes {
		return nil, ErrQueryTooShort
	}
	return strings.Fields(folded), nil
}

// searchTail trả các gốc có SĐT đuôi digits.
func searchTail(ctx context.Context, s *store.Queries, digits string, all bool) ([]uuid.UUID, error) {
	lo := ReverseDigits(logging.Phone(digits))
	hi := lo[:len(lo)-1] + string(lo[len(lo)-1]+1)
	var roots []uuid.UUID
	var err error
	if all {
		roots, err = s.SearchPhoneTailAll(ctx, store.SearchPhoneTailAllParams{Lo: lo, Hi: hi})
	} else {
		roots, err = s.SearchPhoneTail(ctx, store.SearchPhoneTailParams{Lo: lo, Hi: hi, Lim: searchCandidates})
	}
	if err != nil {
		return nil, fmt.Errorf("tìm khách theo đuôi số: %w", err)
	}
	return roots, nil
}

// searchName trả tối đa searchCandidates gốc có tên chứa mọi từ words (đã qua NormalizeName).
func searchName(ctx context.Context, s *store.Queries, words []string) ([]uuid.UUID, error) {
	rows, err := s.SearchByName(ctx, store.SearchByNameParams{Words: words, Lim: searchCandidates})
	if err != nil {
		return nil, fmt.Errorf("tìm khách theo tên: %w", err)
	}
	roots := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		roots = append(roots, r.RootID)
	}
	return dedupe(roots), nil
}

// likePatterns đổi mỗi từ thành mẫu "%từ%" (thoát \ % _ để không thành ký tự đại diện), như customer.search_by_name.
func likePatterns(words []string) []string {
	escape := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	out := make([]string, len(words))
	for i, w := range words {
		out[i] = "%" + escape.Replace(w) + "%"
	}
	return out
}

// phoneDigits bỏ khoảng trắng, chấm, gạch, "+" khỏi q; ok khi phần còn lại khác rỗng và chỉ có chữ số.
func phoneDigits(q string) (string, bool) {
	s := strings.Map(func(r rune) rune {
		switch r {
		case ' ', '\t', '.', '-', '+':
			return -1
		}
		return r
	}, q)
	return s, s != "" && !strings.ContainsFunc(s, notDigit)
}

// ProbesPhone báo q là một phần của SĐT mà không phải đúng 4 số cuối. Người không được xem SĐT mà tìm được bằng phần như vậy
// thì thêm từng chữ số là dò ra cả số.
func ProbesPhone(q string) bool {
	q = strings.TrimSpace(q)
	digits, ok := phoneDigits(q)
	if !ok || len(digits) == minTailDigits {
		return false
	}
	_, err := NormalizePhone(q)
	return err != nil
}

func dedupe(ids []uuid.UUID) []uuid.UUID {
	seen := make(map[uuid.UUID]bool, len(ids))
	out := ids[:0]
	for _, id := range ids {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

func clampLimit(limit, def int) int {
	if limit <= 0 {
		return def
	}
	return min(limit, MaxListLimit)
}

func hitOf(id uuid.UUID, code, name string, orders, delivered, returned int32, spent int64, last pgtype.Timestamptz,
	matched string,
) SearchHit {
	h := SearchHit{
		RootID: id, Code: code, FullName: Name(name), Phones: []logging.Phone{}, MatchedBy: matched,
		Stats: Stats{OrderCount: int(orders), DeliveredCount: int(delivered), ReturnedCount: int(returned), TotalSpent: spent},
	}
	if last.Valid {
		t := last.Time
		h.Stats.LastOrderAt = &t
	}
	if done := h.Stats.DeliveredCount + h.Stats.ReturnedCount; done > 0 {
		h.Stats.ReturnRateBP = h.Stats.ReturnedCount * 10000 / done
	}
	return h
}

// withPurchases gắn hai ngày mua vào kết quả tìm.
func (h SearchHit) withPurchases(first, last pgtype.Timestamptz) SearchHit {
	h.Stats = h.Stats.withPurchases(first, last)
	return h
}

// fillGroups đọc SĐT của mọi hồ sơ và hạng của các nhóm trong hits, mỗi thứ một câu.
func fillGroups(ctx context.Context, tx pgx.Tx, hits []SearchHit) error {
	if len(hits) == 0 {
		return nil
	}
	roots := make([]uuid.UUID, len(hits))
	at := make(map[uuid.UUID]int, len(hits))
	for i, h := range hits {
		roots[i], at[h.RootID] = h.RootID, i
	}
	rows, err := store.New(tx).ListGroupPhones(ctx, roots)
	if err != nil {
		return fmt.Errorf("đọc SĐT của nhóm khách: %w", err)
	}
	for _, r := range rows {
		i := at[r.RootID]
		hits[i].Phones = append(hits[i].Phones, logging.Phone(r.Value))
	}
	levels, err := standings(ctx, tx, roots)
	if err != nil {
		return err
	}
	for i := range hits {
		hits[i].Standing = levels[hits[i].RootID]
	}
	return nil
}

// ListCursor là vị trí sau dòng cuối của một trang danh sách khách gốc: cách xếp mặc định (created_at giảm, rồi id
// giảm) chỉ mang CreatedAt và ID; các cách xếp khác (Task 647) mang thêm Sort (cách xếp đã sinh ra con trỏ) và Key (khóa
// xếp của dòng cuối). Con trỏ chỉ dùng lại được với đúng cách xếp đã sinh ra nó.
type ListCursor struct {
	CreatedAt time.Time
	ID        uuid.UUID
	Sort      SortKey // rỗng: cách xếp mặc định
	Key       int64
}

// Cách xếp chỉ listCustomers dùng (queries.Customers), không phải cách xếp của List; khai ở đây vì chung khuôn con trỏ.
const (
	// SortLastPurchase: ngày mua cuối mới nhất trước, khách chưa mua cuối cùng.
	SortLastPurchase SortKey = "last_purchase"
	// SortSearch: thứ tự của kết quả tìm (mua gần nhất trước, rồi id tăng).
	SortSearch SortKey = "search"
)

// cursorLen: 8 byte micro giây Unix (big-endian) + 16 byte id; con trỏ của cách xếp khác thêm 1 byte mã cách xếp và 8
// byte khóa (big-endian).
const (
	cursorLen      = 8 + 16
	keyedCursorLen = cursorLen + 1 + 8
)

// sortCodes là mã một byte của từng cách xếp khác mặc định trong con trỏ; đổi số làm hỏng con trỏ đang cầm trên màn.
var sortCodes = [...]SortKey{1: SortLastOrder, 2: SortTotalSpent, 3: SortOrderCount, 4: SortLastPurchase, 5: SortSearch} //nolint:gochecknoglobals // bảng hằng

// String mã hóa con trỏ thành chuỗi mờ cho API (base64url của 24 byte: micro giây Unix, id; cách xếp khác: 33 byte, thêm
// mã cách xếp và khóa).
func (c ListCursor) String() string {
	b := binary.BigEndian.AppendUint64(make([]byte, 0, keyedCursorLen), uint64(c.CreatedAt.UnixMicro()))
	b = append(b, c.ID[:]...)
	if c.Sort != "" {
		code := slices.Index(sortCodes[:], c.Sort)
		b = append(b, byte(max(code, 0)))                   //nolint:gosec // chỉ vài mã
		b = binary.BigEndian.AppendUint64(b, uint64(c.Key)) //nolint:gosec // bit giữ nguyên, ParseListCursor đọc lại
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// ParseListCursor đọc chuỗi do ListCursor.String tạo. Hỏng → ErrInvalidInput.
func ParseListCursor(s string) (ListCursor, error) {
	raw, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil || (len(raw) != cursorLen && len(raw) != keyedCursorLen) {
		return ListCursor{}, fmt.Errorf("đọc con trỏ: %w", ErrInvalidInput)
	}
	c := ListCursor{CreatedAt: time.UnixMicro(int64(binary.BigEndian.Uint64(raw[:8]))).UTC()} //nolint:gosec // bit do String ghi
	// Con trỏ bịa: thời điểm PostgreSQL không nhận sẽ thành lỗi 500 ở câu đọc.
	if y := c.CreatedAt.Year(); y < 1 || y > 9999 {
		return ListCursor{}, fmt.Errorf("đọc con trỏ: %w", ErrInvalidInput)
	}
	copy(c.ID[:], raw[8:cursorLen])
	if len(raw) == keyedCursorLen {
		code := int(raw[cursorLen])
		if code < 1 || code >= len(sortCodes) {
			return ListCursor{}, fmt.Errorf("đọc con trỏ: %w", ErrInvalidInput)
		}
		c.Sort, c.Key = sortCodes[code], int64(binary.BigEndian.Uint64(raw[cursorLen+1:])) //nolint:gosec // bit do String ghi
	}
	return c, nil
}

// params trả hai tham số keyset (created_at, id) của câu SQL; c nil (trang đầu) → hai giá trị NULL.
func (c *ListCursor) params() (pgtype.Timestamptz, pgtype.UUID) {
	if c == nil {
		return pgtype.Timestamptz{}, pgtype.UUID{}
	}
	return pgtype.Timestamptz{Time: c.CreatedAt, Valid: true}, pgtype.UUID{Bytes: c.ID, Valid: true}
}

// pageOf cắt rows (đọc limit + 1 dòng) còn limit dòng và trả con trỏ sau dòng cuối khi còn trang sau (nil khi hết).
func pageOf[T any](rows []T, limit int, key func(T) ListCursor) ([]T, *ListCursor) {
	if len(rows) <= limit {
		return rows, nil
	}
	next := key(rows[limit-1])
	return rows[:limit], &next
}

// ListFilter là bộ lọc của List. TagID: chỉ nhóm có nhãn đó ở bất kỳ hồ sơ nào. Segment: một trong Segment… (rỗng:
// không lọc) với ngưỡng Thresholds (zero: DefaultSegmentThresholds) tại mốc Now (Task 576, 573). After: trang sau.
// Sort: cách xếp (SortKey; rỗng là mặc định SortCreated); After phải do đúng cách xếp đó sinh ra (con trỏ của cách
// khác → ErrInvalidInput). Limit ≤ 0: 50; tối đa MaxListLimit.
type ListFilter struct {
	TagID      *uuid.UUID
	Segment    string
	Thresholds SegmentThresholds
	Now        time.Time
	Sort       SortKey
	After      *ListCursor
	Limit      int
}

// SortKey là cách xếp của danh sách khách gốc (Task 647): mỗi giá trị giảm dần, rồi id giảm dần.
type SortKey string

// Các cách xếp của List.
const (
	// SortCreated: mới tạo trước (mặc định, dùng index customers_roots_created).
	SortCreated SortKey = "created"
	// SortLastOrder: mua gần nhất trước, khách chưa mua cuối cùng.
	SortLastOrder SortKey = "last_order"
	// SortTotalSpent: đã chi nhiều nhất trước.
	SortTotalSpent SortKey = "total_spent"
	// SortOrderCount: nhiều đơn nhất trước.
	SortOrderCount SortKey = "order_count"
)

// defaultListLimit khớp mặc định của tham số limit trong openapi.yaml.
const defaultListLimit = 50

// List trả một trang khách gốc của tenant của tx theo f.Sort (mặc định mới tạo trước) và con trỏ trang sau (nil khi
// hết).
func List(ctx context.Context, tx pgx.Tx, f ListFilter) ([]SearchHit, *ListCursor, error) {
	limit := clampLimit(f.Limit, defaultListLimit)
	p := store.ListRootsParams{TagID: db.NullUUID(f.TagID), Lim: int32(limit + 1)} //nolint:gosec // đã chặn ở clampLimit
	th := f.Thresholds
	if th == (SegmentThresholds{}) {
		th = DefaultSegmentThresholds()
	}
	if err := segmentParams(&p, f.Segment, f.Now, th); err != nil {
		return nil, nil, err
	}
	var (
		hits []SearchHit
		next *ListCursor
		err  error
	)
	switch f.Sort {
	case "", SortCreated:
		hits, next, err = listByCreated(ctx, tx, p, f.After, limit)
	case SortLastOrder, SortTotalSpent, SortOrderCount:
		hits, next, err = listSorted(ctx, tx, p, f, limit)
	default:
		return nil, nil, fmt.Errorf("cách xếp khách %q: %w", f.Sort, ErrInvalidInput)
	}
	if err != nil {
		return nil, nil, err
	}
	return hits, next, fillGroups(ctx, tx, hits)
}

// hitsOf đổi các dòng đọc được của một trang danh sách thành SearchHit bằng hit.
func hitsOf[T any](rows []T, hit func(T) SearchHit) []SearchHit {
	out := make([]SearchHit, 0, len(rows))
	for _, r := range rows {
		out = append(out, hit(r))
	}
	return out
}

// listByCreated là cách xếp mặc định: trang theo (created_at, id).
func listByCreated(ctx context.Context, tx pgx.Tx, p store.ListRootsParams, after *ListCursor, limit int) ([]SearchHit, *ListCursor, error) {
	if after != nil && after.Sort != "" {
		return nil, nil, fmt.Errorf("con trỏ của cách xếp khác: %w", ErrInvalidInput)
	}
	p.AfterCreated, p.AfterID = after.params()
	rows, err := store.New(tx).ListRoots(ctx, p)
	if err != nil {
		return nil, nil, fmt.Errorf("đọc danh sách khách: %w", err)
	}
	rows, next := pageOf(rows, limit, func(r store.ListRootsRow) ListCursor {
		return ListCursor{CreatedAt: r.CreatedAt, ID: r.ID}
	})
	return hitsOf(rows, rootHit), next, nil
}

// rootHit đổi một dòng danh sách khách gốc thành SearchHit.
func rootHit(r store.ListRootsRow) SearchHit {
	return hitOf(r.ID, r.Code, r.FullName, r.OrderCount, r.DeliveredCount, r.ReturnedCount, r.TotalSpent, r.LastOrderAt, "").
		withPurchases(r.FirstPurchaseAt, r.LastPurchaseAt)
}

// listSorted là các cách xếp khác mặc định: trang theo (khóa xếp, id); khóa xếp do chính câu SQL tính và trả về nên
// con trỏ luôn khớp biểu thức xếp.
func listSorted(ctx context.Context, tx pgx.Tx, base store.ListRootsParams, f ListFilter, limit int) ([]SearchHit, *ListCursor, error) {
	if f.After != nil && f.After.Sort != f.Sort {
		return nil, nil, fmt.Errorf("con trỏ của cách xếp khác: %w", ErrInvalidInput)
	}
	p := store.ListRootsSortedParams{
		Sort: string(f.Sort), TagID: base.TagID, Segment: base.Segment, LapsedBefore: base.LapsedBefore,
		BigSpendMin: base.BigSpendMin, FrequentMin: base.FrequentMin, Lim: base.Lim,
	}
	if f.After != nil {
		p.AfterKey, p.AfterID = pgtype.Int8{Int64: f.After.Key, Valid: true}, pgtype.UUID{Bytes: f.After.ID, Valid: true}
	}
	rows, err := store.New(tx).ListRootsSorted(ctx, p)
	if err != nil {
		return nil, nil, fmt.Errorf("đọc danh sách khách đã xếp: %w", err)
	}
	rows, next := pageOf(rows, limit, func(r store.ListRootsSortedRow) ListCursor {
		return ListCursor{CreatedAt: r.CreatedAt, ID: r.ID, Sort: f.Sort, Key: r.SortKey}
	})
	return hitsOf(rows, func(r store.ListRootsSortedRow) SearchHit {
		return rootHit(store.ListRootsRow{
			ID: r.ID, Code: r.Code, FullName: r.FullName, OrderCount: r.OrderCount, DeliveredCount: r.DeliveredCount,
			ReturnedCount: r.ReturnedCount, TotalSpent: r.TotalSpent, LastOrderAt: r.LastOrderAt, CreatedAt: r.CreatedAt,
			FirstPurchaseAt: r.FirstPurchaseAt, LastPurchaseAt: r.LastPurchaseAt,
		})
	}), next, nil
}
