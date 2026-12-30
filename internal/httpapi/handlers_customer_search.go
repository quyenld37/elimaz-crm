package httpapi

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/queries"
)

// ListCustomers (GET /api/v1/customers, customer.read; Task M2-10; plan KH-2): trang khách gốc theo bộ lọc, kèm total
// và con trỏ. q: mã, SĐT đủ, đuôi SĐT, tên (matchedBy), lọc và phân trang trên mọi khách khớp. segment (bên gọi cũ):
// nhóm dựng sẵn, không total, không đi cùng q hay bộ lọc số. Không ghi q vào log.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCustomers(ctx context.Context, params gen.ListCustomersParams) (gen.ListCustomersRes, error) {
	segment, err := customerSegment(params)
	if err != nil {
		return nil, err
	}
	var out *gen.CustomerPage
	err = h.catalogRead(ctx, func(tx pgx.Tx) error {
		var err error
		if segment != "" {
			out, err = h.listSegmentCustomers(ctx, tx, params, segment)
		} else {
			out, err = h.listFilteredCustomers(ctx, tx, params)
		}
		if err != nil {
			return err
		}
		return addListPoints(ctx, tx, out.Items)
	})
	if err != nil {
		return nil, fmt.Errorf("tìm khách: %w", err)
	}
	return out, nil
}

// customerSegment kiểm các tham số đi cùng nhau (sai → customer.ErrInvalidInput, 400) và trả segment: segment không đi
// cùng q, bộ lọc số hay sort last_purchase; q chỉ nhận sort last_purchase (Task 576, 647; plan KH-2).
func customerSegment(params gen.ListCustomersParams) (string, error) {
	segment := string(params.Segment.Or(""))
	lastPurchase := params.Sort.Value == gen.ListCustomersSortLastPurchase
	filtered := params.PurchasesFrom.Set || params.PurchasesTo.Set || params.CycleFrom.Set || params.CycleTo.Set ||
		params.IdleFrom.Set || params.IdleTo.Set || params.Code.Value != "" || params.LevelId.Set
	if segment != "" && (params.Q.Value != "" || filtered || lastPurchase) {
		return "", fmt.Errorf("tìm khách theo nhóm cùng chuỗi tìm hay bộ lọc mới: %w", customer.ErrInvalidInput)
	}
	if params.Sort.Set && !lastPurchase && params.Q.Value != "" {
		return "", fmt.Errorf("tìm khách theo chuỗi tìm và cách xếp cùng lúc: %w", customer.ErrInvalidInput)
	}
	return segment, nil
}

// listSegmentCustomers là trang khách của một nhóm dựng sẵn (ngưỡng đọc từ cài đặt): bên gọi cũ, không có ngày sinh,
// địa chỉ, total.
func (h *handler) listSegmentCustomers(ctx context.Context, tx pgx.Tx, params gen.ListCustomersParams, segment string) (*gen.CustomerPage, error) {
	f := customer.ListFilter{
		Segment: segment, Now: h.now(), Sort: customer.SortKey(params.Sort.Or("")), Limit: int(params.Limit.Or(0)),
	}
	if params.TagId.Set {
		f.TagID = &params.TagId.Value
	}
	var err error
	if f.After, err = customerCursor(params.Cursor); err != nil {
		return nil, err
	}
	if f.Thresholds, _, err = customer.LoadSegmentSettings(ctx, tx); err != nil {
		return nil, err //nolint:wrapcheck // lỗi của customer đã bọc
	}
	hits, next, err := customer.List(ctx, tx, f)
	if err != nil {
		return nil, err //nolint:wrapcheck // lỗi của customer đã bọc
	}
	out := &gen.CustomerPage{Items: customerItems(hits, h.now())}
	if next != nil {
		out.NextCursor = gen.NewOptString(next.String())
	}
	return out, nil
}

