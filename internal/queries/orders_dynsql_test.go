package queries_test

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/queries/orderview"
	"elimaz.com.vn/crm/internal/testkit"
)

// listExplainSeed: tenant A có người bán S, kho MAIN, 20.000 khách và 200.000 đơn (sinh bằng generate_series: trạng
// thái, SĐT người nhận, giờ tạo rải đều, 3 kênh), tenant B 2.000 đơn; ANALYZE. Chạy bằng chủ bảng trong ngữ cảnh từng
// tenant (RLS lọc như ứng dụng). Đơn không có dòng (tổng 0) để trigger tổng tiền đạt. M3 (Task M3-28): mọi đơn
// confirmed, delivered, returned, cancel_requested có một vận đơn hiện hành của hãng fake_a hay fake_b (confirmed rải
// trên creating, awaiting_pickup, shipping, delivery_failed), vận đơn delivered có bút toán phải thu rồi hãng đã thu.
// PR BC-4: vận đơn tạo sau đơn một ngày; đơn delivered, returned có dòng lịch sử giao xong sau đơn ba ngày. PR PQ-5: một
// phần mười số đơn do explainCreator tạo.
func listExplainSeed(a, b, seller uuid.UUID) testkit.Seed {
	q := []string{
		"SET ROLE crm_owner",
		fmt.Sprintf("INSERT INTO platform.tenants (id, name) VALUES ('%s', 'A'), ('%s', 'B')", a, b),
	}
	for _, c := range []struct {
		tenant, seller uuid.UUID
		customers      int
		orders         int
	}{{a, seller, 20000, 200000}, {b, testkit.FixedUUID("order-list-explain/seller-B"), 200, 2000}} {
		q = append(q,
			fmt.Sprintf("SELECT set_config('app.tenant_id', '%s', false)", c.tenant),
			fmt.Sprintf(`INSERT INTO catalog.sellers (id, tenant_id, code, name, kind)
				VALUES ('%s', current_setting('app.tenant_id')::uuid, 'ELIMAZ', 'Elimaz', 'own')`, c.seller),
			fmt.Sprintf(`INSERT INTO inventory.warehouses (tenant_id, operated_by_seller_id, code, name)
				VALUES (current_setting('app.tenant_id')::uuid, '%s', 'MAIN', 'Kho chính')`, c.seller),
			fmt.Sprintf(`INSERT INTO customer.customers (tenant_id, full_name, name_search)
				SELECT current_setting('app.tenant_id')::uuid, 'khach ' || g, 'khach ' || g
				FROM generate_series(1, %d) AS g`, c.customers),
			fmt.Sprintf(`INSERT INTO ord.orders (tenant_id, seller_id, code, customer_id, channel, idempotency_key, status,
					pending_reason, packing_status, ship_address, subtotal, cod_amount, grand_total, warehouse_id,
					ship_phone, ship_phone_reversed, created_at, confirmed_at, created_by)
				SELECT current_setting('app.tenant_id')::uuid, '%[1]s', 'DH' || lpad((g + %[3]d)::text, 7, '0'),
				       cs.ids[1 + g %% %[4]d], (ARRAY['manual','facebook','web'])[1 + g %% 3], gen_random_uuid(), st.s,
				       CASE WHEN st.s = 'new' AND g %% 5 = 0 THEN 'awaiting_customer' ELSE '' END, 'none', '{}', 0, 0, 0,
				       w.id, '+849' || lpad(g::text, 8, '0'), reverse('849' || lpad(g::text, 8, '0')),
				       timestamptz '2026-01-01' + g * interval '1 minute',
				       CASE WHEN st.s IN ('confirmed','delivered') THEN timestamptz '2026-01-01' END,
				       CASE WHEN g %% 10 = 3 THEN '%[5]s'::uuid END
				FROM generate_series(1, %[2]d) AS g
				CROSS JOIN (SELECT array_agg(id ORDER BY id) AS ids FROM customer.customers) AS cs
				CROSS JOIN (SELECT id FROM inventory.warehouses WHERE code = 'MAIN') AS w
				CROSS JOIN LATERAL (SELECT (ARRAY['new','confirmed','confirmed','delivered','delivered','delivered',
				       'cancelled','returned','cancel_requested','confirmed'])[1 + g %% 10] AS s) AS st`,
				c.seller, c.orders, map[bool]int{true: 0, false: 5000000}[c.tenant == a], c.customers, explainCreator()),
			fmt.Sprintf(`INSERT INTO fulfillment.carrier_accounts (tenant_id, seller_id, carrier_key, name, external_account_ref,
					warehouse_id)
				SELECT current_setting('app.tenant_id')::uuid, '%s', k, 'Hãng ' || k, 'explain:' || k, w.id
				FROM unnest(ARRAY['fake_a', 'fake_b']) AS k
				CROSS JOIN (SELECT id FROM inventory.warehouses WHERE code = 'MAIN') AS w`, c.seller),
			`INSERT INTO fulfillment.shipments (tenant_id, seller_id, code, order_id, carrier_key, carrier_account_id,
					tracking_code, status, cod_amount, created_at)
				SELECT o.tenant_id, o.seller_id, 'E261101' || lpad((n % 1000000)::text, 6, '0'), o.id, acc.carrier_key, acc.id,
				       CASE WHEN st.s = 'creating' THEN NULL ELSE 'T' || n END, st.s, 0,
				       o.created_at + interval '1 day'
				FROM (SELECT o.*, substr(o.code, 3)::int AS n FROM ord.orders AS o
				      WHERE o.status IN ('confirmed', 'delivered', 'returned', 'cancel_requested')) AS o
				JOIN fulfillment.carrier_accounts AS acc
				  ON acc.carrier_key = (ARRAY['fake_a', 'fake_b'])[1 + o.n % 2]
				CROSS JOIN LATERAL (SELECT CASE o.status
				       WHEN 'confirmed' THEN (ARRAY['creating', 'awaiting_pickup', 'shipping', 'delivery_failed'])[1 + (o.n / 2) % 4]
				       WHEN 'delivered' THEN 'delivered' WHEN 'returned' THEN 'returned'
				       ELSE 'awaiting_pickup' END AS s) AS st`,
			`INSERT INTO ord.order_status_history (tenant_id, order_id, from_status, to_status, actor_type, occurred_at, recorded_at)
				SELECT tenant_id, id, 'confirmed', 'delivered', 'system', created_at + interval '3 days', created_at + interval '3 days'
				FROM ord.orders WHERE status IN ('delivered', 'returned')`,
			`UPDATE ord.orders AS o SET current_shipment_id = s.id FROM fulfillment.shipments AS s WHERE s.order_id = o.id`,
			`WITH t AS (
				INSERT INTO cash.cod_transfers (tenant_id, shipment_id, kind, idempotency_key, actor_type)
				SELECT tenant_id, id, k.kind, k.kind || ':' || id, 'system'
				FROM fulfillment.shipments CROSS JOIN unnest(ARRAY['expected', 'collected']) AS k (kind)
				WHERE status = 'delivered'
				RETURNING tenant_id, id, shipment_id, kind)
			INSERT INTO cash.cod_ledger_entries (tenant_id, transfer_id, account, amount, shipment_id)
			SELECT t.tenant_id, t.id, x.account, x.amount, t.shipment_id
			FROM t CROSS JOIN LATERAL (VALUES
				(CASE t.kind WHEN 'expected' THEN 'to_collect' ELSE 'carrier_holding' END, 100000::bigint),
				(CASE t.kind WHEN 'expected' THEN 'sales_clearing' ELSE 'to_collect' END, -100000::bigint)) AS x (account, amount)`,
		)
	}
	return testkit.Seed{Name: "order-list-explain", SQL: append(q,
		"ANALYZE ord.orders, customer.customers, ord.order_items, ord.order_status_history, fulfillment.shipments, "+
			"cash.cod_transfers, cash.cod_ledger_entries")}
}

