package cash_test

import (
	"encoding/json"
	"math/rand/v2"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// m3BigTables là bảng lớn của M3 (tên không schema): kế hoạch câu danh sách không được quét cả bảng (Seq Scan) trên các
// bảng này.
func m3BigTables() []string {
	return []string{"orders", "shipments", "cod_transfers", "cod_ledger_entries", "cod_statement_lines", "callback_tasks"}
}

// Kế hoạch câu danh sách của M3 trên dữ liệu giả lớn (kế hoạch M3, Task M3-48): 320.000 đơn, khoảng 200.000 vận đơn
// (reportseed.Bulk), hơn 1.000.000 dòng sổ COD (dự kiến, đã thu cho vận đơn đã giao, hoàn cho vận đơn hoàn, đã trả cho
// 90% vận đơn đã giao), 100 bảng kê đã chốt mỗi bảng 1.000 dòng, 100.000 việc gọi lại đã xong và vài việc mở. Mỗi câu chạy
// EXPLAIN ANALYZE bằng crm_app trong ngữ cảnh tenant: không Seq Scan trên bảng lớn (m3BigTables). Câu danh sách đơn có
// bộ lọc vận đơn: TestOrderListPlans (internal/queries); đơn kẹt, cần xem: TestStuck_PlanUsesIndexes (fulfillment); giữ
// hàng quá hạn: TestAgedReservations_Plan (inventory).
func TestM3ListPlans_Large(t *testing.T) {
	// Không t.Parallel: nạp dữ liệu lớn chiếm database chung của máy test; chạy riêng để không làm chậm test khác của gói
	// (và không bị chúng làm quá hạn câu lệnh).
	st := testkit.OpenStaff(t)
	tenant := st.Tenant(t, "A")
	seed := reportseed.New(t, st.Owner, tenant)
	from := time.Now().UTC().AddDate(0, -6, 0)
	rnd := rand.New(rand.NewPCG(48, 139)) //nolint:gosec // G404: dữ liệu thử lặp lại được
	for range 8 {                         // 8 lô × 40.000 đơn: mỗi câu chèn dưới hạn 30 s của pool cả khi máy test bận
		seed.Bulk(40_000, rnd, from, time.Now().UTC().AddDate(0, 0, -20))
	}
	seedM3Money(t, st, tenant, 100)
	var entries int
	ownerTx(t, st, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT count(*) FROM cash.cod_ledger_entries`).Scan(&entries)
	})
	if entries < 1_000_000 {
		t.Fatalf("sổ COD có %d dòng, muốn ≥ 1.000.000", entries)
	}

	statement, account := uuid.Nil, uuid.Nil
	ownerTx(t, st, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT id, carrier_account_id FROM cash.cod_statements LIMIT 1`).Scan(&statement, &account)
	})
	cases := []struct {
		name, file, query string
		args              []any
	}{
		{"lệch đối soát", "cash/lists", "listDiscrepancies", []any{seed.Own(), nil, nil, nil, int32(51)}},
		{"lệch đối soát trang sau", "cash/lists", "listDiscrepancies", []any{seed.Own(), nil, nil, uuid.Max, int32(51)}},
		{"quá hạn chưa có tiền", "cash/lists", "listOverdue", []any{seed.Own(), time.Now().AddDate(0, 0, -7), nil, nil, int32(51)}},
		{"quá hạn trang sau", "cash/lists", "listOverdue", []any{seed.Own(), time.Now().AddDate(0, 0, -7), nil, uuid.Nil, int32(51)}},
		{"bảng kê", "cash/statements", "listStatements", []any{seed.Own(), nil, nil, nil, nil, nil, nil, nil, nil, int32(51)}},
		{"bảng kê theo tài khoản", "cash/statements", "listStatements", []any{seed.Own(), "confirmed", account, nil, nil, nil, nil, nil, nil, int32(51)}},
		{"bảng kê theo ngày tạo", "cash/statements", "listStatements", []any{seed.Own(), nil, nil, time.Now().AddDate(0, -1, 0), time.Now(), nil, nil, nil, nil, int32(51)}},
		{"bảng kê theo mã vận đơn", "cash/statements", "listStatements", []any{seed.Own(), nil, nil, nil, nil, "fk00", nil, nil, nil, int32(51)}},
		{"bảng kê theo mã đơn", "cash/statements", "listStatements", []any{seed.Own(), nil, nil, nil, nil, nil, "DH-KHONG-CO", nil, nil, int32(51)}},
		{"bảng kê theo đuôi ID", "cash/statements", "listStatements", []any{seed.Own(), nil, nil, nil, nil, nil, nil, "abcdef12", nil, int32(51)}},
		{"dòng bảng kê", "cash/statements", "listStatementLines", []any{statement, nil, nil, int32(0), int32(51)}},
		{"dòng bảng kê lệch", "cash/statements", "listStatementLines", []any{statement, "amount_mismatch", nil, int32(0), int32(51)}},
		{"dòng bảng kê theo mã vận đơn", "cash/statements", "listStatementLines", []any{statement, nil, "FK00", int32(0), int32(51)}},
		{"nghĩa vụ hoàn", "cash/refunds", "listRefundObligations", []any{seed.Own(), "open", nil, nil, int32(51)}},
		{"nghĩa vụ hoàn theo đơn", "cash/refunds", "listRefundObligations", []any{seed.Own(), nil, uuid.New(), nil, int32(51)}},
		{"gọi lại mở", "fulfillment/callbacks", "listCallbackTasks", []any{[]string{"open", "in_progress"}, seed.Own(), nil, nil, nil, nil, int32(51)}},
		{"gọi lại tới hạn", "fulfillment/callbacks", "listCallbackTasks", []any{[]string{"open"}, seed.Own(), time.Now(), nil, nil, nil, int32(51)}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			module, base, _ := strings.Cut(c.file, "/")
			sql := testkit.StoreQuery(t, "../"+module+"/internal/store/"+base+".sql.go", c.query)
			seq, ms, err := testkit.SeqScanTables(t.Context(), st.App, tenant, m3BigTables(), sql, c.args...)
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("%s: %.1f ms", c.query, ms)
			if len(seq) > 0 {
				t.Errorf("%s: Seq Scan trên bảng lớn %v", c.query, seq)
			}
		})
	}
	requireOpenRemainderReadsFlagged(t, st, tenant, seed.Own(), 0)
}

