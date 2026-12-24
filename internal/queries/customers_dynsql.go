package queries

import (
	"cmp"
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Cách xếp của Customers; rỗng là SortCustomerCreated. Trừ SortCustomerSearch (id tăng khi trùng khóa), mọi cách xếp
// giảm dần cả khóa và id. Khách chưa mua có khóa -1 nên ở cuối.
const (
	SortCustomerCreated      = "created"
	SortCustomerLastOrder    = "last_order"
	SortCustomerTotalSpent   = "total_spent"
	SortCustomerOrderCount   = "order_count"
	SortCustomerLastPurchase = "last_purchase"
	SortCustomerSearch       = "search"
)

// Giới hạn của Customers (khớp tham số limit của listCustomers).
const (
	defaultCustomerListLimit = 50
	maxCustomerListLimit     = 100
	// customerExecMode: câu dựng lúc chạy không dùng prepared statement có tên, để PostgreSQL lập kế hoạch theo đúng giá
	// trị mỗi lần. Kế hoạch chung (từ lần chạy thứ 6) không băm được mảng của "c.id = ANY($n)": mỗi khách so với hàng chục
	// nghìn mã.
	customerExecMode = pgx.QueryExecModeCacheDescribe
	// customerRootsLookup: kết quả tìm tới cỡ này thì đọc từng gốc theo khóa chính; lớn hơn thì lọc trên cả bảng (tên phổ
	// biến khớp hàng chục nghìn khách: đọc từng mã chậm hơn quét một lần).
	customerRootsLookup = 1000
)

// Ngưỡng của ba tab dựng sẵn, đúng như Nhanh (docs/plan/khach-hang.md việc 1).
const (
	tabMinPurchases = 4
	tabMaxCycleDays = 60
	tabMinIdleDays  = 60
)

// CustomerFilter là bộ lọc của Customers. Mọi bộ lọc là "và"; chỉ khách gốc chưa xóa.
//
// Roots: phần tìm đã giải sẵn (customer.ResolveSearch; gói này không nhập module): nil là không tìm, khác nil (kể cả
// rỗng) thì chỉ các gốc đó. Code: mã khách của bất kỳ hồ sơ nào trong nhóm. TagID: nhãn ở bất kỳ hồ sơ nào trong nhóm.
// Purchases…: số lần mua = delivered_count. Cycle…: chu kỳ mua (ngày, số thực) như customer.Stats.CycleDays.
// Idle…: số ngày trọn chưa mua tính tới Now, như customer.Stats.IdleDays. After: trang sau, phải do đúng Sort sinh ra.
type CustomerFilter struct {
	Roots                                                            []uuid.UUID
	Code                                                             string
	TagID                                                            *uuid.UUID
	PurchasesFrom, PurchasesTo, CycleFrom, CycleTo, IdleFrom, IdleTo *int
	Now                                                              time.Time
	Sort                                                             string
	After                                                            *CustomerCursor
	Limit                                                            int
}

// CustomerCursor là vị trí sau dòng cuối của một trang. Sort rỗng: cách xếp mới tạo trước (khóa là CreatedAt); cách
// khác mang Sort và Key.
type CustomerCursor struct {
	Sort      string
	Key       int64
	CreatedAt time.Time
	ID        uuid.UUID
}

// CustomerRow là một dòng của trang: chỉ mã gốc; bên gọi đọc nội dung bằng customer.ListHits.
type CustomerRow struct{ ID uuid.UUID }

// CustomerTabCounts là số khách của ba tab; một khách được đếm ở nhiều tab.
type CustomerTabCounts struct{ BuyMany, BuyOften, BuyLapsed int }

// customerBase: điều kiện của mọi danh sách và số đếm khách.
const customerBase = "c.id = c.root_id AND c.deleted_at IS NULL"

// Customers trả một trang khách gốc theo f, con trỏ trang sau (nil khi hết) và tổng số khách khớp f. Lỗi: ErrInvalidInput
// (khoảng "từ" lớn hơn "đến", cách xếp lạ, con trỏ của cách xếp khác). Chạy trong tenancy.WithTenant.
func Customers(ctx context.Context, tx pgx.Tx, f CustomerFilter) (rows []CustomerRow, next *CustomerCursor, total int, err error) {
	sql, args, err := customerListSQL(f)
	if err != nil {
		return nil, nil, 0, err
	}
	a := &sqlArgs{}
	from, conds, err := customerFrom(f, a)
	if err != nil {
		return nil, nil, 0, err
	}
	count := "SELECT count(*) FROM " + from + " WHERE " + customerBase + conds
	if err := tx.QueryRow(ctx, count, append([]any{customerExecMode}, a.args...)...).Scan(&total); err != nil {
		return nil, nil, 0, fmt.Errorf("đếm khách: %w", err)
	}
	res, err := tx.Query(ctx, sql, append([]any{customerExecMode}, args...)...)
	if err != nil {
		return nil, nil, 0, fmt.Errorf("đọc danh sách khách: %w", err)
	}
	page, err := pgx.CollectRows(res, pgx.RowToStructByPos[CustomerCursor])
	if err != nil {
		return nil, nil, 0, fmt.Errorf("đọc danh sách khách: %w", err)
	}
	if limit := clampCustomerLimit(f.Limit); len(page) > limit {
		page = page[:limit]
		next = &page[limit-1]
	}
	rows = make([]CustomerRow, len(page))
	for i, p := range page {
		rows[i] = CustomerRow{ID: p.ID}
	}
	return rows, next, total, nil
}

// CountCustomerTabs đếm ba tab bằng cùng hàm dựng điều kiện với Customers, trong một câu.
func CountCustomerTabs(ctx context.Context, tx pgx.Tx, now time.Time) (CustomerTabCounts, error) {
	minBuy, maxCycle, minIdle := tabMinPurchases, tabMaxCycleDays, tabMinIdleDays
	a := &sqlArgs{}
	var cols []string
	for _, f := range []CustomerFilter{
		{PurchasesFrom: &minBuy},
		{PurchasesFrom: &minBuy, CycleTo: &maxCycle},
		{PurchasesFrom: &minBuy, CycleTo: &maxCycle, IdleFrom: &minIdle},
	} {
		f.Now = now
		conds, err := customerConds(f, a)
		if err != nil {
			return CustomerTabCounts{}, err
		}
		cols = append(cols, "count(*) FILTER (WHERE true"+conds+")")
	}
	var c CustomerTabCounts
	sql := "SELECT " + strings.Join(cols, ", ") + " FROM customer.customers_v AS c WHERE " + customerBase
	if err := tx.QueryRow(ctx, sql, append([]any{customerExecMode}, a.args...)...).Scan(&c.BuyMany, &c.BuyOften, &c.BuyLapsed); err != nil {
		return CustomerTabCounts{}, fmt.Errorf("đếm tab khách: %w", err)
	}
	return c, nil
}

func clampCustomerLimit(n int) int {
	return min(cmp.Or(max(n, 0), defaultCustomerListLimit), maxCustomerListLimit)
}

// customerListSQL dựng câu trang: các cột theo thứ tự của CustomerCursor, lấy limit + 1 dòng.
func customerListSQL(f CustomerFilter) (string, []any, error) {
	sort, key, err := customerSortKey(f.Sort)
	if err != nil {
		return "", nil, err
	}
	a := &sqlArgs{}
	from, conds, err := customerFrom(f, a)
	if err != nil {
		return "", nil, err
	}
	// Mới tạo trước: xếp thẳng theo (created_at, id) để đi index customers_roots_created.
	order, idOrder := key, "DESC"
	if sort == "" {
		order = "c.created_at"
	}
	if sort == SortCustomerSearch {
		idOrder = "ASC"
	}
	if c := f.After; c != nil {
		if c.Sort != sort {
			return "", nil, fmt.Errorf("con trỏ của cách xếp khác: %w", ErrInvalidInput)
		}
		switch sort {
		case "":
			conds += " AND (c.created_at, c.id) < (" + a.add(c.CreatedAt) + "::timestamptz, " + a.add(c.ID) + "::uuid)"
		case SortCustomerSearch:
			k := a.add(c.Key) + "::bigint"
			conds += " AND (" + key + " < " + k + " OR " + key + " = " + k + " AND c.id > " + a.add(c.ID) + "::uuid)"
		default:
			conds += " AND (" + key + ", c.id) < (" + a.add(c.Key) + "::bigint, " + a.add(c.ID) + "::uuid)"
		}
	}
	return "SELECT " + a.add(sort) + "::text, " + key + ", c.created_at, c.id FROM " + from + " WHERE " + customerBase + conds +
		" ORDER BY " + order + " DESC, c.id " + idOrder + " LIMIT " + a.add(clampCustomerLimit(f.Limit)+1), a.args, nil
}

// customerSortKey trả tên cách xếp ghi vào con trỏ (rỗng: mới tạo trước) và biểu thức khóa xếp (bigint).
func customerSortKey(sort string) (name, expr string, err error) {
	micros := func(col string) string { return "coalesce((extract(epoch FROM " + col + ") * 1000000)::bigint, -1)" }
	switch sort {
	case "", SortCustomerCreated:
		return "", "0::bigint", nil
	case SortCustomerLastOrder, SortCustomerSearch:
		return sort, micros("c.last_order_at"), nil
	case SortCustomerLastPurchase:
		return sort, micros("c.last_purchase_at"), nil
	case SortCustomerTotalSpent:
		return sort, "c.total_spent", nil
	case SortCustomerOrderCount:
		return sort, "c.order_count::bigint", nil
	}
	return "", "", fmt.Errorf("cách xếp khách lạ: %w", ErrInvalidInput)
}

// customerFrom trả mệnh đề FROM (bí danh c là customer.customers_v) và mọi điều kiện của f, kể cả phần tìm.
func customerFrom(f CustomerFilter, a *sqlArgs) (from, conds string, err error) {
	if conds, err = customerConds(f, a); err != nil {
		return "", "", err
	}
	switch from = "customer.customers_v AS c"; {
	case f.Roots == nil:
	case len(f.Roots) <= customerRootsLookup:
		// Đọc từng gốc theo khóa chính (LATERAL … LIMIT 1, như ListSearchRoots).
		from = "(SELECT DISTINCT u.id FROM unnest(" + a.add(f.Roots) + "::uuid[]) AS u (id)) AS r CROSS JOIN LATERAL " +
			"(SELECT * FROM customer.customers_v AS v WHERE v.id = r.id LIMIT 1) AS c"
	default:
		conds += " AND c.id = ANY(" + a.add(f.Roots) + "::uuid[])"
	}
	return from, conds, nil
}

// customerConds trả điều kiện của f trên bí danh c (chuỗi bắt đầu bằng " AND ", rỗng khi không lọc), trừ phần tìm. Danh
// sách, total và số trên tab dùng chung hàm này.
func customerConds(f CustomerFilter, a *sqlArgs) (string, error) {
	for _, r := range [][2]*int{{f.PurchasesFrom, f.PurchasesTo}, {f.CycleFrom, f.CycleTo}, {f.IdleFrom, f.IdleTo}} {
		if r[0] != nil && r[1] != nil && *r[0] > *r[1] {
			return "", fmt.Errorf("khoảng lọc khách có \"từ\" lớn hơn \"đến\": %w", ErrInvalidInput)
		}
	}
	var b strings.Builder
	and := func(parts ...string) {
		b.WriteString(" AND ")
		for _, p := range parts {
			b.WriteString(p)
		}
	}
	if f.PurchasesFrom != nil {
		and("c.delivered_count >= ", a.add(*f.PurchasesFrom), "::bigint")
	}
	if f.PurchasesTo != nil {
		and("c.delivered_count <= ", a.add(*f.PurchasesTo), "::bigint")
	}
	// Chu kỳ = (cuối − đầu) / (số lần − 1); nhân chéo nên so số chính xác, không làm tròn. Mua dưới 2 lần: không lọt.
	cycle := func(op string, days int) {
		and("c.delivered_count >= 2 AND extract(epoch FROM c.last_purchase_at - c.first_purchase_at) ", op, " ",
			a.add(days), "::numeric * 86400 * (c.delivered_count - 1)")
	}
	if f.CycleFrom != nil {
		cycle(">=", *f.CycleFrom)
	}
	if f.CycleTo != nil {
		cycle("<=", *f.CycleTo)
	}
	// Số ngày trọn chưa mua n: từ N ⇔ cuối <= now − N ngày; đến N ⇔ cuối > now − (N+1) ngày. Ngày mua sau now tính là 0.
	before := func(days int) string { return a.add(f.Now.UTC().AddDate(0, 0, -days)) + "::timestamptz" }
	if f.IdleFrom != nil {
		if *f.IdleFrom <= 0 {
			and("c.last_purchase_at IS NOT NULL")
		} else {
			and("c.last_purchase_at <= ", before(*f.IdleFrom))
		}
	}
	if f.IdleTo != nil {
		and("c.last_purchase_at > ", before(*f.IdleTo+1))
	}
	if f.Code != "" {
		and("c.id IN (SELECT k.root_id FROM customer.customers_v AS k WHERE k.code = ", a.add(strings.ToUpper(f.Code)), "::text)")
	}
	if f.TagID != nil {
		and("EXISTS (SELECT 1 FROM customer.customer_tag_links_v AS l JOIN customer.customers_v AS m ON m.tenant_id = "+
			"l.tenant_id AND m.id = l.customer_id WHERE l.tag_id = ", a.add(*f.TagID), "::uuid AND m.root_id = c.id)")
	}
	return b.String(), nil
}