func explainCreator() uuid.UUID { return testkit.FixedUUID("order-list-explain/creator") }

// limitedViews: giới hạn xem đơn theo người tạo, có và không có số ngày (PR PQ-5); lastDays là 7 ngày cuối của dữ liệu.
func limitedViews() (all, lastDays queries.OrderView) {
	by, since := explainCreator(), time.Date(2026, 5, 12, 17, 0, 0, 0, time.UTC)
	return queries.OrderView{CreatedBy: &by}, queries.OrderView{CreatedBy: &by, Since: &since}
}

// listExplainFixture lấy database thử có dữ liệu của listExplainSeed (dựng một lần làm database mẫu) và kiểm số đơn
// của A; trả pool crm_app, tenant A, người bán của A, một khách của A.
func listExplainFixture(t *testing.T) (app *db.DB, a, seller, cust uuid.UUID) {
	t.Helper()
	a, b := testkit.FixedUUID("order-list-explain/A"), testkit.FixedUUID("order-list-explain/B")
	seller = testkit.FixedUUID("order-list-explain/seller")
	s := testkit.OpenStaffSeeded(t, listExplainSeed(a, b, seller))
	app = s.App
	var n, shipped, shipping, holding int
	s.Exec(t, a, func(tx pgx.Tx) error {
		if err := tx.QueryRow(t.Context(), "SELECT count(*) FROM ord.orders").Scan(&n); err != nil {
			return err //nolint:wrapcheck // test
		}
		if err := tx.QueryRow(t.Context(), `SELECT count(*) FILTER (WHERE o.current_shipment_id IS NOT NULL),
				count(*) FILTER (WHERE s.status = 'shipping'),
				(SELECT count(*) FROM cash.shipment_cod_v WHERE carrier_holding > 0)
			FROM ord.orders AS o LEFT JOIN fulfillment.shipments AS s ON s.id = o.current_shipment_id`).
			Scan(&shipped, &shipping, &holding); err != nil {
			return err //nolint:wrapcheck // test
		}
		return tx.QueryRow(t.Context(), "SELECT customer_id FROM ord.orders WHERE code = 'DH0000042'").Scan(&cust)
	})
	if n != 200000 || shipped != 160000 || shipping != 15000 || holding != 60000 {
		t.Fatalf("đơn của A: %d (muốn 200.000), có vận đơn %d (160.000), đang chuyển %d (15.000), hãng giữ COD %d (60.000)",
			n, shipped, shipping, holding)
	}
	return app, a, seller, cust
}