// Task 613 (việc sau của Task 139: "Lệch đối soát" vẫn 190–800 ms): nhánh "phần còn mở" của ListDiscrepancies chỉ đọc
// số dư của vận đơn đã có lần trả, không duyệt mọi vận đơn hãng còn giữ tiền (~10% vận đơn đã giao, phần lớn chưa trả
// lần nào) để tìm vài vận đơn trả thiếu. Task 627: index một phần has_remitted không đủ — trên bảng số dư nhỏ PostgreSQL
// có lúc chọn Seq Scan cả cash.cod_open_holdings (đọc 1.021 dòng, test đỏ chập chờn); nay nhánh đọc bảng riêng
// cash.cod_open_remainders (chỉ vận đơn đã có lần trả), mọi kế hoạch đều chỉ đọc các dòng đó. Dữ liệu vừa: 20.000 đơn, 5
// bảng kê; 3 vận đơn còn giữ tiền được trả một phần → đúng 3 mục "phần còn mở".
func TestListDiscrepancies_OpenRemainderReadsFlagged(t *testing.T) {
	st := testkit.OpenStaff(t)
	tenant := st.Tenant(t, "A")
	seed := reportseed.New(t, st.Owner, tenant)
	rnd := rand.New(rand.NewPCG(613, 139)) //nolint:gosec // G404: dữ liệu thử lặp lại được
	seed.Bulk(20_000, rnd, time.Now().UTC().AddDate(0, -6, 0), time.Now().UTC().AddDate(0, 0, -20))
	seedM3Money(t, st, tenant, 5)
	ownerTx(t, st, tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `WITH s AS (
				SELECT h.shipment_id, h.carrier_holding FROM cash.cod_open_holdings h ORDER BY h.shipment_id LIMIT 3),
			t AS (
				INSERT INTO cash.cod_transfers (tenant_id, shipment_id, kind, idempotency_key, actor_type)
				SELECT current_setting('app.tenant_id')::uuid, s.shipment_id, 'remitted', 'part-' || s.shipment_id, 'system'
				FROM s RETURNING id, shipment_id)
			INSERT INTO cash.cod_ledger_entries (tenant_id, transfer_id, shipment_id, account, amount)
			SELECT current_setting('app.tenant_id')::uuid, t.id, t.shipment_id, l.account, l.amount
			FROM t CROSS JOIN LATERAL (VALUES ('carrier_holding', -1000::bigint), ('shop_received', 1000::bigint)) AS l(account, amount)`)
		return err //nolint:wrapcheck // test
	})
	if _, err := st.Owner.Pool.Exec(t.Context(), "ANALYZE cash.cod_open_holdings, cash.cod_open_remainders, cash.cod_transfers"); err != nil {
		t.Fatal(err)
	}
	requireOpenRemainderReadsFlagged(t, st, tenant, seed.Own(), 3)
}

