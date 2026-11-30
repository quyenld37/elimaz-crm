package customer_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

// storeSQL trả câu SQL sqlc đã sinh cho truy vấn name (đúng câu ứng dụng chạy) từ mã sinh của store (mọi tệp
// internal/store/*.sql.go; Task 486 thêm feedback.sql.go).
func storeSQL(t *testing.T, name string) string {
	t.Helper()
	paths, err := filepath.Glob("internal/store/*.sql.go")
	if err != nil {
		t.Fatal(err)
	}
	re := regexp.MustCompile("(?s)const " + regexp.QuoteMeta(name) + " = `(.*?)`")
	for _, p := range paths {
		src, err := os.ReadFile(p)
		if err != nil {
			t.Fatal(err)
		}
		if m := re.FindSubmatch(src); m != nil {
			return string(m[1])
		}
	}
	t.Fatalf("không thấy câu %s trong store", name)
	return ""
}

// explainSeed: 100.000 khách và 130.000 danh tính SĐT trong tenant A (sinh bằng generate_series), 2.000 khách trong
// tenant B, ANALYZE. Chạy bằng chủ bảng trong ngữ cảnh từng tenant (SET ROLE, set_config: RLS lọc như
// testkit.Staff.Exec trước Task 423); mã tenant cố định để dựng một lần làm database mẫu.
func explainSeed(a, b uuid.UUID) testkit.Seed {
	q := []string{
		"SET ROLE crm_owner",
		fmt.Sprintf("INSERT INTO platform.tenants (id, name) VALUES ('%s', 'A'), ('%s', 'B')", a, b),
	}
	for _, c := range []struct {
		tenant uuid.UUID
		n      int
		prefix string
	}{{a, 100000, "9"}, {b, 2000, "8"}} {
		q = append(q, fmt.Sprintf("SELECT set_config('app.tenant_id', '%s', false)", c.tenant),
			`INSERT INTO customer.customers (tenant_id, full_name, name_search, last_order_at)
				SELECT current_setting('app.tenant_id')::uuid, n, n,
				       CASE WHEN g % 3 = 0 THEN now() - g * interval '1 minute' END
				FROM generate_series(1, `+strconv.Itoa(c.n)+`::int) AS g,
				     LATERAL (SELECT (ARRAY['nguyen','tran','le','pham','hoang','huynh','phan','vu','vo','dang'])[1 + g % 10] || ' ' ||
				        (ARRAY['thi','van','ngoc','minh','thu','hoang','thanh','duc'])[1 + (g / 10) % 8] || ' ' ||
				        (ARRAY['anh','hoa','lan','tuyet','mai','huong','linh','trang','phuong','nga','hung','nam'])[1 + (g / 80) % 12]
				        || ' ' || g AS n) AS x`,
			// Mỗi khách một SĐT; 30% khách có thêm SĐT thứ hai.
			`INSERT INTO customer.customer_identities (tenant_id, customer_id, kind, value, value_reversed, source)
				SELECT tenant_id, id, 'phone', v, reverse(substr(v, 2)), 'import'
				FROM (SELECT tenant_id, id, '+84`+c.prefix+`' || lpad((row_number() OVER (ORDER BY id))::text, 8, '0') AS v
				      FROM customer.customers) AS s`,
			`INSERT INTO customer.customer_identities (tenant_id, customer_id, kind, value, value_reversed, source)
				SELECT tenant_id, id, 'phone', v, reverse(substr(v, 2)), 'import'
				FROM (SELECT tenant_id, id, '+843' || lpad((row_number() OVER (ORDER BY id))::text, 8, '0') AS v, random() AS r
				      FROM customer.customers) AS s
				WHERE r < 0.3`,
			// Hai nhãn; 20% khách có nhãn thứ nhất, 5% có nhãn thứ hai.
			`INSERT INTO customer.customer_tags (tenant_id, name, color)
				VALUES (current_setting('app.tenant_id')::uuid, 'VIP', 'red'), (current_setting('app.tenant_id')::uuid, 'Sỉ', 'blue')`,
			`INSERT INTO customer.customer_tag_links (tenant_id, customer_id, tag_id, source)
				SELECT c.tenant_id, c.id, t.id, 'staff'
				FROM customer.customers AS c
				JOIN customer.customer_tags AS t ON t.tenant_id = c.tenant_id
				WHERE (t.name = 'VIP' AND abs(hashtext(c.id::text)) % 5 = 0) OR (t.name = 'Sỉ' AND abs(hashtext(c.id::text)) % 20 = 1)`,
		)
	}
	return testkit.Seed{Name: "customer-search-explain", SQL: append(q,
		"ANALYZE customer.customers, customer.customer_identities, customer.customer_tag_links")}
}

