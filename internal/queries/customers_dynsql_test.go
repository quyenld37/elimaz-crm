package queries_test

import (
	"errors"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/testkit"
)

const oneDay = 24 * time.Hour

func tabNow() time.Time { return time.Date(2027, time.March, 1, 0, 0, 0, 0, time.UTC) }

// khach là một khách thử: số lần mua, chu kỳ và số ngày chưa mua đặt thẳng vào cột (như KH-1 ghi).
type khach struct {
	name        string
	delivered   int
	first, last time.Time // zero: NULL
	id          uuid.UUID
	code        string
}

// bought dựng khách mua n lần, lần cuối cách tabNow idle, hai lần liên tiếp cách nhau cycle.
func bought(name string, n int, cycle, idle time.Duration) khach {
	last := tabNow().Add(-idle)
	return khach{name: name, delivered: n, first: last.Add(-time.Duration(max(n-1, 0)) * cycle), last: last}
}

type tabEnv struct {
	t      *testing.T
	s      *testkit.Staff
	tenant uuid.UUID
}

func newTabEnv(t *testing.T) *tabEnv {
	t.Helper()
	s := testkit.OpenStaff(t)
	return &tabEnv{t: t, s: s, tenant: s.Tenant(t, "A")}
}

func nullTime(at time.Time) any {
	if at.IsZero() {
		return nil
	}
	return at
}