// requireOpenRemainderReadsFlagged chạy EXPLAIN ANALYZE của listDiscrepancies (trang đầu, 51 mục) bằng crm_app và đòi:
// nhánh "phần còn mở" (bí danh b) đọc bảng cash.cod_open_remainders, không đọc cash.cod_open_holdings; số dòng nhánh đó
// đọc (cả dòng bị lọc bỏ) ≤ 51; số mục phần còn mở trả về đúng wantOpen. Lượt đỏ in kế hoạch để thấy nút đọc thừa.
func requireOpenRemainderReadsFlagged(t *testing.T, st *testkit.Staff, tenant, seller uuid.UUID, wantOpen int) {
	t.Helper()
	sql := testkit.StoreQuery(t, "internal/store/lists.sql.go", "listDiscrepancies")
	var raw []byte
	var open int
	err := tenancy.WithTenant(t.Context(), st.App, tenant, func(tx pgx.Tx) error {
		if err := tx.QueryRow(t.Context(), "EXPLAIN (ANALYZE, FORMAT JSON) "+sql, seller, nil, nil, nil, int32(51)).Scan(&raw); err != nil {
			return err //nolint:wrapcheck // test
		}
		return tx.QueryRow(t.Context(), "SELECT count(*) FROM ("+sql+") d WHERE kind = 'open_remainder'",
			seller, nil, nil, nil, int32(51)).Scan(&open)
	})
	if err != nil {
		t.Fatal(err)
	}
	var plans []struct {
		Plan map[string]any `json:"Plan"`
	}
	if err := json.Unmarshal(raw, &plans); err != nil {
		t.Fatal(err)
	}
	read, remainders := 0.0, 0
	var holdings []string
	var walk func(n map[string]any)
	walk = func(n map[string]any) {
		if n["Alias"] == "b" {
			rows, _ := n["Actual Rows"].(float64)
			removed, _ := n["Rows Removed by Filter"].(float64)
			loops, _ := n["Actual Loops"].(float64)
			read += (rows + removed) * loops
			switch n["Relation Name"] {
			case "cod_open_remainders":
				remainders++
			case "cod_open_holdings":
				holdings = append(holdings, n["Node Type"].(string)) //nolint:forcetypeassert // EXPLAIN luôn có Node Type
			}
		}
		children, _ := n["Plans"].([]any)
		for _, c := range children {
			if m, ok := c.(map[string]any); ok {
				walk(m)
			}
		}
	}
	for _, p := range plans {
		walk(p.Plan)
	}
	if remainders == 0 || len(holdings) > 0 {
		t.Errorf("nhánh phần còn mở đọc cash.cod_open_holdings (%v), %d nút cash.cod_open_remainders; muốn chỉ đọc "+
			"cod_open_remainders; kế hoạch:\n%s", holdings, remainders, raw)
	}
	if read > 51 {
		t.Errorf("nhánh phần còn mở đọc %.0f dòng số dư hãng giữ, muốn ≤ 51 (chỉ vận đơn đã có lần trả); kế hoạch:\n%s",
			read, raw)
	}
	if open != wantOpen {
		t.Errorf("%d mục phần còn mở, muốn %d", open, wantOpen)
	}
}