// explainFixture lấy database thử có dữ liệu của explainSeed (dựng một lần làm database mẫu), kiểm số danh tính của A;
// auto_explain bật cho crm_app để đọc kế hoạch bên trong hàm.
func explainFixture(t *testing.T) (*db.DB, uuid.UUID) {
	t.Helper()
	a, b := testkit.FixedUUID("customer-search-explain/A"), testkit.FixedUUID("customer-search-explain/B")
	adminURL, ownerURL, appURL := testkit.StartPostgresSeeded(t, explainSeed(a, b))
	var owner, app *db.DB
	for dst, url := range map[**db.DB]string{&owner: ownerURL, &app: appURL} {
		d, err := db.Open(t.Context(), url, db.PoolOptions{MaxConns: 2})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(d.Pool.Close)
		*dst = d
	}
	s := &testkit.Staff{Owner: owner}
	var ids int
	s.Exec(t, a, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT count(*) FROM customer.customer_identities").Scan(&ids)
	})
	if ids < 125000 || ids > 135000 {
		t.Fatalf("danh tính của A: %d, muốn ~130.000", ids)
	}
	// auto_explain áp cho kết nối mở sau lời gọi: ExplainAsApp mở kết nối riêng mỗi lần.
	testkit.EnableAutoExplain(t, adminURL)
	// Cửa sổ "khách mua gần nhất" của hàm tên (0607, mặc định 100.000) thu về 20.000 như trên bảng lớn gấp 5 lần, để
	// 100.000 khách thử còn kiểm được bước tìm theo index.
	setAppParam(t, adminURL, "crm.name_search_recent", "20000")
	return app, a
}

