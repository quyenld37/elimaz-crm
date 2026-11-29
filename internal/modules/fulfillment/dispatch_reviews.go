package fulfillment

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/lists"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
)

// Danh sách "Cần duyệt trước khi gửi" (đề xuất tự gửi 29/11/2026 mục 1, 3; Task 583 = Task D). Mỗi đơn đang bị bộ chấm
// luật (Task 581) chặn có MỘT dòng fulfillment.dispatch_reviews: quyết định đầy đủ, version đơn và cài đặt lúc chấm.
// Việc nền của Task 582 gọi RecordDispatchDecision sau mỗi lần chấm; danh sách chỉ đọc. Một dòng "còn mở" khi đơn còn
// new/confirmed và chưa có vận đơn hiện hành (nối ord.orders_v), nên gửi hãng, hủy đơn hay gửi tay đều làm đơn rời
// danh sách mà không phải ghi hai nơi.

// Nhóm luật chặn dùng để lọc danh sách (theo chữ cái đầu của mã luật: K, D, A, H).
const (
	ReviewGroupCustomer = "customer"
	ReviewGroupOrder    = "order"
	ReviewGroupAddress  = "address"
	ReviewGroupStock    = "stock"
)

// ReviewGroups là các nhóm lọc hợp lệ theo thứ tự hiện.
func ReviewGroups() []string {
	return []string{ReviewGroupCustomer, ReviewGroupOrder, ReviewGroupAddress, ReviewGroupStock}
}

// reviewGroupOf trả nhóm lọc của mã luật ("" nếu mã lạ).
func reviewGroupOf(code string) string {
	switch {
	case strings.HasPrefix(code, "K"):
		return ReviewGroupCustomer
	case strings.HasPrefix(code, "D"):
		return ReviewGroupOrder
	case strings.HasPrefix(code, "A"):
		return ReviewGroupAddress
	case strings.HasPrefix(code, "H"):
		return ReviewGroupStock
	}
	return ""
}

// reviewGroupsOf trả các nhóm của mọi luật CHẶN và thiếu dữ liệu trong d, không trùng, theo thứ tự ReviewGroups.
// Cảnh báo không tính nhóm.
func reviewGroupsOf(d DispatchDecision) []string {
	seen := map[string]bool{}
	for _, r := range d.Results {
		if r.Status == RuleStatusBlock || r.Status == RuleStatusMissing {
			seen[reviewGroupOf(r.Code)] = true
		}
	}
	out := []string{}
	for _, g := range ReviewGroups() {
		if seen[g] {
			out = append(out, g)
		}
	}
	return out
}

// RecordDispatchDecision cập nhật danh sách "Cần duyệt" theo quyết định d của đơn thuộc người bán sellerID: Cần duyệt →
// ghi (hay thay) dòng của đơn; vào lô hay loại → xóa dòng; stale (chỉ kiểm lại) → không đổi. Chấm cũ hơn dòng đang
// có (version đơn nhỏ hơn) không đè, không xóa. Trong tx tenant của bên gọi; không gọi ra ngoài. carrierKey, warehouseID
// lấy từ dữ kiện đã chấm (DispatchFacts).
func RecordDispatchDecision(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, f DispatchFacts, d DispatchDecision) error {
	q := store.New(tx)
	var warehouse pgtype.UUID
	if f.WarehouseID != uuid.Nil {
		warehouse = pgtype.UUID{Bytes: f.WarehouseID, Valid: true}
	}
	switch d.Outcome {
	case OutcomeReview:
		raw, err := json.Marshal(d)
		if err != nil {
			return fmt.Errorf("mã hóa quyết định tự gửi: %w", err)
		}
		if err := q.UpsertDispatchReview(ctx, store.UpsertDispatchReviewParams{
			OrderID: d.OrderID, SellerID: sellerID, WarehouseID: warehouse, CarrierKey: f.CarrierKey,
			OrderVersion: d.OrderVersion, SettingsVersion: d.SettingsVersion, Groups: reviewGroupsOf(d), Decision: raw,
			DecidedAt: time.Now().UTC(),
		}); err != nil {
			return fmt.Errorf("ghi đơn cần duyệt: %w", err)
		}
	case OutcomeDispatch, OutcomeExcluded:
		if err := q.DeleteDispatchReview(ctx, store.DeleteDispatchReviewParams{
			OrderID: d.OrderID, OrderVersion: d.OrderVersion, SettingsVersion: d.SettingsVersion,
		}); err != nil {
			return fmt.Errorf("xóa đơn khỏi danh sách cần duyệt: %w", err)
		}
	}
	return nil
}

// DispatchReviewFilter là bộ lọc và phạm vi của danh sách "Cần duyệt".
type DispatchReviewFilter struct {
	// SellerID: chỉ đơn của người bán này, cả số đếm (ADR-29; bắt buộc).
	SellerID uuid.UUID
	// AllWarehouses: thấy mọi kho; không thì chỉ WarehouseIDs. Đơn chưa có kho chỉ hiện khi AllWarehouses.
	AllWarehouses bool
	WarehouseIDs  []uuid.UUID
	Group         string // một trong ReviewGroups; rỗng: mọi nhóm
	StaleOnly     bool   // chỉ đơn đã đổi sau khi chấm
	CodePrefix    string // mã đơn bắt đầu bằng (không phân biệt hoa thường)
	Cursor        string
	Limit         int
}

// DispatchReason là một dòng lý do cho nhân viên: mã luật, mức (block, warn, missing), câu lý do, giá trị đo.
type DispatchReason struct {
	Code   string
	Status string
	Reason string
	Value  string
}

