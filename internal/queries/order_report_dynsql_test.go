package queries_test

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/queries/orderview"
	"elimaz.com.vn/crm/internal/testkit"
)

// reportColumnsSelect tính điều kiện của cả 17 cột và biểu thức cột trên một tổ hợp cột đưa vào bằng VALUES.
func reportColumnsSelect(t *testing.T) string {
	t.Helper()
	out := make([]string, 0, len(orderview.ReportColumns())+1)
	for _, c := range orderview.ReportColumns() {
		cond, err := queries.ReportColumnCond(c)
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, "COALESCE("+cond+", false)")
	}
	expr, err := queries.ReportColumnExpr()
	if err != nil {
		t.Fatal(err)
	}
	return "SELECT " + strings.Join(append(out, expr), ", ") + `
FROM (VALUES ($1::text, $2::text, $3::text, NULLIF($4::text, ''), NULLIF($5::text, ''), $6::boolean))
  AS o (status, pending_reason, packing_status, cancel_reason, cancel_kind, cancelled_via_carrier),
  (VALUES (NULLIF($7::text, ''))) AS s (status)`
}

// Trên mọi tổ hợp cột của đơn và vận đơn: đúng một điều kiện của 17 cột đúng, là cột của orderview.ReportColumnOf, và
// biểu thức cột của ma trận trả đúng cột đó (tính trên VALUES bằng PostgreSQL thật, không cần chèn đơn).
func TestReportColumn_SQLMatchesGo(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	tenant, sql := s.Tenant(t, "A"), reportColumnsSelect(t)
	columns := orderview.ReportColumns()
	rapid.Check(t, func(rt *rapid.T) {
		c := drawOrderColumns(rt)
		var kind orderview.CancelKind
		if c.axes.Status == "cancelled" {
			kind = orderview.CancelKindOf(c.kind, c.reason, c.via)
		}
		want := orderview.ReportColumnOf(c.axes, kind)
		got, expr := make([]bool, len(columns)), ""
		dest := make([]any, 0, len(columns)+1)
		for i := range got {
			dest = append(dest, &got[i])
		}
		if err := tenancy.WithTenant(t.Context(), s.App, tenant, func(tx pgx.Tx) error {
			return tx.QueryRow(t.Context(), sql, c.axes.Status, c.axes.PendingReason, c.axes.PackingStatus, c.reason, c.kind,
				c.via, c.axes.ShipmentStatus).Scan(append(dest, &expr)...)
		}); err != nil {
			rt.Fatal(err)
		}
		if expr != string(want) {
			rt.Fatalf("biểu thức cột %q, ReportColumnOf %q (%+v)", expr, want, c)
		}
		for i, col := range columns {
			if got[i] != (col == want) {
				rt.Fatalf("cột %s: SQL %v, ReportColumnOf %q (%+v)", col, got[i], want, c)
			}
		}
	})
}

// Cột lạ, cơ sở ngày lạ, kỳ chỉ có một đầu → ErrInvalidOrderFilter ngay lúc dựng câu, ở cả danh sách và số đếm; bộ lọc
// đúng dựng được. Không cần database.
func TestOrderReport_BadFilter(t *testing.T) {
	t.Parallel()
	from, to := time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC), time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	for _, c := range []struct {
		name string
		r    queries.OrderReport
		ok   bool
	}{
		{"cột lạ", queries.OrderReport{Columns: []orderview.ReportColumn{"la"}}, false},
		{"cơ sở lạ", queries.OrderReport{Basis: "la", From: from, To: to}, false},
		{"thiếu cuối kỳ", queries.OrderReport{Basis: orderview.DateCreated, From: from}, false},
		{"thiếu đầu kỳ", queries.OrderReport{Basis: orderview.DateCreated, To: to}, false},
		{"đủ", queries.OrderReport{Columns: orderview.ReportColumns(), Basis: orderview.DateDelivered, From: from, To: to}, true},
		{"không lọc ngày", queries.OrderReport{Columns: []orderview.ReportColumn{orderview.ReportNew}}, true},
	} {
		f := queries.OrderFilter{SellerID: uuid.New(), Report: &c.r}
		_, _, listErr := queries.OrderListSQL(f, queries.OrderCursor{}, 50)
		_, _, countErr := queries.OrderCountSQL(f)
		for name, err := range map[string]error{"danh sách": listErr, "số đếm": countErr} {
			if c.ok != (err == nil) || (!c.ok && !errors.Is(err, queries.ErrInvalidOrderFilter)) {
				t.Errorf("%s, %s: lỗi %v", c.name, name, err)
			}
		}
	}
}