// add chèn khách; mọi khách cùng created_at (thử phân trang khi trùng khóa xếp).
func (e *tabEnv) add(list ...*khach) {
	e.t.Helper()
	e.s.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		for _, k := range list {
			if err := tx.QueryRow(e.t.Context(), `INSERT INTO customer.customers (tenant_id, full_name, name_search,
					order_count, delivered_count, first_purchase_at, last_purchase_at, last_order_at, created_at)
				VALUES (current_setting('app.tenant_id')::uuid, $1, $2, $3, $3, $4, $5, $5, $6) RETURNING id, code`,
				k.name, customer.NormalizeName(k.name), k.delivered, nullTime(k.first), nullTime(k.last), tabNow()).
				Scan(&k.id, &k.code); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
}

func (e *tabEnv) exec(sql string, args ...any) {
	e.t.Helper()
	e.s.ExecSQL(e.t, e.tenant, sql, args...)
}

func (e *tabEnv) phone(k *khach, value string) {
	e.t.Helper()
	e.exec(`INSERT INTO customer.customer_identities (tenant_id, customer_id, kind, value, value_reversed, source)
		VALUES (current_setting('app.tenant_id')::uuid, $1, 'phone', $2::text, reverse(substr($2::text, 2)), 'staff')`,
		k.id, value)
}

func (e *tabEnv) in(fn func(tx pgx.Tx) error) {
	e.t.Helper()
	if err := tenancy.WithTenant(e.t.Context(), e.s.App, e.tenant, fn, db.TxAPI); err != nil {
		e.t.Fatal(err)
	}
}

// all đi hết mọi trang của f (mỗi trang limit dòng), kiểm total không đổi, trả mã khách theo thứ tự.
func (e *tabEnv) all(f queries.CustomerFilter, limit int) (ids []uuid.UUID, total int) {
	e.t.Helper()
	f.Now, f.Limit = tabNow(), limit
	total = -1
	for {
		var rows []queries.CustomerRow
		var next *queries.CustomerCursor
		var n int
		e.in(func(tx pgx.Tx) (err error) {
			rows, next, n, err = queries.Customers(e.t.Context(), tx, f)
			return err //nolint:wrapcheck // test
		})
		if total >= 0 && n != total {
			e.t.Fatalf("total đổi giữa hai trang: %d, %d", total, n)
		}
		total = n
		for _, r := range rows {
			ids = append(ids, r.ID)
		}
		if next == nil {
			return ids, total
		}
		f.After = next
	}
}

// search là bộ lọc "tìm q, xếp như kết quả tìm".
func (e *tabEnv) search(q string) queries.CustomerFilter {
	e.t.Helper()
	var s customer.ListSearch
	e.in(func(tx pgx.Tx) (err error) {
		s, err = customer.ResolveSearch(e.t.Context(), tx, q)
		return err //nolint:wrapcheck // test
	})
	return queries.CustomerFilter{Roots: s.Roots, NamePatterns: s.NamePatterns, Sort: queries.SortCustomerSearch}
}

// searchFrom là search thêm "mua từ n lần".
func (e *tabEnv) searchFrom(q string, n int) queries.CustomerFilter {
	e.t.Helper()
	f := e.search(q)
	f.PurchasesFrom = &n
	return f
}

func ptr(n int) *int { return &n }

// Ba tab của Nhanh (plan PR KH-2).
func tabFilters() map[string]queries.CustomerFilter {
	return map[string]queries.CustomerFilter{
		"buyMany":   {PurchasesFrom: ptr(4)},
		"buyOften":  {PurchasesFrom: ptr(4), CycleTo: ptr(60)},
		"buyLapsed": {PurchasesFrom: ptr(4), CycleTo: ptr(60), IdleFrom: ptr(60)},
	}
}

// Số trên mỗi tab bằng total và bằng số dòng đi hết trang; khách đã xóa, hồ sơ con không tính.
func TestCustomerTabs_CountMatchesList(t *testing.T) {
	t.Parallel()
	e := newTabEnv(t)
	var list []*khach
	for i := range 90 {
		k := bought("Khách "+strconv.Itoa(i), i%7, time.Duration(20+i%3*30)*oneDay, time.Duration(30+i%4*20)*oneDay)
		if i%7 == 0 {
			k.first, k.last = time.Time{}, time.Time{}
		}
		list = append(list, &k)
	}
	e.add(list...)
	e.exec("UPDATE customer.customers SET deleted_at = now() WHERE id = $1", list[4].id)
	e.exec("UPDATE customer.customers SET root_id = $1 WHERE id = $2", list[6].id, list[5].id)

	var counts queries.CustomerTabCounts
	e.in(func(tx pgx.Tx) (err error) {
		counts, err = queries.CountCustomerTabs(t.Context(), tx, tabNow(), nil)
		return err //nolint:wrapcheck // test
	})
	want := map[string]int{"buyMany": counts.BuyMany, "buyOften": counts.BuyOften, "buyLapsed": counts.BuyLapsed}
	for name, f := range tabFilters() {
		ids, total := e.all(f, 7)
		if want[name] == 0 || total != want[name] || len(ids) != want[name] {
			t.Errorf("%s: đếm %d, total %d, dòng %d", name, want[name], total, len(ids))
		}
		if slices.Contains(ids, list[4].id) || slices.Contains(ids, list[5].id) {
			t.Errorf("%s: có khách đã xóa hay hồ sơ con", name)
		}
	}
}

// Biên của ba bộ lọc số; SQL cho cùng kết quả với Stats.CycleDays, Stats.IdleDays.
func TestCustomers_Boundaries(t *testing.T) {
	t.Parallel()
	e := newTabEnv(t)
	const us = time.Microsecond
	cases := map[string]*khach{}
	for name, k := range map[string]khach{
		"3 lần":            bought("a", 3, 20*oneDay, 10*oneDay),
		"4 lần":            bought("b", 4, 20*oneDay, 10*oneDay),
		"chu kỳ 60":        bought("c", 6, 60*oneDay, 10*oneDay),
		"chu kỳ 60,2":      bought("d", 6, 60*oneDay+oneDay/5, 10*oneDay),
		"chu kỳ hơn 60":    bought("e", 4, 60*oneDay+us, 10*oneDay),
		"chu kỳ kém 61":    bought("f", 4, 61*oneDay-us, 10*oneDay),
		"chưa mua gần 60":  bought("g", 4, 20*oneDay, 60*oneDay-us),
		"chưa mua đúng 59": bought("h", 4, 20*oneDay, 59*oneDay),
		"chưa mua đúng 60": bought("i", 4, 20*oneDay, 60*oneDay),
		"ba tab":           bought("j", 5, 20*oneDay, 90*oneDay),
		"một lần":          bought("k", 1, 0, 100*oneDay),
		"mua hôm nay":      bought("l", 2, oneDay, 0),
		"giờ đi trước":     bought("m", 2, oneDay, -time.Hour),
		"chưa mua":         {name: "n"},
		"chưa tính lại":    {name: "o", delivered: 5},
	} {
		cases[name] = &k
		e.add(&k)
	}
	filters := tabFilters()
	for name, f := range map[string]queries.CustomerFilter{
		"mua đến 3": {PurchasesTo: ptr(3)}, "chu kỳ đến 60": {CycleTo: ptr(60)}, "chu kỳ từ 60": {CycleFrom: ptr(60)},
		"chu kỳ từ 61": {CycleFrom: ptr(61)}, "chưa mua từ 0": {IdleFrom: ptr(0)}, "chưa mua từ 60": {IdleFrom: ptr(60)},
		"chưa mua đến 59": {IdleTo: ptr(59)}, "chưa mua đến 0": {IdleTo: ptr(0)},
	} {
		filters[name] = f
	}
	for fname, f := range filters {
		got, _ := e.all(f, 100)
		for cname, k := range cases {
			if want := matchInGo(k, f); slices.Contains(got, k.id) != want {
				t.Errorf("lọc %q, khách %q: SQL %v, Go %v", fname, cname, !want, want)
			}
		}
	}
	// Ca ghi trong plan.
	for name, want := range map[string][]string{
		"3 lần": nil, "4 lần": {"buyMany", "buyOften"}, "chu kỳ 60": {"buyMany", "buyOften"}, "chu kỳ 60,2": {"buyMany"},
		"chưa mua đúng 59": {"buyMany", "buyOften"}, "chưa mua đúng 60": {"buyMany", "buyOften", "buyLapsed"},
		"ba tab": {"buyMany", "buyOften", "buyLapsed"},
	} {
		for tab, f := range tabFilters() {
			got, _ := e.all(f, 100)
			if slices.Contains(got, cases[name].id) != slices.Contains(want, tab) {
				t.Errorf("khách %q ở tab %s: muốn %v", name, tab, slices.Contains(want, tab))
			}
		}
	}
}

// matchInGo là cùng bộ lọc tính bằng customer.Stats.
func matchInGo(k *khach, f queries.CustomerFilter) bool {
	s := customer.Stats{DeliveredCount: k.delivered}
	if !k.first.IsZero() {
		s.FirstPurchaseAt = &k.first
	}
	if !k.last.IsZero() {
		s.LastPurchaseAt = &k.last
	}
	cycle, idle := s.CycleDays(), s.IdleDays(tabNow())
	return (f.PurchasesFrom == nil || k.delivered >= *f.PurchasesFrom) &&
		(f.PurchasesTo == nil || k.delivered <= *f.PurchasesTo) &&
		(f.CycleFrom == nil || cycle != nil && *cycle >= float64(*f.CycleFrom)) &&
		(f.CycleTo == nil || cycle != nil && *cycle <= float64(*f.CycleTo)) &&
		(f.IdleFrom == nil || idle != nil && *idle >= *f.IdleFrom) &&
		(f.IdleTo == nil || idle != nil && *idle <= *f.IdleTo)
}

// Gõ đuôi SĐT, tên không dấu ngay trong tab; hạ số 4 thành 2 thì thêm khách; hơn 500 khách trùng tên không làm mất
// khách của tab.
func TestCustomers_QueryInsideTab(t *testing.T) {
	t.Parallel()
	e := newTabEnv(t)
	in, out := bought("Nguyễn Văn An", 5, 20*oneDay, 10*oneDay), bought("Nguyễn Thị Bình", 2, 20*oneDay, 10*oneDay)
	old := bought("Trần Cũ", 5, 20*oneDay, 300*oneDay)
	e.add(&in, &out, &old)
	e.phone(&in, "+84912345678")
	e.phone(&out, "+84987695678")
	e.exec(`INSERT INTO customer.customers (tenant_id, full_name, name_search, order_count, delivered_count, last_order_at)
		SELECT current_setting('app.tenant_id')::uuid, 'Trần ' || g, 'tran ' || g, 1, 1, $1::timestamptz
		FROM generate_series(1, 600) AS g`, tabNow())

	for _, q := range []string{"95678", "5678", "nguyen"} {
		got, total := e.all(e.searchFrom(q, 4), 10)
		want := []uuid.UUID{in.id}
		if q == "95678" {
			want = nil
		}
		if !slices.Equal(got, want) || total != len(want) {
			t.Errorf("%s trong tab: %v (total %d), muốn %v", q, got, total, want)
		}
		if got, _ := e.all(e.searchFrom(q, 2), 10); !slices.Contains(got, out.id) {
			t.Errorf("%s hạ còn 2 lần mua: thiếu khách, %v", q, got)
		}
	}
	got, total := e.all(e.searchFrom("tran", 4), 10)
	if !slices.Equal(got, []uuid.UUID{old.id}) || total != 1 {
		t.Errorf("tên phổ biến trong tab: %v total %d", got, total)
	}
	if _, total := e.all(e.search("tran"), 100); total != 601 {
		t.Errorf("tên phổ biến: total %d, muốn 601", total)
	}
	// Không khớp ai: rỗng, không phải "không lọc".
	for _, q := range []string{"khongco", "00000"} {
		if got, total := e.all(e.search(q), 10); len(got) != 0 || total != 0 {
			t.Errorf("tìm %s không ra: %v %d", q, got, total)
		}
	}
}

// Tên khớp ở hồ sơ con ra gốc; khách đã xóa không hiện; trang cuối, trang rỗng vẫn đúng total.
func TestCustomers_SearchName(t *testing.T) {
	t.Parallel()
	e := newTabEnv(t)
	root, child := khach{name: "Lê Hoa"}, khach{name: "Đặng Thị Gộp"}
	a, b, gone := khach{name: "Mai Một"}, khach{name: "Mai Hai"}, khach{name: "Mai Đã Xóa"}
	e.add(&root, &child, &a, &b, &gone)
	e.exec("UPDATE customer.customers SET root_id = $1 WHERE id = $2", root.id, child.id)
	e.exec("UPDATE customer.customers SET deleted_at = now() WHERE id = $1", gone.id)

	if got, total := e.all(e.search("dang gop"), 10); !slices.Equal(got, []uuid.UUID{root.id}) || total != 1 {
		t.Errorf("tên ở hồ sơ con: %v %d", got, total)
	}
	// Khớp ở hồ sơ con vẫn phải qua bộ lọc khác: gốc chưa mua lần nào.
	if got, total := e.all(e.searchFrom("dang gop", 4), 10); len(got) != 0 || total != 0 {
		t.Errorf("tên ở hồ sơ con, gốc không qua bộ lọc: %v %d", got, total)
	}
	f := e.search("mai")
	got, total := e.all(f, 1)
	if total != 2 || len(got) != 2 || !slices.Contains(got, a.id) || !slices.Contains(got, b.id) {
		t.Errorf("đi từng trang: %v %d", got, total)
	}
	// Con trỏ đứng sau mọi khách khớp: trang rỗng, total giữ nguyên.
	f.Now, f.After = tabNow(), &queries.CustomerCursor{Sort: queries.SortCustomerSearch, Key: -2}
	e.in(func(tx pgx.Tx) error {
		rows, next, total, err := queries.Customers(t.Context(), tx, f)
		if len(rows) != 0 || next != nil || total != 2 {
			t.Errorf("trang rỗng: %v %v total %d", rows, next, total)
		}
		return err //nolint:wrapcheck // test
	})
}

// % và _ gõ vào ô tìm là ký tự thường.
func TestCustomers_SearchNoWildcard(t *testing.T) {
	t.Parallel()
	e := newTabEnv(t)
	percent, plain := khach{name: "Lan 100%"}, khach{name: "Lan 1000"}
	under, other := khach{name: "an_xa"}, khach{name: "anyxa"}
	e.add(&percent, &plain, &under, &other)
	for q, want := range map[string]uuid.UUID{"100%": percent.id, "n_x": under.id} {
		if got, total := e.all(e.search(q), 10); !slices.Equal(got, []uuid.UUID{want}) || total != 1 {
			t.Errorf("%s: %v %d", q, got, total)
		}
	}
}

// Mã khách và nhãn khớp ở bất kỳ hồ sơ nào trong nhóm.
func TestCustomers_CodeAndTag(t *testing.T) {
	t.Parallel()
	e := newTabEnv(t)
	root, child, other := khach{name: "a"}, khach{name: "b"}, khach{name: "c"}
	e.add(&root, &child, &other)
	e.exec("UPDATE customer.customers SET root_id = $1 WHERE id = $2", root.id, child.id)
	var tag uuid.UUID
	e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `INSERT INTO customer.customer_tags (tenant_id, name, color)
			VALUES (current_setting('app.tenant_id')::uuid, 'VIP', 'red') RETURNING id`).Scan(&tag)
	})
	e.exec(`INSERT INTO customer.customer_tag_links (tenant_id, customer_id, tag_id, source)
		VALUES (current_setting('app.tenant_id')::uuid, $1, $2, 'staff')`, child.id, tag)
	for name, f := range map[string]queries.CustomerFilter{
		"mã gốc": {Code: root.code}, "mã hồ sơ con": {Code: child.code}, "nhãn": {TagID: &tag},
	} {
		if got, total := e.all(f, 10); !slices.Equal(got, []uuid.UUID{root.id}) || total != 1 {
			t.Errorf("%s: %v %d", name, got, total)
		}
	}
	if got, _ := e.all(queries.CustomerFilter{Code: "KH9999999"}, 10); len(got) != 0 {
		t.Errorf("mã không có: %v", got)
	}
}

