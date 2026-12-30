package reporting

import (
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// issue là phần hàng đã xuất của một dòng đơn (vị trí pos, từ 1): qty cái giao xong ở Giá vốn cost, và partQty cái giao ở lần
// giao một phần với Giá vốn partCost. Giá nil: mã chưa có Giá vốn lúc giao.
type issue struct {
	pos, qty, partQty int
	cost, partCost    *int64
}

// issue ghi giữ hàng và sổ của đơn như inventory ghi lúc giao xong (MarkConsumed, ConsumePartial), để view
// inventory.order_item_costs_v có dòng.
func (e setEnv) issue(t testing.TB, order uuid.UUID, lines ...issue) {
	t.Helper()
	for _, l := range lines {
		e.st.ExecSQL(t, e.tenant, `INSERT INTO inventory.stock_balances (tenant_id, variant_id, warehouse_id, seller_id)
			SELECT i.tenant_id, i.variant_id, o.warehouse_id, i.seller_id
			FROM ord.orders o JOIN ord.order_items i ON i.order_id = o.id
			WHERE o.id = $1 AND i.position = $2 ON CONFLICT DO NOTHING`, order, l.pos)
		state := "consumed"
		if l.qty == 0 { // giao một phần, phần còn lại đã quay về kho
			state = "released"
		}
		e.st.ExecSQL(t, e.tenant, `INSERT INTO inventory.stock_reservations (tenant_id, order_item_id, variant_id, warehouse_id,
				quantity, state, unit_cost, partial_unit_cost)
			SELECT i.tenant_id, i.id, i.variant_id, o.warehouse_id, $3::int, $4::text, $5::bigint, $6::bigint
			FROM ord.orders o JOIN ord.order_items i ON i.order_id = o.id
			WHERE o.id = $1 AND i.position = $2`, order, l.pos, max(l.qty, 1), state, l.cost, l.partCost)
		if l.partQty == 0 {
			continue
		}
		e.st.ExecSQL(t, e.tenant, `INSERT INTO inventory.stock_ledger (tenant_id, variant_id, warehouse_id, bucket, delta, doc_type,
				doc_id, step, actor_type)
			SELECT r.tenant_id, r.variant_id, r.warehouse_id, 'on_hand', -$3::int, 'order', r.id, 'consume_partial', 'system'
			FROM inventory.stock_reservations r JOIN ord.order_items i ON i.id = r.order_item_id
			WHERE i.order_id = $1 AND i.position = $2`, order, l.pos, l.partQty)
	}
}

// salesLines đọc CTE sales_lines của kỳ, mỗi dòng "ngày qty gross discount cost missing", theo ngày rồi số lượng.
func (e setEnv) salesLines(t *testing.T, s DataScope, from, to string) string {
	t.Helper()
	b := &sqlBuilder{}
	q := "WITH " + salesLinesSQL(s, mustPeriod(t, from, to), nil, b) + `
		SELECT format('%s %s %s %s %s %s', day, qty, gross, discount, coalesce(cost::text, 'trống'), missing_cost) FROM ` +
		salesLinesName + " ORDER BY day, qty DESC, gross"
	var out []string
	e.st.Exec(t, e.tenant, func(tx pgx.Tx) error {
		rows, err := tx.Query(t.Context(), q, b.args...)
		if err != nil {
			return fmt.Errorf("đọc dòng bán: %w", err)
		}
		out, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err //nolint:wrapcheck // Exec báo lỗi kèm ngữ cảnh
	})
	return strings.Join(out, "; ")
}

// Hợp đồng của sales_lines (BC-3 đọc thẳng): đúng tên, thứ tự, kiểu cột; dòng bán số dương, dòng khách trả số âm; người
// thiếu quyền giá thì cost trống, missing_cost 0.
func TestSalesLines_Contract(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	v := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S")
	got := novAt(18, 9, 0, 0)
	o := e.seed.Order(reportseed.OrderSpec{
		Items: []reportseed.Item{{Variant: v, Qty: 2, Price: 300_000}}, Discount: 60_000,
		History: stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered"),
		Returns: []reportseed.ReturnSpec{{
			Kind: "customer_return", Status: "restocked", CreatedAt: got, ReceivedAt: &got,
			Lines: []reportseed.ReturnLine{{Qty: 1, Sellable: 1, Refund: 270_000}},
		}},
	})
	e.issue(t, o, issue{pos: 1, qty: 2, cost: new(int64(150_000))})
	const want = "2026-11-17 2 600000 60000 300000 0; 2026-11-18 -1 -300000 -30000 -150000 0"
	if lines := e.salesLines(t, e.all, "2026-11-17", "2026-11-18"); lines != want {
		t.Errorf("dòng bán %q, mong %q", lines, want)
	}
	blind := e.all
	blind.CostRead = false
	const noCost = "2026-11-17 2 600000 60000 trống 0; 2026-11-18 -1 -300000 -30000 trống 0"
	if lines := e.salesLines(t, blind, "2026-11-17", "2026-11-18"); lines != noCost {
		t.Errorf("thiếu quyền giá: %q, mong %q", lines, noCost)
	}

	b := &sqlBuilder{}
	q := "WITH " + salesLinesSQL(e.all, mustPeriod(t, "2026-11-17", "2026-11-18"), nil, b) + " SELECT * FROM " + salesLinesName
	var cols []string
	e.st.Exec(t, e.tenant, func(tx pgx.Tx) error {
		rows, err := tx.Query(t.Context(), q, b.args...)
		if err != nil {
			return fmt.Errorf("đọc cột: %w", err)
		}
		cols = nil
		for _, f := range rows.FieldDescriptions() {
			typ, _ := tx.Conn().TypeMap().TypeForOID(f.DataTypeOID)
			cols = append(cols, f.Name+" "+typ.Name)
		}
		rows.Close()
		return rows.Err()
	})
	const wantCols = "day text, order_id uuid, order_item_id uuid, variant_id uuid, warehouse_id uuid, qty int8, gross int8, " +
		"discount int8, cost int8, missing_cost int8, return_id uuid"
	if s := strings.Join(cols, ", "); s != wantCols {
		t.Errorf("cột %q, mong %q", s, wantCols)
	}
}

// bulkIssues cho mọi đơn Thành công của newBulkEnv: giữ hàng consumed có giá vốn và một dòng sổ consume_partial; mỗi đơn
// một phiếu khách trả đã nhận một ngày sau, và một phiếu giao một phần đã hủy (chỉ để bảng phiếu có cỡ thật); rồi ANALYZE.
func (e setEnv) bulkIssues(t *testing.T) {
	t.Helper()
	e.st.Exec(t, e.tenant, func(tx pgx.Tx) error {
		for _, q := range []string{
			`SET LOCAL statement_timeout = 0`,
			`INSERT INTO inventory.stock_balances (tenant_id, variant_id, warehouse_id, seller_id)
				SELECT v.tenant_id, v.id, w.id, v.seller_id FROM catalog.variants v, inventory.warehouses w ON CONFLICT DO NOTHING`,
			`INSERT INTO inventory.stock_reservations (tenant_id, order_item_id, variant_id, warehouse_id, quantity, state,
					unit_cost, partial_unit_cost)
				SELECT i.tenant_id, i.id, i.variant_id, o.warehouse_id, i.quantity, 'consumed', 70000, 60000
				FROM ord.orders o JOIN ord.order_items i ON i.order_id = o.id WHERE o.status = 'delivered'`,
			`INSERT INTO inventory.stock_ledger (tenant_id, variant_id, warehouse_id, bucket, delta, doc_type, doc_id, step, actor_type)
				SELECT r.tenant_id, r.variant_id, r.warehouse_id, 'on_hand', -1, 'order', r.id, 'consume_partial', 'system'
				FROM inventory.stock_reservations r`,
			`INSERT INTO ord.returns (tenant_id, code, order_id, kind, status, received_at, return_fee)
				SELECT h.tenant_id, 'TH9' || lpad(row_number() OVER ()::text, 9, '0'), h.order_id, k.kind, k.status,
					h.occurred_at + interval '1 day', (CASE WHEN k.kind = 'customer_return' THEN 1000 ELSE 0 END)
				FROM ord.order_status_history h
				CROSS JOIN (VALUES ('customer_return', 'restocked'), ('partial_delivery', 'cancelled')) k (kind, status)
				WHERE h.to_status = 'delivered'`,
			`INSERT INTO ord.return_items (tenant_id, return_id, order_item_id, quantity, condition, refund_amount, sellable_qty)
				SELECT r.tenant_id, r.id, i.id, 1, 'sellable', 0, 1
				FROM ord.returns r JOIN ord.order_items i ON i.order_id = r.order_id`,
		} {
			if _, err := tx.Exec(t.Context(), q); err != nil {
				return fmt.Errorf("%.60s: %w", q, err)
			}
		}
		return nil
	})
	if _, err := e.st.Owner.Pool.Exec(t.Context(),
		"ANALYZE inventory.stock_reservations, inventory.stock_ledger, ord.returns, ord.return_items"); err != nil {
		t.Fatal(err)
	}
}

// EXPLAIN bằng crm_app (thiết lập của TxReport) của kỳ 31 ngày trên 100.000 đơn, có giữ hàng, sổ, phiếu trả: không Seq
// Scan. Dòng bán đi từ mốc giao trong kỳ (order_status_history_report) rồi tra từng đơn, từng dòng, từng giá vốn theo khóa;
// dòng trả đi từ returns_received.
func TestSalesLines_ExplainNoSeqScan(t *testing.T) {
	t.Parallel()
	e := newBulkEnv(t)
	e.bulkIssues(t)
	report := reportDB(t, e)
	onePage := DataScope{TenantID: e.tenant, SellerID: e.all.SellerID, PageIDs: e.seed.Pages()[:1]}
	for _, c := range []struct {
		name  string
		s     DataScope
		by    string
		house []uuid.UUID
	}{
		{"theo ngày, có giá vốn", e.all, RowByDay, nil},
		{"theo tháng, lọc kho", e.all, RowByMonth, []uuid.UUID{uuid.New()}},
		{"một Page, không giá vốn", onePage, RowByDay, nil},
	} {
		b := &sqlBuilder{}
		q, err := revenueSQL(c.s, RevenueParams{Period: mustPeriod(t, "2026-03-01", "2026-03-31"), GroupBy: c.by, WarehouseIDs: c.house}, b)
		explainNoSeqScanOn(t, report, e.tenant, c.name, q, err, b.args)
	}
}