// Kế hoạch câu danh sách đơn bằng crm_app trong ngữ cảnh tenant (200.000 đơn): mặc định, lọc trạng thái, lọc nhãn, lọc
// khách (cả nhóm), đuôi SĐT, SĐT đủ, mã đơn, trang sau; M3: lọc trạng thái vận đơn, hãng, COD, nhãn vận đơn → không Seq
// Scan trên ord.orders hay fulfillment.shipments.
func TestOrderListPlans(t *testing.T) {
	app, a, seller, cust := listExplainFixture(t)
	mid := queries.OrderCursor{CreatedAt: time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC), ID: uuid.Max}
	variant := uuid.New()
	own, ownDays := limitedViews()
	cell := func(basis orderview.DateBasis, col orderview.ReportColumn) queries.OrderFilter {
		return queries.OrderFilter{Report: &queries.OrderReport{
			Columns: []orderview.ReportColumn{col}, Basis: basis,
			From: time.Date(2026, 2, 28, 17, 0, 0, 0, time.UTC), To: time.Date(2026, 3, 31, 17, 0, 0, 0, time.UTC),
		}}
	}
	cases := []struct {
		name   string
		f      queries.OrderFilter
		cursor queries.OrderCursor
	}{
		{"mặc định", queries.OrderFilter{}, queries.OrderCursor{}},
		{"mặc định trang sau", queries.OrderFilter{}, mid},
		{"lọc trạng thái", queries.OrderFilter{Statuses: []string{"new"}}, queries.OrderCursor{}},
		{"lọc nhãn chờ khách", queries.OrderFilter{Labels: []orderview.LabelKey{orderview.LabelAwaitingCustomer}}, queries.OrderCursor{}},
		{"lọc khách", queries.OrderFilter{Search: queries.OrderSearch{CustomerRoots: []uuid.UUID{cust}}}, queries.OrderCursor{}},
		{"đuôi SĐT", queries.OrderFilter{Search: queries.OrderSearch{PhoneTail: "8765"}}, queries.OrderCursor{}},
		{"SĐT đủ", queries.OrderFilter{Search: queries.OrderSearch{Phone: "+84900012345"}}, queries.OrderCursor{}},
		{"mã đơn", queries.OrderFilter{Search: queries.OrderSearch{Code: "DH0000042"}}, queries.OrderCursor{}},
		{"vận đơn đang chuyển", queries.OrderFilter{ShipmentStatuses: []string{"shipping"}}, queries.OrderCursor{}},
		{"vận đơn đang chuyển trang sau", queries.OrderFilter{ShipmentStatuses: []string{"shipping"}}, mid},
		{"hãng fake_b", queries.OrderFilter{CarrierKey: "fake_b"}, queries.OrderCursor{}},
		{"COD hãng đang giữ", queries.OrderFilter{CODState: queries.CODHolding}, queries.OrderCursor{}},
		{"nhãn đang chuyển", queries.OrderFilter{Labels: []orderview.LabelKey{orderview.LabelShipping}}, queries.OrderCursor{}},
		{"nhãn đang gửi hãng", queries.OrderFilter{Labels: []orderview.LabelKey{orderview.LabelSending}}, queries.OrderCursor{}},
		// PR 4 của plan đơn hàng máy chủ: lọc theo sản phẩm, theo mã vận đơn (vận đơn đã tra sẵn).
		{"lọc sản phẩm", queries.OrderFilter{VariantID: &variant}, queries.OrderCursor{}},
		{"lọc sản phẩm trang sau", queries.OrderFilter{VariantID: &variant}, mid},
		{"các đơn theo khóa chính", queries.OrderFilter{IDs: []uuid.UUID{uuid.New(), uuid.New()}}, queries.OrderCursor{}},
		{"lọc mã vận đơn", queries.WithTrackingShipments(queries.OrderFilter{}, "TR123", []uuid.UUID{uuid.New(), uuid.New()}), queries.OrderCursor{}},
		// PR BC-4: danh sách mở từ một ô báo cáo trạng thái, kỳ 31 ngày.
		{"ô báo cáo, ngày tạo", cell(orderview.DateCreated, orderview.ReportShipping), queries.OrderCursor{}},
		{"ô báo cáo, ngày gửi hãng", cell(orderview.DateHandedOver, orderview.ReportShipping), queries.OrderCursor{}},
		{"ô báo cáo, ngày giao", cell(orderview.DateDelivered, orderview.ReportDelivered), queries.OrderCursor{}},
		{"lọc mã vận đơn không khớp", queries.WithTrackingShipments(queries.OrderFilter{}, "TR123", nil), queries.OrderCursor{}},
		{"giới hạn đơn mình tạo", queries.OrderFilter{View: own}, queries.OrderCursor{}},
		{"giới hạn đơn mình tạo 7 ngày", queries.OrderFilter{View: ownDays}, queries.OrderCursor{}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			c.f.SellerID = seller
			sql, args, err := queries.OrderListSQL(c.f, c.cursor, 50)
			if err != nil {
				t.Fatal(err)
			}
			requireNoBigSeqScan(t, app, a, sql, args...)
			if c.f.Report != nil {
				requireFullPage(t, app, a, c.f)
			}
		})
	}
}