func TestCustomers_FromGreaterThanTo(t *testing.T) {
	t.Parallel()
	e := newTabEnv(t)
	for name, f := range map[string]queries.CustomerFilter{
		"số lần mua": {PurchasesFrom: ptr(5), PurchasesTo: ptr(4)}, "chu kỳ": {CycleFrom: ptr(61), CycleTo: ptr(60)},
		"chưa mua": {IdleFrom: ptr(1), IdleTo: ptr(0)}, "cách xếp lạ": {Sort: "x"},
		"con trỏ của cách xếp khác": {Sort: queries.SortCustomerSearch, After: &queries.CustomerCursor{}},
	} {
		e.in(func(tx pgx.Tx) error {
			f.Now = tabNow()
			if _, _, _, err := queries.Customers(t.Context(), tx, f); !errors.Is(err, queries.ErrInvalidInput) {
				t.Errorf("%s: muốn ErrInvalidInput, nhận %v", name, err)
			}
			return nil
		})
	}
}

// 120 khách trùng khóa xếp (cùng ngày; một nửa chưa mua): mọi cách xếp không lặp, không mất; khách chưa mua ở cuối.
func TestCustomers_Paging(t *testing.T) {
	t.Parallel()
	e := newTabEnv(t)
	list := make([]*khach, 120)
	for i := range list {
		k := khach{name: "p"}
		if i%2 == 0 {
			k = bought("p", 2, oneDay, oneDay)
		}
		list[i] = &k
	}
	e.add(list...)
	for _, sort := range []string{
		"", queries.SortCustomerCreated, queries.SortCustomerLastOrder, queries.SortCustomerTotalSpent,
		queries.SortCustomerOrderCount, queries.SortCustomerLastPurchase, queries.SortCustomerSearch,
	} {
		ids, total := e.all(queries.CustomerFilter{Sort: sort}, 50)
		seen := map[uuid.UUID]bool{}
		for _, id := range ids {
			seen[id] = true
		}
		if total != 120 || len(ids) != 120 || len(seen) != 120 {
			t.Errorf("sort %q: total %d, dòng %d, khác nhau %d", sort, total, len(ids), len(seen))
		}
		if sort == queries.SortCustomerLastPurchase || sort == queries.SortCustomerSearch {
			for i, id := range ids {
				never := slices.ContainsFunc(list, func(k *khach) bool { return k.id == id && k.delivered == 0 })
				if never != (i >= 60) {
					t.Errorf("sort %q: dòng %d sai chỗ (chưa mua: %v)", sort, i, never)
					break
				}
			}
		}
	}
}