// Kế hoạch các câu tìm và danh sách bằng crm_app trong ngữ cảnh tenant: không Seq Scan (đuôi số bằng câu khoảng trên
// index value_reversed; tên qua hàm dùng GIN n-gram (0607; trước đó trigram), đọc bằng auto_explain); LIKE thẳng trên
// bảng có RLS là Seq Scan (lý do phải đi qua hàm).
func TestSearchPlans(t *testing.T) {
	t.Parallel()
	app, a := explainFixture(t)
	tag := uuid.New()
	roots := []uuid.UUID{uuid.New(), uuid.New(), uuid.New()}
	// Tham số của listRoots: after_created, after_id, tag_id, segment, lapsed_before, big_spend_min, frequent_min, lim
	// (nhóm dựng sẵn: Task 576, 573).
	lapsed := time.Now().AddDate(0, 0, -90)
	after := []any{nil, nil, nil, nil, lapsed, int64(5_000_000), int32(3), int32(51)}
	cases := []struct {
		name string
		sql  string
		args []any
	}{
		{"đuôi số 4 chữ số", storeSQL(t, "searchPhoneTail"), []any{"8765", "8766", int32(200)}},
		{"đuôi số 6 chữ số", storeSQL(t, "searchPhoneTail"), []any{"876543", "876544", int32(200)}},
		{"SĐT đủ", storeSQL(t, "searchPhoneExact"), []any{"+84900012345"}},
		{"mã khách", storeSQL(t, "searchCode"), []any{"KH000042"}},
		{"tên qua hàm", storeSQL(t, "searchByName"), []any{[]string{"tuyet", "123"}, int32(200)}},
		// Từ hiếm (Task 613: từ phổ biến như "huong" dừng ở bước đọc khách mới nhất, không cần index n-gram; xem
		// TestSearchByName_Strategy).
		{"tên một từ hiếm qua hàm", storeSQL(t, "searchByName"), []any{[]string{"12345"}, int32(200)}},
		{"dòng gốc của kết quả", storeSQL(t, "listSearchRoots"), []any{roots, nil, int32(20)}},
		{"dòng gốc của kết quả lọc nhãn", storeSQL(t, "listSearchRoots"), []any{roots, tag, int32(20)}},
		{"SĐT của nhóm", storeSQL(t, "listGroupPhones"), []any{roots}},
		{"danh sách trang đầu", storeSQL(t, "listRoots"), after},
		{"danh sách lọc nhãn", storeSQL(t, "listRoots"), []any{nil, nil, tag, nil, lapsed, int64(5_000_000), int32(3), int32(51)}},
		{"danh sách mua thường xuyên", storeSQL(t, "listRoots"), []any{nil, nil, nil, "frequent", lapsed, int64(5_000_000), int32(3), int32(51)}},
		{"danh sách lâu không mua", storeSQL(t, "listRoots"), []any{nil, nil, nil, "lapsed", lapsed, int64(5_000_000), int32(3), int32(51)}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			nodes, err := testkit.ExplainAsApp(t.Context(), app, a, c.sql, c.args...)
			if err != nil {
				t.Fatal(err)
			}
			testkit.RequireNoSeqScan(t, nodes)
			if strings.HasPrefix(c.name, "tên") && !slices.Contains(nodes, "Bitmap Index Scan") {
				t.Errorf("hàm tên phải dùng index GIN: %v", nodes)
			}
		})
	}
	plain, err := testkit.ExplainAsApp(t.Context(), app, a,
		`SELECT id FROM customer.customers WHERE name_search LIKE $1
		ORDER BY last_order_at DESC NULLS LAST, id LIMIT 20`, "%tuyet%123%")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(plain, "Seq Scan") {
		t.Fatalf("LIKE thẳng bằng crm_app trên bảng có RLS phải là Seq Scan, nhận %v", plain)
	}
	// Kết quả hàm trên dữ liệu lớn khớp câu thẳng (cùng tenant).
	var viaFn, direct int
	err = tenancy.WithTenant(t.Context(), app, a, func(tx pgx.Tx) error {
		if err := tx.QueryRow(t.Context(), "SELECT count(*) FROM customer.search_by_name($1, 500)",
			[]string{"tuyet", "1234"}).Scan(&viaFn); err != nil {
			return err //nolint:wrapcheck // test
		}
		return tx.QueryRow(t.Context(),
			"SELECT count(*) FROM customer.customers WHERE name_search LIKE '%tuyet%' AND name_search LIKE '%1234%'").Scan(&direct)
	})
	if err != nil || viaFn == 0 || viaFn != direct {
		t.Fatalf("hàm %d dòng, câu thẳng %d (err %v)", viaFn, direct, err)
	}
}

// indexCondsInFn chạy sql bằng crm_app trong ngữ cảnh tenant (auto_explain của explainFixture ghi kế hoạch của câu lồng
// trong hàm) và trả "Index Cond" của mọi nút Bitmap Index Scan trên index indexName.
func indexCondsInFn(t *testing.T, app *db.DB, tenant uuid.UUID, indexName, sql string, args ...any) []string {
	t.Helper()
	plans, err := testkit.AutoExplainPlansAsApp(t.Context(), app, tenant, sql, args...)
	if err != nil {
		t.Fatal(err)
	}
	var conds []string
	for _, n := range planNodes(plans) {
		if n["Node Type"] == "Bitmap Index Scan" && n["Index Name"] == indexName {
			c, _ := n["Index Cond"].(string)
			conds = append(conds, c)
		}
	}
	return conds
}

