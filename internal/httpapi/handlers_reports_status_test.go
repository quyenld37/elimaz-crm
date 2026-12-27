package httpapi

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// Phần mở từ báo cáo của listOrders, countOrders, không cần database: không tham số nào → không lọc; ngày tính trọn hai
// đầu theo giờ Việt Nam; phạm vi Page lấy từ report.sales.read; kỳ thiếu đầu, ngược → ErrInvalidInput; không có quyền
// báo cáo → ErrForbidden.
func TestOrderReport_Params(t *testing.T) {
	t.Parallel()
	page := uuid.New()
	user := func(scopeType, id string) identity.AuthUser {
		return identity.AuthUser{Grants: []identity.Grant{{Permission: "report.sales.read", Scope: identity.Scope{Type: scopeType, ID: id}}}}
	}
	all, onPage := user(identity.ScopeAll, ""), user(identity.ScopePage, page.String())
	day := func(d int) gen.OptDate { return gen.NewOptDate(time.Date(2026, 11, d, 0, 0, 0, 0, time.UTC)) }
	columns := []gen.OrderReportColumn{gen.OrderReportColumnShipping, gen.OrderReportColumnFailed}

	if r, err := orderReport(identity.AuthUser{}, gen.ListOrdersParams{}); r != nil || err != nil {
		t.Errorf("không tham số: %+v, lỗi %v", r, err)
	}
	r, err := orderReport(onPage, gen.ListOrdersParams{ReportColumn: columns, ReportFrom: day(16), ReportTo: day(17)})
	if err != nil {
		t.Fatal(err)
	}
	if got := fmt.Sprint(r.Columns, r.Basis, r.From.UTC(), r.To.UTC()); got !=
		"[shipping failed]created2026-11-15 17:00:00 +0000 UTC 2026-11-17 17:00:00 +0000 UTC" {
		t.Errorf("đọc tham số: %s", got)
	}
	if !slices.Equal(r.Pages, []uuid.UUID{page}) {
		t.Errorf("phạm vi Page %v, mong %v", r.Pages, page)
	}
	if r, err := orderReport(all, gen.ListOrdersParams{ReportColumn: columns}); err != nil || r.Pages != nil || !r.From.IsZero() {
		t.Errorf("toàn shop, không kỳ: %+v, lỗi %v", r, err)
	}
	for _, c := range []struct {
		name string
		u    identity.AuthUser
		p    gen.ListOrdersParams
		want error
	}{
		{"thiếu reportTo", all, gen.ListOrdersParams{ReportFrom: day(16)}, order.ErrInvalidInput},
		{"thiếu reportFrom", all, gen.ListOrdersParams{ReportTo: day(16)}, order.ErrInvalidInput},
		{"kỳ ngược", all, gen.ListOrdersParams{ReportFrom: day(17), ReportTo: day(16)}, order.ErrInvalidInput},
		{"không có quyền báo cáo", identity.AuthUser{}, gen.ListOrdersParams{ReportColumn: columns}, reporting.ErrForbidden},
		{"quyền theo kho", user(identity.ScopeWarehouse, page.String()), gen.ListOrdersParams{ReportColumn: columns}, reporting.ErrForbidden},
	} {
		if _, err := orderReport(c.u, c.p); !errors.Is(err, c.want) {
			t.Errorf("%s: lỗi %v, mong %v", c.name, err, c.want)
		}
	}
}

const (
	statusDays     = "?from=2026-11-17&to=2026-11-17"
	statusCellDays = "&reportFrom=2026-11-17&reportTo=2026-11-17"

	cellZero = "map[amount:0 orders:0]"
	cellOne  = "map[amount:100000 orders:1]"
	cellTwo  = "map[amount:200000 orders:2]"
)

// statusEnv: ba đơn 100.000đ ngày 17/11/2026: Facebook ở page nguồn src của một nhân viên (đã xác nhận), Facebook ở page
// nguồn src chưa gán (khách hủy), nhập tay không Page, nguồn, nhân viên (đã xác nhận). bc@ toàn shop, p1@ chỉ page, don@
// chỉ có order.read.
type statusEnv struct {
	t                *testing.T
	srv              http.Handler
	keys             *cfaccesstest.AccessKeys
	page, other, src uuid.UUID
	staff            *testkit.Staff
	tenant           uuid.UUID
}