// seedM3Money nạp sổ COD, bảng kê, việc gọi lại cho vận đơn của Bulk (chủ bảng, trong tenant; mỗi loại một
// transaction): bút toán dự kiến cho mọi vận đơn, đã thu cho vận đơn delivered, hoàn cho vận đơn returned, đã trả (phí
// hãng 22.000) cho 90% vận đơn delivered kèm statements bảng kê đã chốt, mỗi bảng 1.000 dòng (5% lệch tiền); 100.000 việc gọi lại
// done, 20 việc mở. Rồi ANALYZE.
func seedM3Money(t *testing.T, st *testkit.Staff, tenant uuid.UUID, statements int) {
	t.Helper()
	posting := func(kind, where string, legs string) string {
		return `WITH t AS (
			INSERT INTO cash.cod_transfers (tenant_id, shipment_id, kind, idempotency_key, actor_type, occurred_at)
			SELECT s.tenant_id, s.id, '` + kind + `', 'bulk-` + kind + `-' || s.id, 'system', s.created_at
			FROM fulfillment.shipments s WHERE ` + where + `
			RETURNING id, shipment_id)
		INSERT INTO cash.cod_ledger_entries (tenant_id, transfer_id, shipment_id, account, amount)
		SELECT s.tenant_id, t.id, s.id, l.account, l.amount
		FROM t JOIN fulfillment.shipments s ON s.id = t.shipment_id
		CROSS JOIN LATERAL (VALUES ` + legs + `) AS l(account, amount)`
	}
	paid := `s.status = 'delivered' AND abs(hashtext(s.id::text)) % 10 <> 0`
	for _, q := range []string{
		// Bulk không ghi giờ giao: vận đơn delivered giao 2 ngày sau khi tạo (đều trước hạn quá hạn 7 ngày).
		`UPDATE fulfillment.shipments SET delivered_at = created_at + interval '2 days' WHERE status = 'delivered'`,
		posting("expected", "true", `('to_collect', s.cod_amount), ('sales_clearing', -s.cod_amount)`),
		posting("collected", "s.status = 'delivered'", `('carrier_holding', s.cod_amount), ('to_collect', -s.cod_amount)`),
		posting("returned", "s.status = 'returned'", `('to_collect', -s.cod_amount), ('sales_clearing', s.cod_amount)`),
		posting("remitted", paid,
			`('carrier_holding', -s.cod_amount), ('shop_received', s.cod_amount - 22000), ('carrier_fee', 22000::bigint)`),
		`INSERT INTO cash.cod_statements (tenant_id, carrier_key, carrier_account_id, file_id, file_sha256, format, status,
			line_count, imported_by, confirmed_by, confirmed_at)
		SELECT s.tenant_id, s.carrier_key, s.carrier_account_id, gen_random_uuid(), lpad(to_hex(g), 64, '0'), 'elimaz_v1',
			'confirmed', 1000, gen_random_uuid(), gen_random_uuid(), now()
		FROM (SELECT * FROM fulfillment.shipments ORDER BY id LIMIT 1) s, generate_series(1, ` + strconv.Itoa(statements) + `) g`,
		`INSERT INTO cash.cod_statement_lines (tenant_id, statement_id, line_no, tracking_code, cod_amount, fee_amount,
			net_amount, match_status, shipment_id, expected_amount, diff_amount)
		SELECT p.tenant_id, st.id, (p.n - 1) % 1000 + 1, p.tracking_code, p.cod_amount, 22000, p.cod_amount - 22000,
			CASE WHEN abs(hashtext(p.id::text)) % 20 = 0 THEN 'amount_mismatch' ELSE 'matched' END, p.id,
			p.cod_amount - 22000, 0
		FROM (SELECT s.*, row_number() OVER (ORDER BY s.id) AS n FROM fulfillment.shipments s WHERE ` + paid + `
			ORDER BY s.id LIMIT ` + strconv.Itoa(statements*1000) + `) p
		JOIN (SELECT id, row_number() OVER (ORDER BY id) AS k FROM cash.cod_statements) st ON st.k = (p.n - 1) / 1000 + 1`,
		`INSERT INTO fulfillment.callback_tasks (tenant_id, shipment_id, order_id, attempt_no, failed_at, due_at, status)
		SELECT tenant_id, id, order_id, 1, created_at, created_at + interval '1 day', 'done'
		FROM fulfillment.shipments WHERE status = 'delivered' ORDER BY id LIMIT 100000`,
		`INSERT INTO fulfillment.callback_tasks (tenant_id, shipment_id, order_id, attempt_no, failed_at, due_at)
		SELECT tenant_id, id, order_id, 1, now(), now() + interval '1 day'
		FROM fulfillment.shipments WHERE status = 'returned' ORDER BY id LIMIT 20`,
	} {
		ownerTx(t, st, tenant, func(tx pgx.Tx) error {
			// Bước nạp (không phải câu đang kiểm) được chạy lâu hơn hạn 30 s của pool khi máy test bận.
			if _, err := tx.Exec(t.Context(), "SET LOCAL statement_timeout = '10min'"); err != nil {
				return err //nolint:wrapcheck // test
			}
			_, err := tx.Exec(t.Context(), q)
			return err //nolint:wrapcheck // test
		})
	}
	for _, tbl := range []string{
		"cash.cod_transfers", "cash.cod_ledger_entries", "cash.cod_statements", "cash.cod_statement_lines",
		"cash.cod_open_holdings", "cash.cod_open_remainders", "fulfillment.callback_tasks", "fulfillment.shipments", "ord.orders",
	} {
		if _, err := st.Owner.Pool.Exec(t.Context(), "ANALYZE "+tbl); err != nil {
			t.Fatal(err)
		}
	}
}

// ownerTx chạy fn bằng chủ bảng trong ngữ cảnh tenant (RLS áp cả chủ bảng); lỗi làm test đỏ.
func ownerTx(t *testing.T, st *testkit.Staff, tenant uuid.UUID, fn func(tx pgx.Tx) error) {
	t.Helper()
	if err := tenancy.WithTenant(t.Context(), st.Owner, tenant, fn); err != nil {
		t.Fatal(err)
	}
}