// requireFullPage: bộ lọc f có dữ liệu cho cả một trang, nên kế hoạch vừa kiểm chạy trên dữ liệu thật của kỳ.
func requireFullPage(t *testing.T, app *db.DB, tenant uuid.UUID, f queries.OrderFilter) {
	t.Helper()
	if err := tenancy.WithTenant(t.Context(), app, tenant, func(tx pgx.Tx) error {
		rows, _, err := queries.OrderList(t.Context(), tx, f, queries.OrderCursor{}, 50)
		if len(rows) != 50 {
			t.Errorf("dữ liệu mẫu có %d đơn trong trang đầu, mong 50", len(rows))
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
}

// requireNoBigSeqScan: sql không Seq Scan trên ord.orders hay fulfillment.shipments; đỏ thì in cả kế hoạch, vì máy thử
// cục bộ không có dữ liệu này.
func requireNoBigSeqScan(t *testing.T, app *db.DB, tenant uuid.UUID, sql string, args ...any) {
	t.Helper()
	seq := seqScans(t, app, tenant, sql, args...)
	if !slices.Contains(seq, "orders") && !slices.Contains(seq, "shipments") {
		return
	}
	var plan []string
	if err := tenancy.WithTenant(t.Context(), app, tenant, func(tx pgx.Tx) error {
		rows, err := tx.Query(t.Context(), "EXPLAIN (ANALYZE) "+sql, args...)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		plan, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Errorf("đọc kế hoạch để in: %v", err)
	}
	t.Errorf("kế hoạch Seq Scan trên ord.orders hay fulfillment.shipments (bảng Seq Scan: %v)\n%s", seq, strings.Join(plan, "\n"))
}

// seqScans chạy EXPLAIN (ANALYZE, FORMAT JSON) của sql bằng crm_app trong ngữ cảnh tenant và trả tên mọi bảng bị Seq
// Scan. testkit.ExplainAsApp chỉ trả loại nút; ở đây cần tên bảng vì ord.order_items của dữ liệu mẫu rỗng (Seq Scan
// bảng rỗng là đúng) còn tiêu chí là không Seq Scan trên ord.orders.
func seqScans(t *testing.T, app *db.DB, tenant uuid.UUID, sql string, args ...any) []string {
	t.Helper()
	var raw []byte
	if err := tenancy.WithTenant(t.Context(), app, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "EXPLAIN (ANALYZE, FORMAT JSON, COSTS OFF, TIMING OFF) "+sql, args...).Scan(&raw)
	}); err != nil {
		t.Fatalf("EXPLAIN: %v", err)
	}
	var top []struct {
		Plan explainNode `json:"Plan"`
	}
	if err := json.Unmarshal(raw, &top); err != nil {
		t.Fatal(err)
	}
	var out []string
	var walk func(n explainNode)
	walk = func(n explainNode) {
		if n.NodeType == "Seq Scan" {
			out = append(out, n.Relation)
		}
		for _, c := range n.Plans {
			walk(c)
		}
	}
	for _, p := range top {
		walk(p.Plan)
	}
	return out
}

type explainNode struct {
	NodeType string        `json:"Node Type"`
	Relation string        `json:"Relation Name"`
	Plans    []explainNode `json:"Plans"`
}

// Kế hoạch của số đếm theo nhãn, bán 30 ngày, ảnh món (Task 576) trên 200.000 đơn: không Seq Scan ord.orders,
// fulfillment.shipments khi có kỳ (màn đơn luôn gửi kỳ, mặc định 7 ngày) hay chỉ các trạng thái đang xử lý (Việc cần
// làm); bán 30 ngày đọc đơn theo người bán + ngày; ảnh món chỉ đọc dòng của các đơn trong trang.
func TestOrderCountPlans(t *testing.T) {
	app, a, seller, _ := listExplainFixture(t)
	variant := uuid.New()
	_, ownDays := limitedViews()
	from, to := time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC), time.Date(2026, 3, 8, 0, 0, 0, 0, time.UTC)
	count := func(f queries.OrderFilter) (string, []any) {
		f.SellerID = seller
		sql, args, err := queries.OrderCountSQL(f)
		if err != nil {
			t.Fatal(err)
		}
		return sql, args
	}
	type plan struct {
		name string
		sql  string
		args []any
	}
	var cases []plan
	for _, c := range []struct {
		name string
		f    queries.OrderFilter
	}{
		{"đếm 7 ngày", queries.OrderFilter{CreatedFrom: &from, CreatedTo: &to}},
		{"đếm 7 ngày, giới hạn đơn mình tạo", queries.OrderFilter{View: ownDays}},
		{"đếm 7 ngày, kênh web", queries.OrderFilter{CreatedFrom: &from, CreatedTo: &to, Channels: []string{"web"}}},
		{"đếm việc chờ (mới)", queries.OrderFilter{Statuses: []string{"new"}}},
		{"đếm đuôi SĐT", queries.OrderFilter{Search: queries.OrderSearch{PhoneTail: "8765"}}},
		{"đếm 7 ngày, lọc sản phẩm", queries.OrderFilter{CreatedFrom: &from, CreatedTo: &to, VariantID: &variant}},
		{"đếm 7 ngày, hãng fake_b", queries.OrderFilter{CreatedFrom: &from, CreatedTo: &to, CarrierKey: "fake_b"}},
		{"đếm ô báo cáo, ngày gửi hãng", queries.OrderFilter{Report: &queries.OrderReport{Basis: orderview.DateHandedOver, From: from, To: to}}},
		{"đếm theo mã vận đơn", queries.WithTrackingShipments(queries.OrderFilter{}, "TR123", []uuid.UUID{uuid.New()})},
	} {
		sql, args := count(c.f)
		cases = append(cases, plan{c.name, sql, args})
	}
	cases = append(cases,
		plan{"bán 30 ngày", queries.ProductSold30SQL, []any{seller, from, from.Add(queries.SoldWindow), []uuid.UUID{uuid.New()}}},
		plan{"dòng sản phẩm của trang", queries.OrderLineRowsSQL, []any{seller, []uuid.UUID{uuid.New(), uuid.New()}, queries.MaxListLines}},
		plan{"ảnh dòng chi tiết đơn", queries.OrderItemImagesSQL, []any{seller, uuid.New()}},
		plan{"khối lượng dòng chi tiết đơn", queries.OrderItemWeightsSQL, []any{seller, uuid.New()}},
	)
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			requireNoBigSeqScan(t, app, a, c.sql, c.args...)
		})
	}
}