// listFilteredCustomers là trang khách theo bộ lọc của queries.Customers; có q thì mặc định xếp như kết quả tìm.
func (h *handler) listFilteredCustomers(ctx context.Context, tx pgx.Tx, params gen.ListCustomersParams) (*gen.CustomerPage, error) {
	f := queries.CustomerFilter{
		Code:          params.Code.Value,
		PurchasesFrom: optInt32(params.PurchasesFrom), PurchasesTo: optInt32(params.PurchasesTo),
		CycleFrom: optInt32(params.CycleFrom), CycleTo: optInt32(params.CycleTo),
		IdleFrom: optInt32(params.IdleFrom), IdleTo: optInt32(params.IdleTo),
		LevelID: optUUID(params.LevelId),
		Now:     h.now(), Sort: string(params.Sort.Or("")), Limit: int(params.Limit.Or(0)),
	}
	if params.TagId.Set {
		f.TagID = &params.TagId.Value
	}
	after, err := customerCursor(params.Cursor)
	if err != nil {
		return nil, err
	}
	if after != nil {
		f.After = &queries.CustomerCursor{Sort: string(after.Sort), Key: after.Key, CreatedAt: after.CreatedAt, ID: after.ID}
	}
	var matched string
	if params.Q.Value != "" {
		search, err := customer.ResolveSearch(ctx, tx, params.Q.Value)
		if err != nil {
			return nil, err //nolint:wrapcheck // lỗi của customer đã bọc
		}
		f.Roots, f.NamePatterns, matched = search.Roots, search.NamePatterns, search.MatchedBy
		if f.Sort == "" {
			f.Sort = queries.SortCustomerSearch
		}
	}
	rows, next, total, err := queries.Customers(ctx, tx, f)
	if err != nil {
		return nil, err //nolint:wrapcheck // queries đã bọc
	}
	ids := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		ids[i] = r.ID
	}
	hits, err := customer.ListHits(ctx, tx, ids, matched)
	if err != nil {
		return nil, err //nolint:wrapcheck // lỗi của customer đã bọc
	}
	out := &gen.CustomerPage{Items: customerItems(hits, h.now()), Total: gen.NewOptInt32(int32n(total))}
	if next != nil {
		c := customer.ListCursor{Sort: customer.SortKey(next.Sort), Key: next.Key, CreatedAt: next.CreatedAt, ID: next.ID}
		out.NextCursor = gen.NewOptString(c.String())
	}
	return out, nil
}

// customerCursor đọc tham số cursor; không gửi → nil.
func customerCursor(c gen.OptString) (*customer.ListCursor, error) {
	if !c.Set {
		return nil, nil //nolint:nilnil // trang đầu
	}
	cur, err := customer.ParseListCursor(c.Value)
	if err != nil {
		return nil, fmt.Errorf("đọc tham số cursor: %w", err)
	}
	return &cur, nil
}

func customerItems(hits []customer.SearchHit, now time.Time) []gen.CustomerListItem {
	items := make([]gen.CustomerListItem, 0, len(hits))
	for _, hit := range hits {
		item := gen.CustomerListItem{
			ID: hit.RootID, Code: hit.Code, FullName: string(hit.FullName), Phones: make([]string, 0, len(hit.Phones)),
			Stats: statsOut(hit.Stats, now),
		}
		item.Level, item.Spent12m, item.SpentToNextLevel = standingOut(hit.Standing)
		for _, p := range hit.Phones {
			item.Phones = append(item.Phones, string(p))
		}
		if hit.MatchedBy != "" {
			item.MatchedBy = gen.NewOptCustomerListItemMatchedBy(gen.CustomerListItemMatchedBy(hit.MatchedBy))
		}
		if hit.Birthday != nil {
			item.Birthday = gen.NewOptDate(time.Time(*hit.Birthday))
		}
		if hit.DefaultAddress != nil {
			item.DefaultAddress = gen.NewOptCustomerAddress(addressOut(*hit.DefaultAddress))
		}
		items = append(items, item)
	}
	return items
}