// Task 88 (thử tải M2: tìm tên p95 580 ms trên 1 triệu khách, DH02 đòi < 0,3 s): mọi từ vào điều kiện index để GIN
// lấy giao các từ, không chỉ từ dài nhất (họ "nguyen" khớp ~38% khách). Từ Task 613 (0607) điều kiện là một phép @> trên
// index n-gram customers_name_grams (bộ ba của từ ≥ 3 ký tự, chính từ 2 ký tự), một lần quét index cho mọi từ; index
// trigram của 0201 không còn dùng. Từ hiếm để tới bước tìm theo index.
func TestSearchByName_AllWordsInIndexCond(t *testing.T) {
	t.Parallel()
	app, a := explainFixture(t)
	for _, words := range [][]string{
		{"nguyen", "thi", "anh"}, {"nguyen", "thi", "anh", "12"}, {"nguyen", "777"}, {"vu", "99"},
	} {
		sql := storeSQL(t, "searchByName")
		conds := indexCondsInFn(t, app, a, "customers_name_grams", sql, words, int32(200))
		if len(conds) != 1 || !strings.Contains(conds[0], "name_grams(name_search) @>") {
			t.Fatalf("%v: quét index n-gram %d lần (%v), muốn 1 lần với @>", words, len(conds), conds)
		}
		if old := indexCondsInFn(t, app, a, "customers_name_search_trgm", sql, words, int32(200)); len(old) != 0 {
			t.Errorf("%v: vẫn quét index trigram: %v", words, old)
		}
	}
	// n-gram của tên: cặp và bộ ba liền nhau, không chứa khoảng trắng, không trùng.
	var grams []string
	err := tenancy.WithTenant(t.Context(), app, a, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT array_agg(g ORDER BY g) FROM unnest(customer.name_grams('le hoa hoa')) AS g").Scan(&grams)
	})
	want := []string{"ho", "hoa", "le", "oa"}
	if err != nil || !slices.Equal(grams, want) {
		t.Fatalf("name_grams('le hoa hoa') = %v (err %v), muốn %v", grams, err, want)
	}
}

// planNodes trả mọi nút (duyệt sâu) của các kế hoạch.
func planNodes(plans []map[string]any) []map[string]any {
	var out []map[string]any
	var walk func(n map[string]any)
	walk = func(n map[string]any) {
		out = append(out, n)
		children, _ := n["Plans"].([]any)
		for _, ch := range children {
			if m, ok := ch.(map[string]any); ok {
				walk(m)
			}
		}
	}
	for _, p := range plans {
		walk(p)
	}
	return out
}

// relationsUnder trả tên bảng (không schema) của mọi nút quét trong cây con của n.
func relationsUnder(n map[string]any) map[string]bool {
	rels := map[string]bool{}
	for _, x := range planNodes([]map[string]any{n}) {
		if r, ok := x["Relation Name"].(string); ok {
			rels[r] = true
		}
	}
	return rels
}

// Task 613 (đuôi SĐT 4 số đôi lúc 1,9 s trên 1 triệu khách, Task 88): câu đuôi số cắt LIMIT trên danh tính khớp (index
// value_reversed) trước khi nối khách và gom theo gốc. Câu cũ (DISTINCT root_id … LIMIT) cho phép kế hoạch đi theo index
// customers_root qua mọi khách rồi dò danh tính từng khách khi số khớp ít hơn LIMIT.
func TestSearchPhoneTail_LimitsIdentitiesFirst(t *testing.T) {
	t.Parallel()
	app, a := explainFixture(t)
	for _, tail := range [][2]string{{"8765", "8766"}, {"876543", "876544"}} {
		plans, err := testkit.AutoExplainPlansAsApp(t.Context(), app, a, storeSQL(t, "searchPhoneTail"), tail[0], tail[1], int32(500))
		if err != nil {
			t.Fatal(err)
		}
		ok := false
		for _, n := range planNodes(plans) {
			if n["Node Type"] != "Limit" {
				continue
			}
			rels := relationsUnder(n)
			ok = ok || (len(rels) == 1 && rels["customer_identities"])
		}
		if !ok {
			t.Errorf("đuôi %s: không có LIMIT ngay trên danh tính (trước khi nối khách): %v", tail[0], plans)
		}
	}
}