func newStatusEnv(t *testing.T) statusEnv {
	t.Helper()
	staff, keys, tenant, seed := newReportSeed(t)
	e := statusEnv{t: t, staff: staff, tenant: tenant, keys: keys, page: seed.Page("P1"), other: seed.Page("P2"), src: seed.Source("Quảng cáo")}
	v, at := seed.Variant(seed.Own(), "Áo A", "AOA-S"), time.Date(2026, 11, 17, 3, 0, 0, 0, time.UTC)
	add := func(o reportseed.OrderSpec, to string) {
		o.Items = []reportseed.Item{{Variant: v, Qty: 1, Price: 100_000}}
		o.History = []reportseed.Step{{To: "new", At: at}, {To: to, At: at.Add(time.Minute)}}
		seed.Order(o)
	}
	add(reportseed.OrderSpec{Channel: "facebook", Page: e.page, Source: e.src, CareBy: seed.Staff("Nhân viên một")}, "confirmed")
	add(reportseed.OrderSpec{Channel: "facebook", Page: e.page, Source: e.src}, "cancelled")
	add(reportseed.OrderSpec{Channel: "manual"}, "confirmed")
	grant := func(email, scope, target string, perms ...string) {
		staff.Grant(t, tenant, staff.User(t, tenant, email, "active"), perms, scope, target)
	}
	grant("bc@elimaz.test", "all", "", "report.sales.read", "report.order_status.read", "report.source.read", "report.channel.read", "order.read")
	grant("p1@elimaz.test", "page", e.page.String(), "report.sales.read", "report.order_status.read", "report.source.read", "report.channel.read", "order.read")
	grant("don@elimaz.test", "all", "", "order.read")
	e.srv = testServer(t, staff, keys, 0)
	return e
}

func (e statusEnv) serve(email, path string) *httptest.ResponseRecorder {
	return serveAs(e.srv, e.keys, http.MethodGet, "/api/v1"+path, email, "", "")
}

func (e statusEnv) get(email, path string) map[string]any {
	e.t.Helper()
	return mustOK(e.t, path, e.serve(email, path), http.StatusOK)
}

// matrix viết mỗi dòng (cả Tổng) của ma trận thành "nhãn: ô đã xác nhận, ô khách hủy; ".
func (e statusEnv) matrix(email, rowBy string) string {
	e.t.Helper()
	body := e.get(email, "/reports/sales/status-matrix"+statusDays+"&rowBy="+rowBy)
	rows, _ := body["rows"].([]any)
	out := ""
	for _, r := range append(rows, body["total"]) {
		row, _ := r.(map[string]any)
		cells, _ := row["cells"].(map[string]any)
		if len(cells) != 17 {
			e.t.Errorf("dòng %v có %d ô, mong 17", row["key"], len(cells))
		}
		out += fmt.Sprintf("%v: %v %v; ", row["label"], cells["confirmed"], cells["cancel_customer"])
	}
	return out
}

