package httpapi

import (
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/testkit"
)

// sql chạy một câu trong tenant A.
func (e *customerAPIEnv) sql(q string, args ...any) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.tenant, q, args...)
}

// newCustomer tạo khách qua API, trả mã.
func (e *customerAPIEnv) newCustomer(body string) string {
	e.t.Helper()
	got := mustOK(e.t, "createCustomer", e.send(http.MethodPost, "/api/v1/customers", customerWriter, body), http.StatusCreated)
	return got["id"].(string) //nolint:forcetypeassert // test
}

func (e *customerAPIEnv) page(query url.Values) map[string]any {
	e.t.Helper()
	return mustOK(e.t, "listCustomers "+query.Encode(),
		e.send(http.MethodGet, "/api/v1/customers?"+query.Encode(), customerReader, ""), http.StatusOK)
}

// Tham số mới, total, số đếm tab; hành vi cũ với segment, sort đi cùng q giữ nguyên.
func TestCustomerListAPI(t *testing.T) {
	t.Parallel()
	e := newCustomerAPIEnv(t)
	a := e.newCustomer(`{"fullName":"Lê Hồng","phone":"0903000111"}`)
	b := e.newCustomer(`{"fullName":"Trần Hồng","phone":"0912345678","birthday":"1990-05-20"}`)
	e.sql(`UPDATE customer.customers SET order_count = 5, delivered_count = 5, last_order_at = now() - interval '90 days',
		first_purchase_at = now() - interval '170 days', last_purchase_at = now() - interval '90 days' WHERE id = $1`, b)

	counts := mustOK(t, "countCustomers", e.send(http.MethodGet, "/api/v1/customers/counts", customerReader, ""), http.StatusOK)
	tabs, _ := counts["tabs"].(map[string]any)
	if tabs["buyMany"] != float64(1) || tabs["buyOften"] != float64(1) || tabs["buyLapsed"] != float64(1) {
		t.Errorf("số trên tab: %v", tabs)
	}
	for _, c := range []struct {
		query url.Values
		want  []string
	}{
		{url.Values{}, []string{b, a}},
		{url.Values{"purchasesFrom": {"4"}, "cycleTo": {"60"}, "idleFrom": {"60"}}, []string{b}},
		{url.Values{"purchasesTo": {"3"}}, []string{a}},
		{url.Values{"cycleFrom": {"21"}}, nil},
		{url.Values{"idleTo": {"89"}}, nil},
		{url.Values{"sort": {"last_purchase"}}, []string{b, a}},
		{url.Values{"q": {"hong"}}, []string{b, a}},
		{url.Values{"q": {"hong"}, "sort": {"last_purchase"}}, []string{b, a}},
		{url.Values{"q": {"hong"}, "purchasesFrom": {"4"}}, []string{b}},
	} {
		page := e.page(c.query)
		items, _ := page["items"].([]any)
		var got []string
		for _, it := range items {
			got = append(got, it.(map[string]any)["id"].(string)) //nolint:forcetypeassert // test
		}
		if strings.Join(got, " ") != strings.Join(c.want, " ") || page["total"] != float64(len(c.want)) {
			t.Errorf("%v: %v total %v, muốn %v", c.query, got, page["total"], c.want)
		}
	}
	code := e.page(url.Values{"purchasesFrom": {"4"}})["items"].([]any)[0].(map[string]any) //nolint:forcetypeassert // test
	if code["birthday"] != "1990-05-20" {
		t.Errorf("ngày sinh: %v", code["birthday"])
	}
	if got := e.page(url.Values{"code": {strings.ToLower(code["code"].(string))}}); got["total"] != float64(1) { //nolint:forcetypeassert // test
		t.Errorf("lọc mã: %v", got)
	}
	// q đi trang được, giữ matchedBy.
	p1 := e.page(url.Values{"q": {"hong"}, "limit": {"1"}})
	next, _ := p1["nextCursor"].(string)
	if next == "" || p1["total"] != float64(2) {
		t.Fatalf("trang 1 khi tìm: %v", p1)
	}
	p2 := e.page(url.Values{"q": {"hong"}, "limit": {"1"}, "cursor": {next}})
	it, _ := p2["items"].([]any)[0].(map[string]any)
	if it["id"] != a || it["matchedBy"] != "name" || p2["nextCursor"] != nil {
		t.Errorf("trang 2 khi tìm: %v", p2)
	}
	// Bên gọi cũ: segment không có total, vẫn lọc.
	if seg := e.page(url.Values{"segment": {"prospect"}}); seg["total"] != nil || len(seg["items"].([]any)) != 1 { //nolint:forcetypeassert // test
		t.Errorf("segment: %v", seg)
	}
	for _, q := range []url.Values{
		{"purchasesFrom": {"5"}, "purchasesTo": {"4"}},
		{"q": {"hong"}, "segment": {"prospect"}},
		{"q": {"hong"}, "sort": {"created"}},
		{"segment": {"prospect"}, "purchasesFrom": {"4"}},
		{"segment": {"prospect"}, "sort": {"last_purchase"}},
		{"cursor": {next}},
	} {
		expect(t, q.Encode(), e.send(http.MethodGet, "/api/v1/customers?"+q.Encode(), customerReader, ""),
			http.StatusBadRequest, "invalid_input")
	}
	// Dưới minimum của openapi: ogen chặn trước handler, mã bad_request như các endpoint khác.
	expect(t, "purchasesFrom âm", e.send(http.MethodGet, "/api/v1/customers?purchasesFrom=-1", customerReader, ""),
		http.StatusBadRequest, "bad_request")
}