// fnIndexes chạy sql bằng crm_app (auto_explain ghi cả câu lồng trong hàm) và trả tên mọi index được dùng, cùng các loại
// nút.
func fnIndexes(t *testing.T, app *db.DB, tenant uuid.UUID, sql string, args ...any) (indexes map[string]bool, types []string) {
	t.Helper()
	plans, err := testkit.AutoExplainPlansAsApp(t.Context(), app, tenant, sql, args...)
	if err != nil {
		t.Fatal(err)
	}
	indexes = map[string]bool{}
	for _, n := range planNodes(plans) {
		if name, ok := n["Index Name"].(string); ok {
			indexes[name] = true
		}
		types = append(types, fmt.Sprint(n["Node Type"]))
	}
	return indexes, types
}

// Task 613 (tên p95 234 ms; một từ phổ biến như "nguyen" khớp ~38% khách, tên toàn từ dưới 3 ký tự như "my vy" không có
// trigram nên đọc cả bảng ~0,8 s): hàm tên đọc trước (index-only) cửa sổ khách mới mua nhất theo index
// customers_last_order (100.000; dữ liệu thử đặt 20.000, explainFixture); đủ lim dòng khớp thì dừng (từ phổ biến không chạm index trigram). Không đủ: tìm theo index — từ ≥ 3 ký tự qua trigram,
// mọi từ ≥ 2 ký tự qua một điều kiện của index n-gram customers_name_grams. Không lần nào Seq Scan khi có từ ≥ 2 ký tự.
func TestSearchByName_Strategy(t *testing.T) {
	t.Parallel()
	app, a := explainFixture(t)
	const trgm, grams, recent = "customers_name_search_trgm", "customers_name_grams", "customers_last_order"
	for _, c := range []struct {
		words      []string
		want, deny []string
	}{
		{[]string{"nguyen"}, []string{recent}, []string{trgm, grams}},
		{[]string{"ng"}, []string{recent}, []string{trgm, grams}},
		{[]string{"12345"}, []string{recent, grams}, []string{trgm}},
		{[]string{"vu", "99"}, []string{recent, grams}, []string{trgm}},
		{[]string{"le", "thi", "777"}, []string{recent, grams}, []string{trgm}},
		// Từ dài phổ biến + từ ngắn ít hơn: một lần quét index n-gram lấy giao cả hai.
		{[]string{"nguyen", "99"}, []string{recent, grams}, []string{trgm}},
	} {
		idx, types := fnIndexes(t, app, a, storeSQL(t, "searchByName"), c.words, int32(200))
		for _, w := range c.want {
			if !idx[w] {
				t.Errorf("%v: không dùng index %s (dùng %v)", c.words, w, idx)
			}
		}
		for _, d := range c.deny {
			if idx[d] {
				t.Errorf("%v: không cần index %s (dùng %v)", c.words, d, idx)
			}
		}
		if slices.Contains(types, "Seq Scan") {
			t.Errorf("%v: Seq Scan trong hàm: %v", c.words, types)
		}
		// Bước 1 chỉ đọc index (INCLUDE root_id, name_search), không đọc bảng.
		if !slices.Contains(types, "Index Only Scan") {
			t.Errorf("%v: bước khách mua gần nhất không đọc index-only: %v", c.words, types)
		}
	}
}

