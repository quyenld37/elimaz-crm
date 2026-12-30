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
	// trị mỗi lần: kế hoạch chung (từ lần chạy thứ 6) không ước được mẫu tên khớp bao nhiêu khách.
	customerExecMode = pgx.QueryExecModeCacheDescribe
)

// Ngưỡng của ba tab dựng sẵn, đúng như Nhanh (docs/plan/khach-hang.md việc 1).
const (
	tabMinPurchases = 4
	tabMaxCycleDays = 60
	tabMinIdleDays  = 60
)

// CustomerFilter là bộ lọc của Customers. Mọi bộ lọc là "và"; chỉ khách gốc chưa xóa.
//
// Phần tìm đã giải sẵn (customer.ResolveSearch; gói này không nhập module), cả hai nil là không tìm. NamePatterns: mẫu
// LIKE trên name_search, một hồ sơ trong nhóm phải khớp đủ mọi mẫu. Roots: khác nil (kể cả rỗng) thì chỉ các gốc đó.
// Code: mã khách của bất kỳ hồ sơ nào trong nhóm. TagID: nhãn ở bất kỳ hồ sơ nào trong nhóm.
// LevelID: hạng đang lưu của khách gốc.
// Purchases…: số lần mua = delivered_count. Cycle…: chu kỳ mua (ngày, số thực) như customer.Stats.CycleDays.
// Idle…: số ngày trọn chưa mua tính tới Now, như customer.Stats.IdleDays. After: trang sau, phải do đúng Sort sinh ra.
type CustomerFilter struct {
	Roots                                                            []uuid.UUID
	NamePatterns                                                     []string
	Code                                                             string
	TagID, LevelID                                                   *uuid.UUID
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

// searched báo f có phần tìm.
func (f CustomerFilter) searched() bool { return f.Roots != nil || f.NamePatterns != nil }

// Customers trả một trang khách gốc theo f, con trỏ trang sau (nil khi hết) và tổng số khách khớp f (không phụ thuộc
// After). Lỗi: ErrInvalidInput (khoảng "từ" lớn hơn "đến", cách xếp lạ, con trỏ của cách xếp khác). Chạy trong
// tenancy.WithTenant.
func Customers(ctx context.Context, tx pgx.Tx, f CustomerFilter) (rows []CustomerRow, next *CustomerCursor, total int, err error) {
	sql, args, err := customerListSQL(f)
	if err != nil {
		return nil, nil, 0, err
	}
	var page []CustomerCursor
	if f.searched() {
		page, total, err = searchCustomerPage(ctx, tx, sql, args)
	} else {
		page, total, err = customerPage(ctx, tx, f, sql, args)
	}
	if err != nil {
		return nil, nil, 0, err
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

// customerPage đếm và đọc trang khi không tìm: hai câu, để câu trang dừng sớm được theo index.
func customerPage(ctx context.Context, tx pgx.Tx, f CustomerFilter, sql string, args []any) ([]CustomerCursor, int, error) {
	a := &sqlArgs{}
	conds, err := customerConds(f, a)
	if err != nil {
		return nil, 0, err
	}
	var total int
	count := "SELECT count(*) FROM customer.customers_v AS c WHERE " + customerBase + conds
	if err := tx.QueryRow(ctx, count, append([]any{customerExecMode}, a.args...)...).Scan(&total); err != nil {
		return nil, 0, fmt.Errorf("đếm khách: %w", err)
	}
	res, err := tx.Query(ctx, sql, append([]any{customerExecMode}, args...)...)
	if err != nil {
		return nil, 0, fmt.Errorf("đọc danh sách khách: %w", err)
	}
	page, err := pgx.CollectRows(res, pgx.RowToStructByPos[CustomerCursor])
	if err != nil {
		return nil, 0, fmt.Errorf("đọc danh sách khách: %w", err)
	}
	return page, total, nil
}

// searchCustomerPage đọc trang và total khi tìm: một câu, quét tìm một lần. Trang rỗng vẫn có một dòng mang total.
func searchCustomerPage(ctx context.Context, tx pgx.Tx, sql string, args []any) (page []CustomerCursor, total int, err error) {
	res, err := tx.Query(ctx, sql, append([]any{customerExecMode}, args...)...)
	if err != nil {
		return nil, 0, fmt.Errorf("tìm trong danh sách khách: %w", err)
	}
	var sort *string
	var key *int64
	var created *time.Time
	var id *uuid.UUID
	if _, err := pgx.ForEachRow(res, []any{&total, &sort, &key, &created, &id}, func() error {
		if id != nil {
			page = append(page, CustomerCursor{Sort: *sort, Key: *key, CreatedAt: *created, ID: *id})
		}
		return nil
	}); err != nil {
		return nil, 0, fmt.Errorf("tìm trong danh sách khách: %w", err)
	}
	return page, total, nil
}

// CountCustomerTabs đếm ba tab bằng cùng hàm dựng điều kiện với Customers, trong một câu; level khác nil thì chỉ khách đang ở
// hạng đó.
func CountCustomerTabs(ctx context.Context, tx pgx.Tx, now time.Time, level *uuid.UUID) (CustomerTabCounts, error) {
	minBuy, maxCycle, minIdle := tabMinPurchases, tabMaxCycleDays, tabMinIdleDays
	a := &sqlArgs{}
	var cols []string
	for _, f := range []CustomerFilter{
		{PurchasesFrom: &minBuy},
		{PurchasesFrom: &minBuy, CycleTo: &maxCycle},
		{PurchasesFrom: &minBuy, CycleTo: &maxCycle, IdleFrom: &minIdle},
	} {
		f.Now, f.LevelID = now, level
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

// customerListSQL dựng câu trang: các cột theo thứ tự của CustomerCursor, lấy limit + 1 dòng. Khi tìm, câu có thêm cột
// total ở đầu: CTE MATERIALIZED chỉ giữ cột để xếp và đếm, total đếm trên cả CTE (không phụ thuộc con trỏ), trang nối
// LEFT JOIN nên trang rỗng vẫn trả total.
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
	searched := f.searched()
	sortKey := key
	if searched {
		sortKey = "c.k"
	}
	// Mới tạo trước: xếp thẳng theo (created_at, id) để đi index customers_roots_created.
	order, idOrder := sortKey, "DESC"
	if sort == "" {
		order = "c.created_at"
	}
	if sort == SortCustomerSearch {
		idOrder = "ASC"
	}
	after, err := customerAfter(f.After, sort, sortKey, a)
	if err != nil {
		return "", nil, err
	}
	columns := a.add(sort) + "::text AS sort, " + sortKey + " AS k, c.created_at, c.id"
	tail := after + " ORDER BY " + order + " DESC, c.id " + idOrder + " LIMIT " + a.add(clampCustomerLimit(f.Limit)+1)
	if !searched {
		return "SELECT " + columns + " FROM " + from + " WHERE " + customerBase + conds + tail, a.args, nil
	}
	outer := "p.k"
	if sort == "" {
		outer = "p.created_at"
	}
	// Một chuỗi để tests/arch (sqlusage) nhận ra bảng tạm m; chỗ trống là chữ của mã, giá trị đi qua tham số.
	return fmt.Sprintf(`WITH m AS MATERIALIZED (SELECT c.id, c.created_at, %s AS k FROM %s WHERE %s)
SELECT t.total, p.sort, p.k, p.created_at, p.id FROM (SELECT count(*) AS total FROM m) AS t
LEFT JOIN LATERAL (SELECT %s FROM m AS c WHERE true%s) AS p ON true ORDER BY %s DESC, p.id %s`,
		key, from, customerBase+conds, columns, tail, outer, idOrder), a.args, nil
}

// customerAfter trả điều kiện của trang sau con trỏ c (rỗng khi c nil); key là biểu thức khóa xếp.
func customerAfter(c *CustomerCursor, sort, key string, a *sqlArgs) (string, error) {
	switch {
	case c == nil:
		return "", nil
	case c.Sort != sort:
		return "", fmt.Errorf("con trỏ của cách xếp khác: %w", ErrInvalidInput)
	case sort == "":
		return " AND (c.created_at, c.id) < (" + a.add(c.CreatedAt) + "::timestamptz, " + a.add(c.ID) + "::uuid)", nil
	case sort == SortCustomerSearch:
		k := a.add(c.Key) + "::bigint"
		return " AND (" + key + " < " + k + " OR " + key + " = " + k + " AND c.id > " + a.add(c.ID) + "::uuid)", nil
	}
	return " AND (" + key + ", c.id) < (" + a.add(c.Key) + "::bigint, " + a.add(c.ID) + "::uuid)", nil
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
	from = "customer.customers_v AS c"
	if f.Roots != nil {
		// Đọc từng gốc theo khóa chính (LATERAL … LIMIT 1, như ListSearchRoots).
		from = "(SELECT DISTINCT u.id FROM unnest(" + a.add(f.Roots) + "::uuid[]) AS u (id)) AS r CROSS JOIN LATERAL " +
			"(SELECT * FROM customer.customers_v AS v WHERE v.id = r.id LIMIT 1) AS c"
	}
	if f.NamePatterns != nil {
		// Hồ sơ nào trong nhóm khớp (gốc hay con) thì ra gốc: gốc so tên ngay ở dòng đang đọc, chỉ hồ sơ con (đã gộp, ít) mới
		// đọc riêng, nên không ghép lại cả bảng. Giới hạn đã biết: LIKE dưới RLS không đi index, câu quét mọi khách của shop;
		// khi lên cỡ hàng trăm nghìn khách thì xem lại (đo: TestCustomerListAPI_PageUnder300ms).
		names := a.add(f.NamePatterns) + "::text[]"
		conds += " AND (c.name_search LIKE ALL (" + names + ") OR c.id IN (SELECT n.root_id FROM customer.customers_v AS n " +
			"WHERE n.id <> n.root_id AND n.name_search LIKE ALL (" + names + ")))"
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
	if f.LevelID != nil {
		and("c.level_id = ", a.add(*f.LevelID), "::uuid")
	}
	return b.String(), nil
}
