package httpapi

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/customer"
)

// ListCustomers (GET /api/v1/customers, customer.read; Task M2-10): q rỗng → trang khách gốc mới nhất (con trỏ); q
// khác rỗng → tìm theo mã, SĐT đủ, đuôi SĐT, tên (tối đa limit nhóm, mặc định 50 của hợp đồng, không trang sau). tagId: chỉ nhóm có
// nhãn đó. Không ghi q vào log.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCustomers(ctx context.Context, params gen.ListCustomersParams) (gen.ListCustomersRes, error) {
	var tag *uuid.UUID
	if params.TagId.Set {
		tag = &params.TagId.Value
	}
	limit := int(params.Limit.Or(0)) // ogen điền mặc định của hợp đồng (50); 0 → mặc định của customer
	var hits []customer.SearchHit
	var next *customer.ListCursor
	segment, err := customerSegment(params)
	if err != nil {
		return nil, err
	}
	err = h.catalogRead(ctx, func(tx pgx.Tx) error {
		var err error
		if params.Q.Value != "" {
			if tag != nil {
				hits, err = customer.SearchTagged(ctx, tx, params.Q.Value, *tag, limit)
			} else {
				hits, err = customer.Search(ctx, tx, params.Q.Value, limit)
			}
			return err //nolint:wrapcheck // lỗi của customer đã bọc
		}
		hits, next, err = h.listRootCustomers(ctx, tx, params, tag, segment, limit)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("tìm khách: %w", err)
	}
	out := &gen.CustomerPage{Items: customerItems(hits, h.now())}
	if next != nil {
		out.NextCursor = gen.NewOptString(next.String())
	}
	return out, nil
}

// customerSegment là nhóm dựng sẵn của listCustomers (Task 576); nhóm, cách xếp (Task 647) không đi cùng q (tìm theo
// chuỗi không lọc nhóm, không xếp lại: kết quả xếp theo độ khớp) → customer.ErrInvalidInput (400).
func customerSegment(params gen.ListCustomersParams) (string, error) {
	segment := string(params.Segment.Or(""))
	if segment != "" && params.Q.Value != "" {
		return "", fmt.Errorf("tìm khách theo nhóm và chuỗi tìm cùng lúc: %w", customer.ErrInvalidInput)
	}
	if params.Sort.Set && params.Q.Value != "" {
		return "", fmt.Errorf("tìm khách theo chuỗi tìm và cách xếp cùng lúc: %w", customer.ErrInvalidInput)
	}
	return segment, nil
}

// listRootCustomers là nhánh không có q của ListCustomers: trang khách gốc, lọc nhãn hoặc nhóm (ngưỡng đọc từ cài đặt).
func (h *handler) listRootCustomers(ctx context.Context, tx pgx.Tx, params gen.ListCustomersParams, tag *uuid.UUID, segment string, limit int) ([]customer.SearchHit, *customer.ListCursor, error) {
	f := customer.ListFilter{TagID: tag, Segment: segment, Now: h.now(), Sort: customer.SortKey(params.Sort.Or("")), Limit: limit}
	if params.Cursor.Set {
		c, err := customer.ParseListCursor(params.Cursor.Value)
		if err != nil {
			return nil, nil, fmt.Errorf("đọc tham số cursor: %w", err)
		}
		f.After = &c
	}
	if segment != "" {
		var err error
		if f.Thresholds, _, err = customer.LoadSegmentSettings(ctx, tx); err != nil {
			return nil, nil, err //nolint:wrapcheck // lỗi của customer đã bọc
		}
	}
	return customer.List(ctx, tx, f) //nolint:wrapcheck // lỗi của customer đã bọc
}

func customerItems(hits []customer.SearchHit, now time.Time) []gen.CustomerListItem {
	items := make([]gen.CustomerListItem, 0, len(hits))
	for _, hit := range hits {
		item := gen.CustomerListItem{
			ID: hit.RootID, Code: hit.Code, FullName: string(hit.FullName), Phones: make([]string, 0, len(hit.Phones)),
			Stats: statsOut(hit.Stats, now),
		}
		for _, p := range hit.Phones {
			item.Phones = append(item.Phones, string(p))
		}
		if hit.MatchedBy != "" {
			item.MatchedBy = gen.NewOptCustomerListItemMatchedBy(gen.CustomerListItemMatchedBy(hit.MatchedBy))
		}
		items = append(items, item)
	}
	return items
}