// Kết quả của hàm tên (cả hai bước) đúng bằng câu LIKE thẳng cùng thứ tự (mua gần nhất trước, chưa mua sau cùng, rồi
// id; tối đa lim) trên dữ liệu lớn: từ phổ biến, hiếm, toàn từ ngắn, trộn, từ một ký tự, không khớp, ký tự đặc biệt.
func TestSearchByName_SameAsDirectLike(t *testing.T) {
	t.Parallel()
	app, a := explainFixture(t)
	escape := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	for _, words := range [][]string{
		{"nguyen"},
		{"thi", "anh"},
		{"12345"},
		{"vu", "99"},
		{"le", "thi", "777"},
		{"tuyet", "123"},
		{"a"},
		{"q", "z"},
		{"nguyen", "thi", "anh", "12"},
		{"zzz"},
		{"5_0%"},
	} {
		for _, lim := range []int32{1, 200, 500} {
			pats := make([]string, len(words))
			for i, w := range words {
				pats[i] = "%" + escape.Replace(w) + "%"
			}
			var viaFn, direct []uuid.UUID
			err := tenancy.WithTenant(t.Context(), app, a, func(tx pgx.Tx) error {
				var err error
				if viaFn, err = ids(t, tx, "SELECT id FROM customer.search_by_name($1, $2)", words, lim); err != nil {
					return err
				}
				direct, err = ids(t, tx, `SELECT id FROM customer.customers WHERE name_search LIKE ALL ($1::text[])
					ORDER BY last_order_at DESC NULLS LAST, id LIMIT $2`, pats, lim)
				return err
			})
			if err != nil {
				t.Fatal(err)
			}
			if !slices.Equal(viaFn, direct) {
				t.Errorf("%v lim %d: hàm %d dòng, câu thẳng %d dòng (khác thứ tự hay tập)", words, lim, len(viaFn), len(direct))
			}
		}
	}
}

func ids(t *testing.T, tx pgx.Tx, sql string, args ...any) ([]uuid.UUID, error) {
	t.Helper()
	rows, err := tx.Query(t.Context(), sql, args...)
	if err != nil {
		return nil, err //nolint:wrapcheck // test
	}
	return pgx.CollectRows(rows, pgx.RowTo[uuid.UUID]) //nolint:wrapcheck // test
}

// Task 613 (bài đo m2 30/11: ListSearchRoots lớn nhất 380 ms, 1.227 lần chậm trên 1 triệu khách): dòng gốc của kết quả
// tìm đọc theo khóa chính từng mã, không quét index customers_roots_created của cả tenant (index một phần id = root_id
// khớp điều kiện của câu nên bộ lập kế hoạch từng chọn nó, với id = ANY lọc trong index).
func TestListSearchRoots_UsesPrimaryKey(t *testing.T) {
	t.Parallel()
	app, a := explainFixture(t)
	var roots []uuid.UUID
	err := tenancy.WithTenant(t.Context(), app, a, func(tx pgx.Tx) error {
		var err error
		roots, err = ids(t, tx, "SELECT id FROM customer.customers WHERE id = root_id ORDER BY id DESC LIMIT 130")
		return err
	})
	if err != nil || len(roots) != 130 {
		t.Fatalf("mẫu gốc: %d (err %v)", len(roots), err)
	}
	tag := testkit.FixedUUID("không-có-nhãn")
	for _, args := range [][]any{{roots, nil, int32(20)}, {roots, tag, int32(20)}} {
		idx, types := fnIndexes(t, app, a, storeSQL(t, "listSearchRoots"), args...)
		if !idx["customers_pkey"] || idx["customers_roots_created"] || slices.Contains(types, "Seq Scan") {
			t.Errorf("nhãn %v: muốn đọc theo customers_pkey, dùng %v (%v)", args[1], idx, types)
		}
	}
}

// setAppParam đặt tham số name=value cho crm_app trong database của adminURL (áp cho kết nối mở sau lời gọi; database
// thử bị xóa cùng tham số).
func setAppParam(t *testing.T, adminURL, name, value string) {
	t.Helper()
	conn, err := pgx.Connect(t.Context(), adminURL)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close(context.WithoutCancel(t.Context())) }()
	if _, err := conn.Exec(t.Context(), fmt.Sprintf("ALTER ROLE crm_app IN DATABASE %s SET %s = %s",
		pgx.Identifier{conn.Config().Database}.Sanitize(), name, pgx.Identifier{value}.Sanitize())); err != nil {
		t.Fatal(err)
	}
}