// testCustomerPlans là phần khách của TestPlansHaveNoSeqScan, trên 50.000 khách. Số đếm và cách xếp không có index
// (last_purchase…) đọc cả bảng là kế hoạch đúng nên không ở đây.
func testCustomerPlans(t *testing.T) {
	t.Helper()
	e := newTabEnv(t)
	e.exec(`INSERT INTO customer.customers (tenant_id, full_name, name_search, order_count, delivered_count,
			first_purchase_at, last_purchase_at, created_at)
		SELECT current_setting('app.tenant_id')::uuid, 'khach ' || g, 'khach ' || g, g % 10, g % 10,
			$1::timestamptz - interval '300 days', $1::timestamptz - (g % 200) * interval '1 day',
			$1::timestamptz - g * interval '1 second'
		FROM generate_series(1, 50000) AS g`, tabNow())
	e.exec("ANALYZE customer.customers")
	var id uuid.UUID
	var code string
	e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT id, code FROM customer.customers WHERE name_search = 'khach 7'").Scan(&id, &code)
	})
	// Tìm theo tên quét cả bảng là kế hoạch đúng (LIKE dưới RLS) nên không ở đây.
	cases := map[string]queries.CustomerFilter{
		"trang đầu":   {},
		"kết quả tìm": {Roots: []uuid.UUID{id}, Sort: queries.SortCustomerSearch},
		"lọc theo mã": {Code: code},
	}
	for name, f := range tabFilters() {
		cases["tab "+name] = f
	}
	for name, f := range cases {
		f.Now, f.Limit = tabNow(), 50
		sql, args, err := queries.CustomerListSQL(f)
		if err != nil {
			t.Fatal(err)
		}
		// SeqScanTables thay ExplainAsApp: câu tìm có unnest (Function Scan), ExplainAsApp đòi auto_explain cho nút đó.
		scanned, _, err := testkit.SeqScanTables(t.Context(), e.s.App, e.tenant, []string{"customers"}, sql, args...)
		if err != nil {
			t.Fatal(err)
		}
		if len(scanned) != 0 {
			t.Errorf("khách: %s: kế hoạch quét tuần tự %v", name, scanned)
		}
	}
}