// DispatchReview là một đơn đang cần duyệt. Changed: đơn đã đổi (version) kể từ lần chấm → quyết định có thể cũ.
type DispatchReview struct {
	OrderID         uuid.UUID
	OrderCode       string
	OrderVersion    int64 // version hiện tại của đơn
	Channel         string
	CODAmount       int64
	WarehouseID     uuid.UUID // uuid.Nil: chưa rõ kho
	CarrierKey      string
	Groups          []string
	Reasons         []DispatchReason // CHẶN và thiếu dữ liệu trước, rồi CẢNH BÁO, theo thứ tự danh mục
	SettingsVersion int64
	DecidedAt       time.Time
	Changed         bool
}

// DispatchReviewCounts là số đơn đang mở theo nhóm, cùng phạm vi với danh sách (không theo bộ lọc nhóm).
type DispatchReviewCounts struct {
	Total, Customer, Order, Address, Stock, Changed int
}

// DispatchReviewPage là một trang danh sách kèm số đếm và con trỏ trang sau ("" nếu hết).
type DispatchReviewPage struct {
	Items  []DispatchReview
	Counts DispatchReviewCounts
	Next   string
}

// ListDispatchReviews trả một trang đơn "Cần duyệt" còn mở, cũ nhất trước, kèm số đếm. Nhóm lọc lạ hay con trỏ hỏng →
// ErrInvalidPage.
func ListDispatchReviews(ctx context.Context, tx pgx.Tx, f DispatchReviewFilter) (DispatchReviewPage, error) {
	if f.Group != "" && !slices.Contains(ReviewGroups(), f.Group) {
		return DispatchReviewPage{}, fmt.Errorf("nhóm luật %q: %w", f.Group, ErrInvalidPage)
	}
	after, err := parseListCursor(f.Cursor)
	if err != nil {
		return DispatchReviewPage{}, err
	}
	limit := pageLimit(f.Limit)
	p := store.ListDispatchReviewsParams{
		SellerID: f.SellerID, AllWarehouses: f.AllWarehouses, WarehouseIds: f.WarehouseIDs, StaleOnly: f.StaleOnly,
		Lim: int32(limit + 1), //nolint:gosec // limit ≤ listMax
	}
	if p.WarehouseIds == nil {
		p.WarehouseIds = []uuid.UUID{}
	}
	if f.Group != "" {
		p.GroupName = pgtype.Text{String: f.Group, Valid: true}
	}
	if f.CodePrefix != "" {
		p.CodeQuery = pgtype.Text{String: likeEscape(f.CodePrefix), Valid: true}
	}
	p.AfterAt, p.AfterID = cursorAfter(after)
	q := store.New(tx)
	rows, err := q.ListDispatchReviews(ctx, p)
	if err != nil {
		return DispatchReviewPage{}, fmt.Errorf("đọc đơn cần duyệt: %w", err)
	}
	page := DispatchReviewPage{Items: make([]DispatchReview, 0, len(rows))}
	if len(rows) > limit {
		rows = rows[:limit]
		last := rows[limit-1]
		page.Next = lists.Cursor{At: last.DecidedAt.UTC(), ID: last.OrderID}.String()
	}
	for _, r := range rows {
		it, err := reviewOf(r)
		if err != nil {
			return DispatchReviewPage{}, err
		}
		page.Items = append(page.Items, it)
	}
	c, err := q.CountDispatchReviews(ctx, store.CountDispatchReviewsParams{
		SellerID: f.SellerID, AllWarehouses: f.AllWarehouses, WarehouseIds: p.WarehouseIds,
	})
	if err != nil {
		return DispatchReviewPage{}, fmt.Errorf("đếm đơn cần duyệt: %w", err)
	}
	page.Counts = DispatchReviewCounts{
		Total: int(c.Total), Customer: int(c.Customer), Order: int(c.Ord), Address: int(c.Address),
		Stock: int(c.Stock), Changed: int(c.Stale),
	}
	return page, nil
}

// likeEscape bỏ tác dụng của % _ \ trong chuỗi người dùng gõ khi dùng làm vế tiền tố của ILIKE.
func likeEscape(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}

func reviewOf(r store.ListDispatchReviewsRow) (DispatchReview, error) {
	var d DispatchDecision
	if err := json.Unmarshal(r.Decision, &d); err != nil {
		return DispatchReview{}, fmt.Errorf("giải quyết định tự gửi của đơn %s: %w", r.OrderID, err)
	}
	it := DispatchReview{
		OrderID: r.OrderID, OrderCode: r.OrderCode, OrderVersion: r.OrderVersionNow, Channel: r.Channel, CODAmount: r.CodAmount, CarrierKey: r.CarrierKey,
		Groups: r.Groups, Reasons: reasonsOf(d), SettingsVersion: r.SettingsVersion, DecidedAt: r.DecidedAt.UTC(),
		Changed: r.OrderVersionNow != r.OrderVersion,
	}
	if r.WarehouseID.Valid {
		it.WarehouseID = r.WarehouseID.Bytes
	}
	return it, nil
}

// reasonsOf: lý do CHẶN và thiếu dữ liệu trước, rồi CẢNH BÁO (mỗi nhóm theo thứ tự danh mục).
func reasonsOf(d DispatchDecision) []DispatchReason {
	out := []DispatchReason{}
	for _, group := range [][]string{{RuleStatusBlock, RuleStatusMissing}, {RuleStatusWarn}} {
		for _, r := range d.Results {
			if slices.Contains(group, r.Status) {
				out = append(out, DispatchReason{Code: r.Code, Status: r.Status, Reason: r.Reason, Value: r.Value})
			}
		}
	}
	return out
}