// Địa chỉ của dòng danh sách: mặc định của gốc trước, rồi của hồ sơ con; không có mặc định thì địa chỉ thêm gần nhất;
// địa chỉ đã xóa không hiện.
func TestCustomers_Address(t *testing.T) {
	t.Parallel()
	e := newCustomerAPIEnv(t)
	ids := map[string]string{}
	for _, k := range []string{"root_default", "child_default", "latest", "none", "deleted"} {
		ids[k] = e.newCustomer(`{"fullName":"Khách ` + k + `"}`)
	}
	child := e.newCustomer(`{"fullName":"Hồ sơ con"}`)
	rootOfChild := e.newCustomer(`{"fullName":"Gốc có mặc định"}`)
	child2 := e.newCustomer(`{"fullName":"Hồ sơ con hai"}`)
	e.sql("UPDATE customer.customers SET root_id = $1 WHERE id = $2", ids["child_default"], child)
	e.sql("UPDATE customer.customers SET root_id = $1 WHERE id = $2", rootOfChild, child2)
	add := func(customerID, street string, isDefault bool, day int, deleted bool) {
		e.sql(`INSERT INTO customer.customer_addresses (tenant_id, customer_id, recipient_name, phone, province_code, ward_code,
				street, is_default, created_at, deleted_at)
			VALUES (current_setting('app.tenant_id')::uuid, $1, 'Người nhận', '+84912345678', 'T01', 'T01001', $2, $3,
				timestamptz '2026-01-01' + $4::int * interval '1 day', CASE WHEN $5 THEN now() END)`,
			customerID, street, isDefault, day, deleted)
	}
	add(ids["root_default"], "cũ, mặc định", true, 1, false)
	add(ids["root_default"], "mới, thường", false, 2, false)
	add(ids["child_default"], "gốc, thường", false, 3, false)
	add(child, "con, mặc định", true, 1, false)
	add(rootOfChild, "gốc thắng", true, 1, false)
	add(child2, "con thua", true, 2, false)
	add(ids["latest"], "thêm trước", false, 1, false)
	add(ids["latest"], "thêm sau", false, 2, false)
	add(ids["deleted"], "đã xóa", false, 1, true)

	got := map[string]string{}
	items, _ := e.page(url.Values{})["items"].([]any)
	for _, raw := range items {
		it := raw.(map[string]any) //nolint:forcetypeassert // test
		if a, ok := it["defaultAddress"].(map[string]any); ok {
			addr := a["address"].(map[string]any)          //nolint:forcetypeassert // test
			got[it["id"].(string)] = addr["line"].(string) //nolint:forcetypeassert // test
			if addr["wardName"] != "Phường Bến Thử" {
				t.Errorf("tên phường: %v", addr)
			}
		}
	}
	want := map[string]string{
		ids["root_default"]: "cũ, mặc định", ids["child_default"]: "con, mặc định", ids["latest"]: "thêm sau",
		rootOfChild: "gốc thắng",
	}
	if len(got) != len(want) {
		t.Errorf("địa chỉ: %v", got)
	}
	for id, line := range want {
		if got[id] != line {
			t.Errorf("khách %s: %q, muốn %q", id, got[id], line)
		}
	}
}