// Hai báo cáo qua HTTP: đúng hình dạng hợp đồng, theo phạm vi Page; tham số sai → 400; thiếu quyền, Page ngoài phạm vi
// → 403.
func TestReportsAPI_StatusAndSource(t *testing.T) {
	t.Parallel()
	e := newStatusEnv(t)
	for _, c := range []struct{ email, rowBy, want string }{
		{"bc@elimaz.test", "day", "17/11/2026: " + cellTwo + " " + cellOne + "; Tổng: " + cellTwo + " " + cellOne + "; "},
		{"bc@elimaz.test", "staff", "Nhân viên một: " + cellOne + " " + cellZero + "; Chưa gán: " + cellOne + " " + cellOne +
			"; Tổng: " + cellTwo + " " + cellOne + "; "},
		{"p1@elimaz.test", "channel", "Quảng cáo: " + cellOne + " " + cellOne + "; Tổng: " + cellOne + " " + cellOne + "; "},
	} {
		if got := e.matrix(c.email, c.rowBy); got != c.want {
			t.Errorf("ma trận %s của %s: %s\nmong %s", c.rowBy, c.email, got, c.want)
		}
	}

	funnel := e.get("bc@elimaz.test", "/reports/sales/source-funnel"+statusDays)
	rows, _ := funnel["rows"].([]any)
	got := ""
	for _, r := range append(rows, funnel["total"]) {
		row, _ := r.(map[string]any)
		id := row["sourceId"]
		if id == e.src.String() {
			id = "nguồn"
		}
		got += fmt.Sprintf("%v/%v %v %v %v; ", row["channel"], id, row["created"], row["lost"], row["net"])
	}
	want := "facebook/<nil> " + cellTwo + " " + cellOne + " " + cellOne + "; facebook/nguồn " + cellTwo + " " + cellOne + " " + cellOne +
		"; manual/<nil> " + cellOne + " " + cellZero + " " + cellOne + "; manual/none " + cellOne + " " + cellZero + " " + cellOne +
		"; /<nil> map[amount:300000 orders:3] " + cellOne + " " + cellTwo + "; "
	if got != want {
		t.Errorf("kênh bán %s\nmong %s", got, want)
	}

	const matrix, source = "/reports/sales/status-matrix", "/reports/sales/source-funnel"
	for _, c := range []struct {
		email, path string
		status      int
		code        string
	}{
		{"bc@elimaz.test", matrix + "?from=2026-11-18&to=2026-11-17&rowBy=day", http.StatusBadRequest, "bad_date"},
		{"bc@elimaz.test", matrix + statusDays + "&rowBy=la", http.StatusBadRequest, "bad_params"},
		{"bc@elimaz.test", matrix + statusDays, http.StatusBadRequest, "bad_params"},
		{"bc@elimaz.test", source + statusDays + "&basis=la", http.StatusBadRequest, "bad_params"},
		{"bc@elimaz.test", source + statusDays + "&channel=la", http.StatusBadRequest, "bad_params"},
		{"p1@elimaz.test", source + statusDays + "&pageId=" + e.other.String(), http.StatusForbidden, "forbidden"},
		{"don@elimaz.test", matrix + statusDays + "&rowBy=day", http.StatusForbidden, "forbidden"},
		{"don@elimaz.test", source + statusDays, http.StatusForbidden, "forbidden"},
	} {
		expect(t, c.path, e.serve(c.email, c.path), c.status, c.code)
	}
}

// Danh sách và số đếm mở từ một ô, qua HTTP: người có một Page thấy đúng số ở ô; unassigned, noTrafficSource, pageId
// lọc đúng, không cần quyền báo cáo; tham số sai → 400; có reportColumn mà không có quyền báo cáo → 403.
func TestOrderAPI_FromReport(t *testing.T) {
	t.Parallel()
	e := newStatusEnv(t)
	for _, c := range []struct {
		email, query string
		want         int
	}{
		{"bc@elimaz.test", "?reportColumn=confirmed" + statusCellDays, 2},
		{"bc@elimaz.test", "?reportColumn=confirmed&reportColumn=cancel_customer&dateBasis=created" + statusCellDays, 3},
		{"p1@elimaz.test", "?reportColumn=confirmed" + statusCellDays, 1},
		{"bc@elimaz.test", "?reportColumn=confirmed&unassigned=true" + statusCellDays, 1},
		{"bc@elimaz.test", "?reportColumn=confirmed&reportFrom=2026-11-18&reportTo=2026-11-18", 0},
		{"bc@elimaz.test", "?dateBasis=handed_over" + statusCellDays, 0},
		{"don@elimaz.test", "?unassigned=true", 2},
		{"don@elimaz.test", "?noTrafficSource=true", 1},
		{"don@elimaz.test", "?pageId=" + e.page.String(), 2},
	} {
		if n := len(listCodes(t, e.get(c.email, "/orders"+c.query))); n != c.want {
			t.Errorf("danh sách %s của %s: %d đơn, mong %d", c.query, c.email, n, c.want)
		}
		if n := e.get(c.email, "/orders/counts"+c.query)["total"]; fmt.Sprint(n) != fmt.Sprint(c.want) {
			t.Errorf("số đếm %s của %s: %v, mong %d", c.query, c.email, n, c.want)
		}
	}
	for _, c := range []struct {
		email, query string
		status       int
		code         string
	}{
		{"don@elimaz.test", "?reportColumn=new", http.StatusForbidden, "forbidden"},
		{"bc@elimaz.test", "?reportColumn=la", http.StatusBadRequest, "bad_request"},
		{"bc@elimaz.test", "?reportFrom=2026-11-17", http.StatusBadRequest, "invalid_input"},
		{"bc@elimaz.test", "?reportFrom=2026-11-18&reportTo=2026-11-17", http.StatusBadRequest, "invalid_input"},
	} {
		for _, path := range []string{"/orders", "/orders/counts"} {
			expect(t, path+c.query, e.serve(c.email, path+c.query), c.status, c.code)
		}
	}
}