// q là SĐT, kết quả có tên, địa chỉ; kể cả khi yêu cầu lỗi và truy vấn lỗi, log và span không có dữ liệu cá nhân.
func TestCustomerListAPI_NoPersonalDataInLog(t *testing.T) {
	// Không t.Parallel (Task 474): CaptureSpans đổi TracerProvider toàn cục.
	exp := testkit.CaptureSpans(t)
	e := newCustomerAPIEnv(t)
	e.newCustomer(`{"fullName":"Nguyễn Thị Hồng Nhung","phone":"0912345678","address":{"name":"Hồng Nhung",` +
		`"phone":"0912345678","line":"12 Lê Lợi","provinceCode":"T01","wardCode":"T01001"}}`)
	e.page(url.Values{"q": {"0912345678"}})
	e.page(url.Values{"q": {"hong nhung"}, "purchasesTo": {"3"}})
	expect(t, "con trỏ hỏng", e.send(http.MethodGet, "/api/v1/customers?q=0912345678&cursor=xx", customerReader, ""),
		http.StatusBadRequest, "invalid_input")
	expect(t, "từ lớn hơn đến", e.send(http.MethodGet,
		"/api/v1/customers?q=hong+nhung&idleFrom=2&idleTo=1", customerReader, ""), http.StatusBadRequest, "invalid_input")
	if _, err := e.staff.Owner.Pool.Exec(t.Context(), "REVOKE SELECT ON customer.customer_addresses FROM crm_app"); err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{"0912345678", "hong+nhung"} {
		if rec := e.send(http.MethodGet, "/api/v1/customers?q="+q, customerReader, ""); rec.Code != http.StatusInternalServerError {
			t.Errorf("truy vấn lỗi: %d %s", rec.Code, rec.Body)
		}
	}
	text := e.logs.String() + testkit.SpanText(exp.GetSpans().Snapshots())
	for _, bad := range []string{"912345678", "Hồng Nhung", "hong nhung", "Lê Lợi"} {
		if strings.Contains(text, bad) {
			t.Errorf("log hoặc dấu vết chứa %q", bad)
		}
	}
	testkit.AssertNoPersonalData(t, "log và span", text)
}

// 50.000 khách: một trang dưới 300 ms, kể cả tìm tên phổ biến trong tab và ở tab Tất cả (plan PR KH-2). Một kết nối
// database, mỗi yêu cầu chạy 12 lần, lấy lần nhanh nhất từ lần thứ 7: sau 5 lần PostgreSQL có thể đổi sang kế hoạch
// chung của prepared statement.
func TestCustomerListAPI_PageUnder300ms(t *testing.T) {
	e := newCustomerAPIEnv(t)
	cfg := e.staff.App.Pool.Config()
	cfg.MaxConns = 1
	pool, err := pgxpool.NewWithConfig(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	e.staff.App = &db.DB{Pool: pool}
	e.serve()
	e.sql(`INSERT INTO customer.customers (tenant_id, full_name, name_search, order_count, delivered_count,
			first_purchase_at, last_purchase_at, last_order_at)
		SELECT current_setting('app.tenant_id')::uuid, n, n, g % 10, g % 10,
			CASE WHEN g % 10 > 0 THEN now() - interval '300 days' END,
			CASE WHEN g % 10 > 0 THEN now() - (g % 200) * interval '1 day' END,
			CASE WHEN g % 10 > 0 THEN now() - (g % 200) * interval '1 day' END
		FROM (SELECT g, CASE WHEN g % 5 < 2 THEN 'nguyen thi ' ELSE 'le van ' END || g AS n
		      FROM generate_series(1, 50000) AS g) AS s`)
	e.sql(`INSERT INTO customer.customer_identities (tenant_id, customer_id, kind, value, value_reversed, source)
		SELECT tenant_id, id, 'phone', v, reverse(substr(v, 2)), 'import'
		FROM (SELECT tenant_id, id, '+849' || lpad((row_number() OVER (ORDER BY id))::text, 8, '0') AS v
		      FROM customer.customers) AS s`)
	e.sql("ANALYZE customer.customers, customer.customer_identities")
	for _, query := range []url.Values{
		{},
		{"purchasesFrom": {"4"}, "cycleTo": {"60"}, "idleFrom": {"60"}},
		{"sort": {"last_purchase"}},
		{"q": {"nguyen"}},
		{"q": {"nguyen"}, "purchasesFrom": {"4"}, "cycleTo": {"60"}},
		{"q": {"0123"}},
	} {
		best := time.Hour
		for i := range 12 {
			start := time.Now()
			page := e.page(query)
			if i >= 6 {
				best = min(best, time.Since(start))
			}
			if page["total"] == float64(0) {
				t.Fatalf("%v: không có khách nào", query)
			}
		}
		t.Log(query.Encode() + ": " + strconv.FormatInt(best.Milliseconds(), 10) + " ms")
		if best >= 300*time.Millisecond {
			t.Errorf("%v: %v, muốn dưới 300 ms", query, best)
		}
	}
}
